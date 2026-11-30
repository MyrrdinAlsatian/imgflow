import { createHash, randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { watch } from "chokidar";
import PQueue from "p-queue";
import type { Logger } from "pino";
import type { JobControl } from "../application/job-control.ts";
import type { JobJournal } from "../application/job-journal.ts";
import type {
  Dashboard,
  ServiceOverview,
  StorageOverview,
} from "../application/service-overview.ts";
import { processImage } from "../application/process-image.ts";
import type { WebpConverter } from "../application/process-image.ts";
import { processWatchJob } from "../application/process-watch-job.ts";
import type { JobRenderer } from "../application/process-watch-job.ts";
import type { WebpSettings } from "../domain/image.ts";
import { defaultMaxRetries, defaultScanIntervalSeconds } from "../domain/job.ts";
import type { JobRecord } from "../domain/job.ts";
import { startJobHttp } from "./job-http.ts";
import { runArtifactMirror } from "./artifact-mirror.ts";
import type { ArtifactRoot, ArtifactTarget } from "./artifact-mirror.ts";
import { openBatchJobs } from "./batch-jobs.ts";
import type { BatchFaceModels } from "./batch-jobs.ts";
import type { JobRecipeSelection } from "./http-job-recipe.ts";
import type { HttpRecipeCatalog, HttpSettings } from "./job-http.ts";
import {
  fileSignature,
  openWatchStorage,
  readFileStamp,
  sameFile,
  watchDirectories,
} from "./watch-files.ts";
import type { WatchDirectories } from "./watch-files.ts";
import { openJobJournal } from "./sqlite-journal.ts";
import { createJobMonitor, queueManualRetry } from "./journal-admin.ts";
import { startWatchHealth } from "./watch-health.ts";
import type { WatchHealth } from "./watch-health.ts";
import type { S3Input, S3InputObject, S3InputTarget } from "./s3-input.ts";
import { localStorageStatus, probeS3 } from "./storage-overview.ts";

/** Directory and conversion settings shared by all jobs in a watch session. */
type WatchSettings = WebpSettings & {
  /** Data directory containing the input and job directories. */
  root: string;
  /** Milliseconds between observations of an input file. */
  stabilityMs: number;
};

/**
 * Compares successive file snapshots across a full stability interval.
 * A stalled writer can appear stable, so producers can signal completion with a final rename.
 *
 * @returns The unchanged snapshot, or undefined if the file is absent, unsuitable or cancelled.
 */
async function waitForStableFile(path: string, delay: number, signal: AbortSignal) {
  let before = await readFileStamp(path);

  while (before && !signal.aborted) {
    try {
      await setTimeout(delay, undefined, { signal });
    } catch (error) {
      if (signal.aborted) return undefined;
      throw error;
    }

    const after = await readFileStamp(path);

    if (sameFile(before, after)) return before;
    before = after;
  }

  return undefined;
}

/**
 * Starts a non-recursive watch, including an initial scan, and processes one job at a time.
 *
 * @param settings - Data directory, stability interval and settings for each WebP conversion.
 * @param convert - Adapter that renders the WebP for a claimed original.
 * @param logger - Logger for lifecycle events and individual job failures.
 * @param shutdown - Signal to stop accepting work and let the active job finish.
 * @returns Resolves after shutdown. Pending deposits remain in input for the next startup scan.
 * @throws If storage initialization or the watcher fails. A watcher failure drains the active job first.
 */
export function runWatchFolder(
  settings: WatchSettings,
  convert: WebpConverter,
  logger: Logger,
  shutdown: AbortSignal,
): Promise<void> {
  const render: JobRenderer = async (inputPath, staging) => {
    const name = "image.webp";
    const outputPath = join(staging, name);
    const dimensions = await processImage({ ...settings, inputPath, outputPath }, convert);

    return [{ name, dimensions }];
  };

  return runWatchFolders(
    [
      {
        directories: watchDirectories(settings.root),
        stabilityMs: settings.stabilityMs,
        render,
      },
    ],
    1,
    logger,
    shutdown,
    {
      stateDirectory: join(settings.root, "state"),
      maxRetries: defaultMaxRetries,
      scanIntervalSeconds: defaultScanIntervalSeconds,
    },
  );
}

/** The renderer and output names captured together when a job is admitted. */
export type ActiveWatchRecipe = Readonly<{
  key: string;
  outputNames: readonly string[];
  render: JobRenderer;
}>;

/** A non-recursive input folder with either a configured recipe selector or a fixed renderer. */
type WatchPipeline = Readonly<{
  directories: WatchDirectories;
  stabilityMs: number;
}> &
  (
    | Readonly<{ render: JobRenderer }>
    | Readonly<{
        id: string;
        s3Input?: Readonly<{ prefix: string }> | undefined;
        active(): ActiveWatchRecipe;
        select(
          selection: JobRecipeSelection,
        ): Promise<Pick<ActiveWatchRecipe, "key" | "outputNames">>;
        resolve(key: string): Promise<JobRenderer>;
      }>
  );

type Reliability = Readonly<{
  stateDirectory: string;
  maxRetries: number;
  scanIntervalSeconds: number;
  http?: HttpSettings | undefined;
  dashboard?: Dashboard | undefined;
  serviceOverview?: (() => Omit<ServiceOverview, "queued" | "running">) | undefined;
  displayPath?: ((path: string) => string) | undefined;
  s3?: ArtifactTarget | undefined;
  s3Input?: S3InputTarget | undefined;
}>;

/** Gives an object generation the same job identity across scans and service restarts. */
function s3InputJobId(target: S3InputTarget, pipelineId: string, object: S3InputObject): string {
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        target.bucket,
        target.endpoint ?? null,
        pipelineId,
        object.key,
        object.etag ?? null,
        object.lastModified.toISOString(),
        object.size,
      ]),
    )
    .digest();

  digest[6] = ((digest[6] ?? 0) & 0x0f) | 0x80;
  digest[8] = ((digest[8] ?? 0) & 0x3f) | 0x80;

  const hex = digest.subarray(0, 16).toString("hex");

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function s3InputName(key: string): string {
  const basename = key.split("/").at(-1) ?? "";

  const safe = basename
    .replace(/[^a-z0-9._-]/gi, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 120);

  return `s3-${safe || "object"}`;
}

/**
 * Prepares all storage adapters before opening watchers. One queue limits jobs across all inputs.
 *
 * @param pipelines - Folder configurations with validated, disjoint directories.
 * @param concurrency - Maximum number of active jobs across the whole service.
 * @param logger - Logger used for lifecycle and job events, scoped by pipeline when an ID is present.
 * @param shutdown - Signal to stop claiming deposits and let in-flight jobs finish.
 * @param reliability - Journal location, retry budget and periodic scan interval.
 * @param readCatalog - Provides the active public configuration for the optional HTTP listener.
 * @param batchFaceModels - Resolves versioned face models for HTTP batches.
 * @returns Resolves after all watchers have closed and job handling has settled.
 * @throws If storage setup fails or a watcher fails. A watcher failure stops the other watchers too.
 */
export async function runWatchFolders(
  pipelines: readonly WatchPipeline[],
  concurrency: number,
  logger: Logger,
  shutdown: AbortSignal,
  reliability: Reliability,
  readCatalog: () => HttpRecipeCatalog = () => ({
    engine: "linear",
    imageResourceIds: [],
    presets: [],
  }),
  batchFaceModels?: BatchFaceModels,
): Promise<void> {
  if (shutdown.aborted) return;

  const { journal, close, checkWritable, estimateProcessingMs } = await openJobJournal(
    reliability.stateDirectory,
  );

  let s3: ReturnType<typeof import("./s3-archive.ts").openS3Archive> | undefined;
  let s3Input: S3Input | undefined;

  try {
    const layouts = new Map(
      pipelines.map(({ directories }) => [directories.input, JSON.stringify(directories)]),
    );

    journal.assertLayouts(layouts);

    if (reliability.s3) {
      const { openS3Archive } = await import("./s3-archive.ts");
      s3 = openS3Archive(reliability.s3);
    }

    if (reliability.s3Input) {
      const { openS3Input } = await import("./s3-input.ts");
      s3Input = openS3Input(reliability.s3Input);
    }

    const mirror = s3?.mirror;

    const prepared = await Promise.all(
      pipelines.map(async (pipeline) => ({
        pipeline,
        storage: await openWatchStorage(pipeline.directories, mirror),
      })),
    );

    if (shutdown.aborted) return;

    const failure = new AbortController();
    const signal = AbortSignal.any([shutdown, failure.signal]);
    const queue = new PQueue({ concurrency });
    const schedules = new Map<string, (id: string) => void>();

    async function storageOverview(
      displayPath: (path: string) => string,
    ): Promise<StorageOverview> {
      const routes = await Promise.all(
        pipelines.flatMap((pipeline) =>
          "id" in pipeline
            ? [
                (async () => {
                  const [inputStatus, outputStatus] = await Promise.all([
                    localStorageStatus(pipeline.directories.input, logger),
                    localStorageStatus(pipeline.directories.output, logger),
                  ]);

                  return {
                    pipeline: pipeline.id,
                    input: displayPath(pipeline.directories.input),
                    output: displayPath(pipeline.directories.output),
                    inputStatus,
                    outputStatus,
                    s3InputPrefix: pipeline.s3Input?.prefix ?? null,
                  };
                })(),
              ]
            : [],
        ),
      );

      const sourcePrefixes = routes.flatMap(({ s3InputPrefix }) =>
        s3InputPrefix === null ? [] : [s3InputPrefix],
      );

      const source = reliability.s3Input
        ? {
            bucket: reliability.s3Input.bucket,
            region: reliability.s3Input.region,
            endpoint: reliability.s3Input.endpoint ?? null,
            prefixes: sourcePrefixes,
            result: {
              status: sourcePrefixes.length ? "unverified" : "unused",
              bytes: null,
            } as const,
          }
        : null;

      const destination = reliability.s3
        ? {
            bucket: reliability.s3.bucket,
            region: reliability.s3.region,
            endpoint: reliability.s3.endpoint ?? null,
            prefixes: [reliability.s3.prefix ? `${reliability.s3.prefix}/` : ""],
            result: { status: "unverified", bytes: null } as const,
          }
        : null;

      return { routes, source, destination };
    }

    let inspection: Promise<StorageOverview> | undefined;
    const serviceSettings = reliability.serviceOverview;
    const displayPath = reliability.displayPath;

    const management =
      serviceSettings && displayPath
        ? {
            service: () => ({
              ...serviceSettings(),
              queued: queue.size,
              running: queue.pending,
            }),
            storage: () => storageOverview(displayPath),
            async probeStorage(): Promise<StorageOverview> {
              if (inspection) return inspection;

              inspection = (async () => {
                const overview = await storageOverview(displayPath);

                const [sourceResult, destinationResult] = await Promise.all([
                  reliability.s3Input && overview.source
                    ? probeS3(reliability.s3Input, overview.source.prefixes, signal, logger)
                    : null,
                  reliability.s3 && overview.destination
                    ? probeS3(reliability.s3, overview.destination.prefixes, signal, logger)
                    : null,
                ]);

                return {
                  ...overview,
                  source:
                    overview.source && sourceResult
                      ? { ...overview.source, result: sourceResult }
                      : null,
                  destination:
                    overview.destination && destinationResult
                      ? { ...overview.destination, result: destinationResult }
                      : null,
                };
              })();

              try {
                return await inspection;
              } finally {
                inspection = undefined;
              }
            },
          }
        : undefined;

    const batches = reliability.http
      ? await openBatchJobs(
          reliability.stateDirectory,
          queue,
          logger,
          signal,
          batchFaceModels,
          mirror,
        )
      : undefined;

    const control: JobControl = {
      retry: (id) => queueManualRetry(reliability.stateDirectory, id, layouts),
    };

    const http =
      reliability.http && batches
        ? await startJobHttp(
            reliability.http,
            prepared.flatMap(({ pipeline, storage }) => {
              if (!("active" in pipeline)) return [];

              const { id, directories } = pipeline;

              return [
                {
                  id,
                  scope: directories.input,
                  output: directories.output,
                  active: pipeline.active,
                  select: pipeline.select,
                  async submit(name: string, data: Buffer, key: string) {
                    const job = { id: randomUUID(), name, scope: directories.input };

                    await storage.storeUpload(job, data, key);

                    // The periodic scan can adopt the original as soon as its directory is visible.
                    const admitted =
                      journal.find(job.id) ??
                      journal.add(job, JSON.stringify(directories), null, key);

                    schedules.get(job.scope)?.(job.id);

                    return admitted;
                  },
                },
              ];
            }),
            readCatalog,
            journal.find,
            createJobMonitor(reliability.stateDirectory),
            control,
            estimateProcessingMs,
            batches,
            logger,
            signal,
            mirror,
            reliability.dashboard,
            management,
          )
        : undefined;

    const healthFile = process.env.PIXELFLOW_HEALTH_FILE;

    let health: WatchHealth | undefined;
    let mirroring: Promise<void> | undefined;

    try {
      await batches?.recover();

      if (mirror) {
        const roots: ArtifactRoot[] = pipelines.map(({ directories }) => ({
          kind: "jobs",
          directory: directories.output,
        }));

        roots.push({ kind: "batches", directory: join(reliability.stateDirectory, "batches") });
        mirroring = runArtifactMirror(mirror, roots, logger, signal);
      }

      if (healthFile) {
        health = startWatchHealth({
          path: healthFile,
          folders: pipelines.map(({ directories }) => directories),
          stateDirectory: reliability.stateDirectory,
          maxJobSeconds: Number(process.env.PIXELFLOW_HEALTH_MAX_JOB_SECONDS ?? 900),
          checkJournal: checkWritable,
          shutdown: signal,
          onError: (error) => failure.abort(error),
        });
      }

      await Promise.all(
        prepared.map(async ({ pipeline, storage }) => {
          try {
            const pipelineLogger =
              "id" in pipeline ? logger.child({ pipeline: pipeline.id }) : logger;

            await watchPipeline(
              pipeline,
              storage,
              queue,
              pipelineLogger,
              signal,
              failure,
              journal,
              reliability,
              health,
              schedules,
              s3Input,
            );
          } catch (error) {
            failure.abort(error);
          }
        }),
      );
    } catch (error) {
      failure.abort(error);
      throw error;
    } finally {
      try {
        await Promise.all([health?.close(), http?.close()]);
      } finally {
        await Promise.all([batches?.close(), mirroring]);
      }
    }

    if (failure.signal.aborted) throw failure.signal.reason;
  } finally {
    s3Input?.close();
    s3?.close();
    close();
  }
}

async function watchPipeline(
  pipeline: WatchPipeline,
  {
    input,
    storage,
    claim,
    claimed,
    recoverableJobs,
    uploadRecipe,
    restoreRetry,
    storeStream,
  }: Awaited<ReturnType<typeof openWatchStorage>>,
  queue: PQueue,
  logger: Logger,
  signal: AbortSignal,
  failure: AbortController,
  journal: JobJournal,
  reliability: Reliability,
  health: WatchHealth | undefined,
  schedules: Map<string, (id: string) => void>,
  s3Input: S3Input | undefined,
): Promise<void> {
  const { maxRetries, scanIntervalSeconds } = reliability;
  const { directories, stabilityMs } = pipeline;
  const configuredPipeline = "id" in pipeline ? pipeline : undefined;

  if (configuredPipeline?.s3Input && (!reliability.s3Input || !s3Input)) {
    throw new Error(`Pipeline "${configuredPipeline.id}" requires an S3 input connection.`);
  }

  const inputs = new Map<string, Promise<void>>();
  const jobs = new Map<string, Promise<void>>();
  const changed = new Set<string>();
  const layout = JSON.stringify(directories);

  const ignored = (path: string) => {
    const name = basename(path).toLowerCase();

    return name.startsWith(".") || name.endsWith(".part") || name.endsWith(".tmp");
  };

  const watcher = watch(input, {
    depth: 0,
    followSymlinks: false,
    atomic: false,
    ignored: (path) => path !== input && ignored(path),
  });

  async function pause(ms: number): Promise<void> {
    try {
      await setTimeout(ms, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  async function advance(record: JobRecord): Promise<boolean> {
    if (signal.aborted) return false;
    const job = claimed(record);

    if (record.status === "claiming") {
      if (!(await claim(record))) {
        journal.set(record, "cancelled", "The deposit changed before the claim completed.");
        schedule(join(input, record.name));

        return false;
      }

      journal.set(record, "pending");
      record = { ...record, status: "pending" };
      logger.info({ jobId: job.id, name: job.name, originalPath: job.path }, "Image claimed");
    }

    if (record.status === "pending") {
      const previous = journal.retrySource(job.id);

      if (previous && !(await restoreRetry(job, previous))) {
        const message = "The retained original is unavailable for this manual retry.";
        journal.set(record, "cancelled", message);
        logger.warn({ jobId: job.id, retryOf: previous.id }, message);

        return false;
      }
    }

    const renderJob: JobRenderer = async (...args) => {
      const recipeId = journal.recipe(job.id);

      if ("render" in pipeline) {
        if (recipeId !== undefined)
          throw new Error("This job requires a configured pipeline recipe.");

        return pipeline.render(...args);
      }

      const { key, render } = pipeline.active();

      if (recipeId === undefined) {
        logger.warn({ jobId: job.id }, "Original recipe is unknown; using the current recipe");
      }

      const jobRenderer =
        recipeId === undefined || recipeId === key ? render : await pipeline.resolve(recipeId);

      return jobRenderer(...args);
    };

    const result = await processWatchJob(record, job, renderJob, storage, journal, maxRetries);

    if (result.status === "retry") {
      logger.warn(
        {
          jobId: job.id,
          attempt: record.attempts + (record.status === "running" ? 0 : 1),
          err: result.error,
          retryAt: result.retryAt,
        },
        "Image retry scheduled",
      );

      return true;
    }

    if (result.status === "cancelled") {
      logger.info({ jobId: job.id, archivePath: result.archivePath }, "Image cancelled");
    } else if (result.status === "failed") {
      logger.warn(
        { jobId: job.id, failedPath: result.failedPath, err: result.error },
        "Image failed",
      );
    } else {
      logger.info(
        {
          jobId: job.id,
          output: result.output[0],
          variants: result.output,
          outputPath: result.outputPath,
          archivePath: result.archivePath,
        },
        "Image completed",
      );
    }

    return false;
  }

  async function importS3Object(object: S3InputObject): Promise<void> {
    if (!configuredPipeline?.s3Input || !reliability.s3Input || !s3Input) return;

    const target = reliability.s3Input;

    const job = {
      id: s3InputJobId(target, configuredPipeline.id, object),
      name: s3InputName(object.key),
      scope: input,
    };

    const existing = journal.find(job.id);

    if (existing) {
      if (
        existing.status !== "completed" &&
        existing.status !== "failed" &&
        existing.status !== "cancelled"
      ) {
        scheduleJob(existing.id);
      }

      return;
    }

    try {
      const recipe = configuredPipeline.active();
      const body = await s3Input.get(object, signal);

      if (!body) {
        logger.debug({ key: object.key }, "S3 input object changed before it was imported");

        return;
      }

      await storeStream(job, body, object.size, recipe.key);

      const admitted = journal.find(job.id) ?? journal.add(job, layout, null, recipe.key);
      scheduleJob(admitted.id);
      logger.info(
        { jobId: job.id, key: object.key, bytes: object.size },
        "S3 input object imported",
      );
    } catch (error) {
      if (!signal.aborted) {
        logger.error(
          { jobId: job.id, key: object.key, err: error },
          "Could not import S3 input object",
        );
      }
    }
  }

  async function importS3Objects(): Promise<void> {
    const source = configuredPipeline?.s3Input;

    if (!source || !s3Input) return;

    try {
      for await (const object of s3Input.list(source.prefix, signal)) {
        if (signal.aborted) return;

        if (queue.size > 0) break;

        await importS3Object(object);
      }
    } catch (error) {
      if (!signal.aborted) {
        logger.error({ prefix: source.prefix, err: error }, "Could not list S3 input objects");
      }
    }
  }

  async function pollS3Input(): Promise<void> {
    while (!signal.aborted) {
      await importS3Objects();
      await pause(scanIntervalSeconds * 1000);
    }
  }

  /** Waits for persisted retry deadlines outside the shared job queue. */
  async function drive(id: string): Promise<void> {
    while (!signal.aborted) {
      const record = journal.find(id);

      if (!record) return;

      if (record.retryAt && record.retryAt > Date.now() && !journal.cancellationRequested(id)) {
        await pause(record.retryAt - Date.now());
      }

      if (
        signal.aborted ||
        !(await queue.add(() => (health ? health.track(() => advance(record)) : advance(record))))
      )
        return;
    }
  }

  function scheduleJob(id: string): void {
    if (signal.aborted || jobs.has(id)) return;

    const task = drive(id)
      .catch((err: Error) => logger.error({ jobId: id, err }, "Could not finalize image job"))
      .finally(() => jobs.delete(id));

    jobs.set(id, task);
  }

  /** Records a stable input before any move. Reuses an outstanding claim for that filename. */
  async function admit(path: string): Promise<void> {
    const stamp = await waitForStableFile(path, stabilityMs, signal);

    if (!stamp || signal.aborted) return;

    const name = basename(path);

    const record =
      journal.claiming(input, name) ??
      journal.add(
        { id: randomUUID(), name, scope: input },
        layout,
        fileSignature(stamp),
        "active" in pipeline ? pipeline.active().key : undefined,
      );

    scheduleJob(record.id);
  }

  /**
   * Keeps one task per input path and remembers events that arrive while the task is active.
   * A final recheck covers a replacement deposited under the same name.
   */
  function schedule(path: string): void {
    if (signal.aborted || ignored(path)) return;

    if (inputs.has(path)) {
      changed.add(path);

      return;
    }

    const task = admit(path)
      .catch((err: Error) => logger.error({ path, err }, "Could not claim input file"))
      .finally(() => {
        inputs.delete(path);

        if (changed.delete(path)) schedule(path);
      });

    inputs.set(path, task);
  }

  /**
   * Scans at startup and periodically for unfinished jobs, legacy originals in processing
   * and stable input candidates that filesystem notifications may have missed.
   */
  async function reconcile(): Promise<void> {
    while (!signal.aborted) {
      try {
        for (const job of await recoverableJobs()) {
          if (signal.aborted) return;

          if (journal.find(job.id)) continue;
          const recipeId = await uploadRecipe(job);
          // HTTP may have committed while recovery was reading the sidecar.

          if (!journal.find(job.id)) journal.add(job, layout, null, recipeId);
        }

        for (const job of journal.unfinished(input)) scheduleJob(job.id);

        for (const entry of await readdir(input, { withFileTypes: true })) {
          if (entry.isFile()) schedule(join(input, entry.name));
        }

        health?.scanned(input, true);
      } catch (err) {
        health?.scanned(input, false);
        logger.error({ input, err }, "Could not reconcile watch folder");
      }

      await pause(scanIntervalSeconds * 1000);
    }
  }

  watcher.on("add", schedule);
  watcher.on("change", schedule);
  watcher.on("ready", () => {
    health?.ready(input);
    logger.info({ input }, "Watch folder ready");
  });
  watcher.on("error", (error) => failure.abort(error));
  watcher.on("unlinkDir", (path) => {
    if (path === input) failure.abort(new Error(`Input directory was removed: "${input}".`));
  });

  schedules.set(input, scheduleJob);
  const scanning = reconcile();
  const importing = configuredPipeline?.s3Input ? pollS3Input() : Promise.resolve();
  await new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });
  logger.info({ input }, "Stopping watch folder");

  try {
    await watcher.close();
  } finally {
    await Promise.all([scanning, importing, ...inputs.values(), ...jobs.values()]);
  }

  logger.info({ input }, "Watch folder stopped");
}
