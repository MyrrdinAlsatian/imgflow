/** @file Measures a complete batch from simultaneous watch-folder deposits to publication. */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { availableParallelism, cpus, release, tmpdir, totalmem } from "node:os";
import { extname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { stringify } from "yaml";
import { runConfiguredWatch } from "../src/infrastructure/configured-watch.ts";
import { openJournalDatabase } from "../src/infrastructure/sqlite-journal.ts";

function positiveInteger(value: string, option: string): number {
  const number = Number(value);

  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`--${option} must be a positive integer.`);
  }

  return number;
}

function parseOptions() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      scenario: { type: "string", default: "sharp" },
      engine: { type: "string", default: "graph" },
      jobs: { type: "string", default: "4" },
      concurrency: { type: "string", default: "1" },
      "model-cache": { type: "string", default: "models" },
      "timeout-seconds": { type: "string", default: "300" },
    },
  });

  const { scenario, engine } = values;

  if (!values.input)
    throw new Error("Usage: pnpm bench:watch --input <image> [--scenario sharp|ben2]");

  if (scenario !== "sharp" && scenario !== "ben2") throw new Error("Unknown benchmark scenario.");

  if (engine !== "graph" && engine !== "linear") throw new Error("Unknown pipeline engine.");

  const concurrency = positiveInteger(values.concurrency, "concurrency");

  if (scenario === "ben2" && concurrency !== 1) {
    throw new Error("The BEN2 benchmark requires --concurrency 1.");
  }

  const timeoutSeconds = positiveInteger(values["timeout-seconds"], "timeout-seconds");

  if (timeoutSeconds > 2_147_483) throw new Error("--timeout-seconds exceeds the timer limit.");

  return {
    input: resolve(values.input),
    scenario,
    engine,
    concurrency,
    jobs: positiveInteger(values.jobs, "jobs"),
    modelCache: resolve(values["model-cache"]),
    timeoutSeconds,
  };
}

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(path)) hash.update(chunk);

  return hash.digest("hex");
}

/** Reads actual admission, render and publication checkpoints after the watcher has drained. */
function jobTimings(state: string, depositedAt: number) {
  const db = openJournalDatabase(state, true);

  try {
    return db
      .prepare(`
      SELECT j.name, j.status, a.outcome, a.error,
        a.started_at - j.created_at AS queueMs,
        a.finished_at - a.started_at AS processingMs,
        CASE WHEN a.outcome = 'published' THEN a.finished_at - ? END AS toPublicationMs
      FROM jobs j LEFT JOIN job_attempts a ON a.job_id = j.id
      ORDER BY j.name, a.number
    `)
      .all(depositedAt);
  } finally {
    db.close();
  }
}

async function watchBatch(root: string, options: ReturnType<typeof parseOptions>) {
  const input = join(root, "input");
  const state = join(root, "state");
  const output = join(root, "output");
  const archive = join(root, "archive");
  const failed = join(root, "failed");
  const config = join(root, "pipeline.yaml");

  const transforms =
    options.scenario === "ben2"
      ? [
          { type: "resize", width: 1600, height: 1600 },
          { type: "remove-background", model: "ben2" },
        ]
      : [{ type: "color-correction", contrast: 1.05 }];

  const steps = [
    { type: "normalize" },
    ...transforms,
    {
      type: "export",
      variants: [
        { format: "webp", quality: 85 },
        { format: "jpeg", name: "preview", resize: { width: 640, height: 640 } },
      ],
    },
  ];

  await mkdir(input);
  await mkdir(archive);
  await mkdir(failed);
  await writeFile(
    config,
    stringify({
      version: 1,
      settings: {
        pipelineEngine: options.engine,
        concurrency: options.concurrency,
        stabilityMs: 50,
        maxRetries: 0,
        logLevel: "silent",
        stateDirectory: state,
        modelCache: options.modelCache,
      },
      pipelines: { benchmark: { watch: input, output, archive, failed, steps } },
    }),
  );

  for (let index = 0; index < options.jobs; index++) {
    await copyFile(options.input, join(input, `job-${index + 1}${extname(options.input)}`));
  }

  const shutdown = new AbortController();
  const depositedAt = Date.now();
  const timeout = AbortSignal.timeout(options.timeoutSeconds * 1000);
  delete process.env.PIXELFLOW_HEALTH_FILE;
  const watcher = runConfiguredWatch(config, shutdown.signal);

  try {
    await Promise.race([
      watcher.then(() => {
        throw new Error("The benchmark watcher exited before the batch completed.");
      }),
      (async () => {
        while (!timeout.aborted && !shutdown.signal.aborted) {
          const [completed, rejected] = await Promise.all([readdir(archive), readdir(failed)]);

          if (completed.length + rejected.length >= options.jobs) return;

          await setTimeout(100);
        }

        throw new Error("The benchmark batch exceeded its timeout.");
      })(),
    ]);
  } finally {
    shutdown.abort();
    await watcher;
  }

  return { steps, timings: jobTimings(state, depositedAt) };
}

try {
  const options = parseOptions();
  const { width, height, format } = await sharp(options.input).metadata();

  const input = {
    width,
    height,
    format,
    bytes: (await stat(options.input)).size,
    sha256: await sha256(options.input),
  };

  const root = await mkdtemp(join(tmpdir(), "pixelflow-watch-bench-"));
  console.error(`Benchmark workspace: ${root}`);

  try {
    const { steps, timings } = await watchBatch(root, options);

    const modelSha256 =
      options.scenario === "ben2"
        ? await sha256(join(options.modelCache, "ben2", "onnx", "model_fp16.onnx"))
        : undefined;

    console.log(
      JSON.stringify(
        {
          platform: process.platform,
          release: release(),
          arch: process.arch,
          node: process.version,
          sharp: sharp.versions.sharp,
          vips: sharp.versions.vips,
          cpu: cpus()[0]?.model,
          logicalCpus: availableParallelism(),
          hostRamBytes: totalmem(),
          scenario: options.scenario,
          engine: options.engine,
          concurrency: options.concurrency,
          jobs: options.jobs,
          peakRssKiB: process.resourceUsage().maxRSS,
          input,
          steps,
          modelSha256,
          timings,
        },
        null,
        2,
      ),
    );

    if (timings.length !== options.jobs || timings.some(({ status }) => status !== "completed")) {
      process.exitCode = 1;
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
