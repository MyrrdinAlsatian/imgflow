import { join } from "node:path";
import PQueue from "p-queue";
import pino from "pino";
import type { BackgroundRemover } from "../application/background-remover.ts";
import type { FaceDetector } from "../application/face-detector.ts";
import { exportManifestName, variantOutputName } from "../domain/image-pipeline.ts";
import { cacheBackgroundRemover } from "./foreground-mask-cache.ts";
import { createGraphPipelineRenderer, createPipelineRenderer } from "./sharp-pipeline.ts";
import { loadWatchConfig } from "./watch-config.ts";
import { runWatchFolders } from "./watch-folder.ts";

/**
 * Validates the YAML and starts every configured folder. Pipelines share the required local
 * model sessions, with one inference at a time across BEN2 and UltraFace.
 *
 * @param file - YAML configuration file to load before starting any watchers.
 * @param shutdown - Signal to stop admissions and finish jobs already in progress.
 * @returns Resolves after watcher shutdown and release of the model session, when loaded.
 * @throws On invalid configuration, model initialization failure or a watch service error.
 */
export async function runConfiguredWatch(file: string, shutdown: AbortSignal): Promise<void> {
  const { settings, pipelines } = await loadWatchConfig(file);

  if (shutdown.aborted) return;

  const needsModel = pipelines.some(({ steps }) =>
    steps.some((step) => step.type === "remove-background"),
  );

  const model = needsModel
    ? await (
        await import("./ben2.ts")
      ).openBen2(settings.modelCache, settings.maskCache !== undefined)
    : undefined;

  const needsFace = pipelines.some(({ steps }) => steps.some(({ type }) => type === "face-crop"));
  let face: Awaited<ReturnType<typeof import("./ultraface.ts").openUltraFace>> | undefined;

  try {
    face = needsFace
      ? await (await import("./ultraface.ts")).openUltraFace(settings.modelCache)
      : undefined;

    // Keep inference serial even if independent image jobs can run concurrently.
    const inference = new PQueue({ concurrency: 1 });

    const logger = pino({ level: settings.logLevel });

    let remove: BackgroundRemover | undefined = model
      ? (image) => inference.add(() => model.remove(image))
      : undefined;

    if (remove && model?.cacheIdentity && settings.maskCache) {
      remove = cacheBackgroundRemover(
        remove,
        join(settings.stateDirectory, "cache", "ben2"),
        model.cacheIdentity,
        settings.maskCache,
        logger,
      );
    }

    const detector = face?.detect;

    const detect: FaceDetector | undefined = detector
      ? (image, threshold) => inference.add(() => detector(image, threshold))
      : undefined;

    const createRenderer =
      settings.pipelineEngine === "graph" ? createGraphPipelineRenderer : createPipelineRenderer;

    await runWatchFolders(
      pipelines.map(({ id, directories, steps }) => ({
        id,
        directories,
        outputNames: steps.flatMap((step) => {
          if (step.type !== "export") return [];
          const names = step.variants.map(variantOutputName);

          if (step.manifest) names.push(exportManifestName);

          return names;
        }),
        stabilityMs: settings.stabilityMs,
        render: createRenderer(steps, remove, detect),
      })),
      settings.concurrency,
      logger,
      shutdown,
      settings,
    );
  } finally {
    await Promise.all([model?.close(), face?.close()]);
  }
}
