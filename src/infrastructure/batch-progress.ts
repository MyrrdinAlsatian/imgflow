import * as v from "valibot";
import type { SeriesProgressEvent, SeriesStep } from "../application/series-progress.ts";
import type { SeriesMode } from "./series-render.ts";

const stepName = v.picklist(["measure", "render", "contact-sheet", "publish"]);
const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const stepSchema = v.strictObject({
  id: stepName,
  status: v.picklist(["pending", "running", "completed", "failed", "interrupted"]),
  total: count,
  processed: count,
  failed: count,
  currentImage: v.nullable(count),
  currentPage: v.optional(v.nullable(count)),
});

/** Validates the latest public checkpoint before it is returned to HTTP clients. */
export const batchProgressSchema = v.strictObject({
  attempt: count,
  currentStep: v.nullable(stepName),
  updatedAt: count,
  steps: v.array(stepSchema),
});

export type BatchProgress = v.InferOutput<typeof batchProgressSchema>;

/** Creates a queued or fresh attempt checkpoint with the appropriate steps for its mode. */
export function initialBatchProgress(
  mode: SeriesMode,
  images: number,
  attempt: number,
  pages = 0,
): BatchProgress {
  const ids: SeriesStep[] = mode === "align" ? ["measure", "render"] : ["render"];
  if (pages > 0) ids.push("contact-sheet");
  ids.push("publish");

  return {
    attempt,
    currentStep: null,
    updatedAt: Date.now(),
    steps: ids.map((id) => ({
      id,
      status: "pending",
      total: id === "contact-sheet" ? pages : id === "publish" ? 1 : images,
      processed: 0,
      failed: 0,
      currentImage: null,
      currentPage: id === "contact-sheet" ? null : undefined,
    })),
  };
}

/** Applies an observed stage or image transition to an immutable checkpoint. */
export function advanceBatchProgress(
  progress: BatchProgress,
  event: SeriesProgressEvent,
): BatchProgress {
  const steps = progress.steps.map((step): BatchProgress["steps"][number] => {
    if (step.id !== event.step) return step;

    if (event.type === "start") return { ...step, status: "running" };

    if (event.type === "finish") {
      return {
        ...step,
        status: "completed",
        processed: step.id === "publish" ? step.total : step.processed,
        currentImage: null,
      };
    }
    if (event.type === "page") {
      return event.status === "running"
        ? { ...step, currentPage: event.page }
        : { ...step, currentPage: null, processed: step.processed + 1 };
    }

    if (event.item.status === "running") return { ...step, currentImage: event.item.image };

    return {
      ...step,
      processed: step.processed + 1,
      failed: step.failed + Number(event.item.status === "failed"),
      currentImage: null,
    };
  });

  return {
    ...progress,
    currentStep: event.type === "finish" ? null : event.step,
    updatedAt: Date.now(),
    steps,
  };
}

/** Marks an open attempt without losing the counters that were already checkpointed. */
export function stopBatchProgress(
  progress: BatchProgress,
  status: "failed" | "interrupted",
  updatedAt = Date.now(),
): BatchProgress {
  const stopped =
    progress.currentStep ??
    (status === "failed"
      ? progress.steps.find((step) => step.status === "pending")?.id
      : undefined);

  if (!stopped) return progress;

  return {
    ...progress,
    currentStep: null,
    updatedAt,
    steps: progress.steps.map((step) => (step.id === stopped ? { ...step, status } : step)),
  };
}
