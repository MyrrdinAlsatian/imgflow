import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type PQueue from "p-queue";
import type { Logger } from "pino";
import * as v from "valibot";
import type { FaceDetector } from "../application/face-detector.ts";
import type { SeriesProgressObserver } from "../application/series-progress.ts";
import { contactSheetPageCount } from "../domain/contact-sheet.ts";
import {
  advanceBatchProgress,
  batchProgressSchema,
  initialBatchProgress,
  stopBatchProgress,
} from "./batch-progress.ts";
import type { BatchProgress } from "./batch-progress.ts";
import type { ArtifactMirror } from "./artifact-mirror.ts";
import { JobOptionsError, maxInlineDimension, maxInlinePixels } from "./http-job-recipe.ts";
import {
  flushSeriesDirectory,
  renderSeries,
  seriesFrameFields,
  validSeriesMargins,
} from "./series-render.ts";
import { readFileStamp } from "./watch-files.ts";

export const maxBatchImages = 16;
export const maxBatchEnvelopeBytes = 16 * 1024;

const batchOptions = v.pipe(
  v.variant("mode", [
    v.strictObject({
      version: v.literal(1),
      mode: v.literal("normalize"),
      ...seriesFrameFields,
      alignment: v.optional(v.picklist(["center", "face"]), "center"),
    }),
    v.strictObject({
      version: v.literal(1),
      mode: v.literal("align"),
      ...seriesFrameFields,
      alignment: v.optional(v.picklist(["bottom", "center", "face"]), "bottom"),
    }),
  ]),
  v.check(
    (options) => validSeriesMargins(options),
    "Leave at least one pixel of content on each axis.",
  ),
  v.check(
    ({ canvas }) =>
      canvas.width <= maxInlineDimension &&
      canvas.height <= maxInlineDimension &&
      canvas.width * canvas.height <= maxInlinePixels,
    "The batch canvas exceeds the HTTP image limits.",
  ),
);

type BatchOptions = v.InferOutput<typeof batchOptions>;

type BatchImage = Readonly<{ file: File; name: string }>;

export type BatchFaceModels = Readonly<{
  active(): string | undefined;
  detector(key: string): FaceDetector;
}>;

const batchId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const inputName = v.pipe(v.string(), v.regex(/^[0-9]{4}\.(jpg|png|webp)$/));

const requestRecord = v.strictObject({
  options: batchOptions,
  sources: v.pipe(v.array(inputName), v.minLength(1), v.maxLength(maxBatchImages)),
  ultraFace: v.optional(v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/))),
});

const summary = v.strictObject({ completed: v.number(), failed: v.number() });

const failureRecord = v.strictObject({
  failed: v.literal(true),
  progress: v.optional(batchProgressSchema),
});

const emptyOutputs: readonly string[] = [];

/** Validates HTTP batch options independently of local paths and the watcher topology. */
export function parseBatchOptions(text: string): BatchOptions {
  let input: unknown;

  try {
    input = JSON.parse(text);
  } catch {
    throw new JobOptionsError(400, "invalid_json", "The options part must contain valid JSON.");
  }

  const result = v.safeParse(batchOptions, input, { abortEarly: true });

  if (!result.success) {
    const issue = result.issues[0];
    throw new JobOptionsError(
      422,
      "invalid_batch_options",
      issue?.message ?? "Invalid batch options.",
    );
  }

  return result.output;
}

/** Accepts only predictable filenames from an atomically published batch. */
export function isBatchOutput(name: string): boolean {
  return name === "manifest.json" || /^(?:contact-)?[0-9]{4}\.webp$/.test(name);
}

async function readJson<TSchema extends v.GenericSchema>(
  file: string,
  schema: TSchema,
): Promise<v.InferOutput<TSchema> | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(file, "utf8"));

    return v.parse(schema, value);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Replaces a live checkpoint atomically so polling never sees a partially written JSON file. */
async function saveProgress(directory: string, progress: BatchProgress): Promise<void> {
  const temporary = join(directory, ".progress");
  await writeFile(temporary, JSON.stringify(progress), { flush: true });
  await rename(temporary, join(directory, "progress.json"));
  await flushSeriesDirectory(directory);
}

/** Owns durable batch admissions and schedules replay on the watcher's shared render queue. */
export async function openBatchJobs(
  stateDirectory: string,
  queue: PQueue,
  logger: Logger,
  signal: AbortSignal,
  faceModels?: BatchFaceModels,
  mirror?: Pick<ArtifactMirror, "stage">,
) {
  const root = join(stateDirectory, "batches");
  const jobs = new Map<string, Promise<void>>();
  const running = new Set<string>();
  await mkdir(root, { recursive: true });
  await flushSeriesDirectory(stateDirectory);

  async function find(id: string) {
    if (!batchId.test(id)) return undefined;

    const directory = join(root, id);

    if (!(await readFileStamp(join(directory, "request.json")))) return undefined;

    const outputDirectory = join(directory, "output");
    const counts = await readJson(join(outputDirectory, "status.json"), summary);

    if (counts) {
      const outputs = (await readdir(outputDirectory)).filter(isBatchOutput).sort();
      const progress = await readJson(join(outputDirectory, "progress.json"), batchProgressSchema);

      return {
        status: counts.completed === 0 ? ("failed" as const) : ("completed" as const),
        counts,
        outputs,
        outputDirectory,
        progress,
      };
    }

    const failure = await readJson(join(directory, "failure.json"), failureRecord);

    if (failure) {
      return {
        status: "failed" as const,
        outputs: emptyOutputs,
        error: "The batch could not be published.",
        progress: failure.progress,
      };
    }

    const progress = await readJson(join(directory, "progress.json"), batchProgressSchema);
    const active = running.has(id);

    return {
      status: active ? ("running" as const) : ("pending" as const),
      outputs: emptyOutputs,
      progress:
        !active && progress
          ? stopBatchProgress(progress, "interrupted", progress.updatedAt)
          : progress,
    };
  }

  async function processBatch(id: string) {
    if (signal.aborted) return;

    const directory = join(root, id);
    const staging = join(directory, ".render");
    let progress: BatchProgress | undefined;

    try {
      const record = await readJson(join(directory, "request.json"), requestRecord);

      if (!record) throw new Error("The persisted batch request is missing.");
      const { options, sources, ultraFace } = record;
      const previous = await readJson(join(directory, "progress.json"), batchProgressSchema);
      progress = initialBatchProgress(
        options.mode,
        sources.length,
        (previous?.attempt ?? 0) + 1,
        contactSheetPageCount(sources.length, options.contactSheet),
      );
      await saveProgress(directory, progress);
      running.add(id);

      const observe: SeriesProgressObserver = async (event) => {
        if (!progress) return;
        progress = advanceBatchProgress(progress, event);
        await saveProgress(directory, progress);
      };

      const detect = ultraFace && faceModels ? faceModels.detector(ultraFace) : undefined;

      if (options.alignment === "face" && !detect)
        throw new Error("The persisted face model cannot be loaded.");

      await rm(staging, { recursive: true, force: true });
      await mkdir(staging, { mode: 0o700 });

      const counts = await renderSeries(
        sources.map((source) => ({ source, path: join(directory, source) })),
        options,
        options.mode,
        staging,
        signal,
        detect,
        (error) => {
          logger.warn({ batchId: id, err: error }, "Batch image failed");

          return error.message === "No foreground was detected."
            ? error.message
            : "The image could not be rendered.";
        },
        observe,
      );

      await observe({ type: "start", step: "publish" });
      await writeFile(join(staging, "status.json"), JSON.stringify(counts), {
        flag: "wx",
        flush: true,
      });
      await saveProgress(
        staging,
        advanceBatchProgress(progress, { type: "finish", step: "publish" }),
      );

      if (mirror) await mirror.stage(staging, (await readdir(staging)).filter(isBatchOutput));
      await flushSeriesDirectory(staging);
      signal.throwIfAborted();
      await rename(staging, join(directory, "output"));
      await flushSeriesDirectory(directory);
    } catch (error) {
      if (signal.aborted) {
        if (progress) await saveProgress(directory, stopBatchProgress(progress, "interrupted"));

        return;
      }

      logger.error({ batchId: id, err: error }, "Batch publication failed");
      const temporary = join(directory, ".failure");
      const failed = { failed: true, progress: progress && stopBatchProgress(progress, "failed") };
      await writeFile(temporary, JSON.stringify(failed), { flush: true });
      await rename(temporary, join(directory, "failure.json"));
      await flushSeriesDirectory(directory);
    } finally {
      running.delete(id);
      await rm(staging, { recursive: true, force: true });
    }
  }

  function schedule(id: string) {
    if (jobs.has(id) || signal.aborted) return;

    const task = queue
      .add(async () => {
        try {
          await processBatch(id);
        } catch (err) {
          logger.error({ batchId: id, err }, "Batch worker failed");
        }
      })
      .finally(() => jobs.delete(id));

    jobs.set(id, task);
  }

  return {
    find,
    async submit(options: BatchOptions, images: readonly BatchImage[]) {
      const ultraFace = options.alignment === "face" ? faceModels?.active() : undefined;

      if (options.alignment === "face" && !ultraFace) {
        throw new JobOptionsError(
          422,
          "face_model_unavailable",
          "Face alignment requires an active UltraFace recipe on the server.",
        );
      }

      signal.throwIfAborted();
      const id = randomUUID();
      const staging = await mkdtemp(join(root, ".upload-"));
      const sources: string[] = [];

      try {
        for (const [index, { file, name }] of images.entries()) {
          const source = `${String(index + 1).padStart(4, "0")}${extname(name)}`;
          await writeFile(join(staging, source), new Uint8Array(await file.arrayBuffer()), {
            flag: "wx",
            flush: true,
          });
          sources.push(source);
        }

        await writeFile(
          join(staging, "request.json"),
          JSON.stringify({ options, sources, ultraFace }),
          { flag: "wx", flush: true },
        );
        await saveProgress(
          staging,
          initialBatchProgress(
            options.mode,
            sources.length,
            0,
            contactSheetPageCount(sources.length, options.contactSheet),
          ),
        );
        await flushSeriesDirectory(staging);
        signal.throwIfAborted();
        await rename(staging, join(root, id));
        await flushSeriesDirectory(root);
      } finally {
        await rm(staging, { recursive: true, force: true });
      }

      schedule(id);

      return id;
    },
    async recover() {
      for (const entry of await readdir(root, { withFileTypes: true })) {
        if (signal.aborted) return;

        if (!entry.isDirectory() || !batchId.test(entry.name)) continue;

        try {
          if ((await find(entry.name))?.status === "pending") schedule(entry.name);
        } catch (err) {
          logger.error({ batchId: entry.name, err }, "Could not recover batch");
        }
      }
    },
    async close() {
      await Promise.all(jobs.values());
    },
  };
}
