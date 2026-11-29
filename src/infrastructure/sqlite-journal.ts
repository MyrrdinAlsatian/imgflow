import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import type { JobJournal } from "../application/job-journal.ts";
import type { JobRecord } from "../domain/job.ts";

const active = "status NOT IN ('completed', 'failed', 'cancelled')";

const fields =
  "id, name, scope, signature, status, attempts, retry_at AS retryAt, last_error AS error";

/**
 * Opens the history database and reserves the state directory for one running service.
 * The exclusive lock uses a separate SQLite file so history readers can still open the journal.
 *
 * @param directory - Local directory for the history and service-lock databases.
 * @returns The journal and its close operation. Close it after the watchers and jobs have drained.
 * @throws If the directory, database or service lock cannot be opened.
 */
export async function openJobJournal(directory: string) {
  await mkdir(directory, { recursive: true });
  // A separate SQLite file provides an OS-released service lock without blocking history readers.
  const lock = new DatabaseSync(join(directory, "service-lock.sqlite"));

  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    lock.close();
    throw new Error(`Cannot lock PixelFlow state directory "${directory}".`, { cause: error });
  }

  try {
    const db = openJournalDatabase(directory, false);

    try {
      const journal = createJournal(db);

      const duration = db.prepare(`
        SELECT AVG(elapsed) AS estimate FROM (
          SELECT attempts.finished_at - attempts.started_at AS elapsed
          FROM jobs JOIN job_attempts AS attempts ON attempts.job_id = jobs.id
          WHERE jobs.scope = ? AND attempts.outcome = 'published'
          ORDER BY attempts.finished_at DESC
          LIMIT 20
        )
      `);

      return {
        journal,
        /** Estimates render duration from recent successful attempts in the same pipeline. */
        estimateProcessingMs: (scope: string): number | null => {
          const estimate = duration.get(scope)?.estimate;

          return v.is(v.number(), estimate) ? Math.max(1, Math.round(estimate)) : null;
        },
        /** Tests the live connection's ability to acquire a write transaction. */
        checkWritable: () => db.exec("BEGIN IMMEDIATE; ROLLBACK"),
        close: () => {
          try {
            db.close();
          } finally {
            lock.close();
          }
        },
      };
    } catch (error) {
      db.close();
      throw error;
    }
  } catch (error) {
    lock.close();
    throw error;
  }
}

/**
 * Opens a connection independently of the service lock so administration can run online.
 *
 * @param directory - State directory containing `jobs.sqlite`.
 * @param readOnly - Whether the connection must reject writes.
 * @returns A connection with a configured busy timeout. The caller closes it after use.
 */
export function openJournalDatabase(directory: string, readOnly: boolean): DatabaseSync {
  const db = new DatabaseSync(join(directory, "jobs.sqlite"), { readOnly });

  try {
    db.exec("PRAGMA busy_timeout = 2000");

    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Creates retry lineage when absent and enforces one manual retry per failed source job. */
export function ensureRetryTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS manual_retries (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id),
      source_job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id)
    ) STRICT;
  `);
}

/** Creates the durable operator requests without modifying existing job rows. */
export function ensureCancellationTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS job_cancellations (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id),
      requested_at INTEGER NOT NULL
    ) STRICT;
  `);
}

/** Adds the recipe association without assigning a recipe to historical jobs. */
export function ensureRecipeTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS job_recipes (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id),
      recipe_id TEXT NOT NULL
    ) STRICT;
  `);
}

/**
 * Acquires the SQLite write lock before invoking a synchronous operation.
 *
 * @param db - Connection that owns the transaction.
 * @param run - Synchronous callback whose reads and writes share the transaction.
 * @returns The callback result after a successful commit.
 * @throws If the lock, callback or commit fails.
 */
export function writeJournal<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");

  try {
    const result = run();
    db.exec("COMMIT");

    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

/** Initializes the schema and binds durable operations to the service's database connection. */
function createJournal(db: DatabaseSync): JobJournal {
  db.exec(`
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, scope TEXT NOT NULL, name TEXT NOT NULL, layout TEXT NOT NULL,
      signature TEXT, status TEXT NOT NULL CHECK (status IN
        ('claiming','pending','running','retry','published','failing','completed','failed','cancelled')),
      attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER, last_error TEXT, result_path TEXT, output_path TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS job_scope ON jobs(scope, status);
    CREATE UNIQUE INDEX IF NOT EXISTS active_claim ON jobs(scope, name) WHERE status = 'claiming';
    CREATE TABLE IF NOT EXISTS job_attempts (
      job_id TEXT NOT NULL REFERENCES jobs(id), number INTEGER NOT NULL,
      started_at INTEGER NOT NULL, finished_at INTEGER, outcome TEXT, error TEXT,
      PRIMARY KEY (job_id, number)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS job_nodes (
      job_id TEXT NOT NULL, attempt INTEGER NOT NULL, node_id TEXT NOT NULL,
      position INTEGER NOT NULL, step_index INTEGER NOT NULL, operation TEXT NOT NULL, variant TEXT,
      started_at INTEGER NOT NULL, finished_at INTEGER, error TEXT,
      state TEXT NOT NULL CHECK (state IN ('running','succeeded','failed','interrupted')),
      PRIMARY KEY (job_id, attempt, node_id),
      FOREIGN KEY (job_id, attempt) REFERENCES job_attempts(job_id, number)
    ) STRICT;
  `);
  ensureRetryTable(db);
  ensureCancellationTable(db);
  ensureRecipeTable(db);

  const insert = db.prepare(`INSERT INTO jobs
    (id, scope, name, layout, signature, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

  const find = db.prepare(`SELECT ${fields} FROM jobs WHERE id = ?`);
  const insertRecipe = db.prepare("INSERT INTO job_recipes (job_id, recipe_id) VALUES (?, ?)");
  const findRecipe = db.prepare("SELECT recipe_id FROM job_recipes WHERE job_id = ?");

  const retrySource = db.prepare(`
    SELECT source.id, source.name, source.scope
    FROM manual_retries AS retry JOIN jobs AS source ON source.id = retry.source_job_id
    WHERE retry.job_id = ?
  `);

  const findClaim = db.prepare(
    `SELECT ${fields} FROM jobs WHERE scope = ? AND name = ? AND status = 'claiming'`,
  );

  const unfinished = db.prepare(
    `SELECT ${fields} FROM jobs WHERE scope = ? AND ${active} ORDER BY created_at, id`,
  );

  const layouts = db.prepare(`SELECT DISTINCT scope, layout FROM jobs WHERE ${active}`);

  const set =
    db.prepare(`UPDATE jobs SET status = ?, retry_at = NULL, last_error = ?, result_path = ?,
    output_path = COALESCE(?, output_path), updated_at = ? WHERE id = ?`);

  const start = db.prepare(
    `UPDATE jobs SET status = 'running', attempts = ?, retry_at = NULL, updated_at = ? WHERE id = ?`,
  );

  const addAttempt = db.prepare(
    `INSERT INTO job_attempts (job_id, number, started_at) VALUES (?, ?, ?)`,
  );

  const endAttempt = db.prepare(
    `UPDATE job_attempts SET outcome = ?, error = ?, finished_at = ? WHERE job_id = ? AND number = ?`,
  );

  const startNode = db.prepare(`
    INSERT INTO job_nodes (job_id, attempt, node_id, position, step_index, operation, variant, started_at, state)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running')
  `);

  const endNode = db.prepare(`
    UPDATE job_nodes SET state = ?, finished_at = ?, error = ?
    WHERE job_id = ? AND attempt = ? AND node_id = ? AND state = 'running'
  `);

  const interruptNodes = db.prepare(`
    UPDATE job_nodes SET state = 'interrupted', finished_at = ?
    WHERE job_id = ? AND attempt = ? AND state = 'running'
  `);

  const cancellation = db.prepare("SELECT 1 FROM job_cancellations WHERE job_id = ?");

  const end = db.prepare(
    `UPDATE jobs SET status = ?, last_error = ?, retry_at = ?,
     result_path = COALESCE(?, result_path), updated_at = ? WHERE id = ?`,
  );

  // The strict table and the shared SELECT projection define the record shape.
  // SAFETY: SQLite's shared projection contains exactly the fields required by JobRecord.
  const read = (id: string) => find.get(id) as JobRecord | undefined;

  return {
    add(job, layout, signature, recipeId) {
      const status = signature === null ? "pending" : "claiming";
      const now = Date.now();
      writeJournal(db, () => {
        insert.run(job.id, job.scope, job.name, layout, signature, status, now, now);

        if (recipeId !== undefined) insertRecipe.run(job.id, recipeId);
      });

      return { ...job, signature, status, attempts: 0, retryAt: null, error: null };
    },
    find: read,
    recipe: (id) =>
      v.parse(v.optional(v.object({ recipe_id: v.string() })), findRecipe.get(id))?.recipe_id,
    // SAFETY: The join selects the source job's id, name, and scope, and a source_job_id lookup yields at most one retry lineage row.
    retrySource: (id) => retrySource.get(id) as ReturnType<JobJournal["retrySource"]>,
    // SAFETY: The claim query filters by scope and name and returns only one row; shared fields match JobRecord.
    claiming: (scope, name) => findClaim.get(scope, name) as JobRecord | undefined,
    // SAFETY: The scope-filtered shared projection contains exactly the fields required by JobRecord.
    unfinished: (scope) => unfinished.all(scope) as JobRecord[],
    assertLayouts(available) {
      for (const result of layouts.all()) {
        const row = v.parse(v.object({ scope: v.string(), layout: v.string() }), result);

        if (available.get(row.scope) !== row.layout) {
          throw new Error(
            `Unfinished jobs use a different directory layout for "${row.scope}". Restore that layout to resume them.`,
          );
        }
      }
    },
    set(job, status, error, resultPath) {
      set.run(
        status,
        error ?? null,
        resultPath ?? null,
        status === "published" ? (resultPath ?? null) : null,
        Date.now(),
        job.id,
      );
    },
    startAttempt(job) {
      const attempts = job.attempts + 1;
      writeJournal(db, () => {
        const now = Date.now();
        start.run(attempts, now, job.id);
        addAttempt.run(job.id, attempts, now);
      });

      return { ...job, attempts, status: "running", retryAt: null };
    },
    recordNode(job, event) {
      const now = Date.now();

      if (event.state === "running") {
        startNode.run(
          job.id,
          job.attempts,
          event.nodeId,
          event.position,
          event.stepIndex,
          event.operation,
          event.variant ?? null,
          now,
        );
      } else {
        endNode.run(
          event.state,
          now,
          event.state === "failed" ? event.error : null,
          job.id,
          job.attempts,
          event.nodeId,
        );
      }
    },
    cancellationRequested: (id) => !!cancellation.get(id),
    finishAttempt(job, outcome, status, error, retryAt, resultPath) {
      writeJournal(db, () => {
        const now = Date.now();
        interruptNodes.run(now, job.id, job.attempts);
        endAttempt.run(outcome, error ?? null, now, job.id, job.attempts);
        end.run(status, error ?? null, retryAt ?? null, resultPath ?? null, now, job.id);
      });
    },
  };
}
