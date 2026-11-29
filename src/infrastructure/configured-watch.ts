import { join } from "node:path";
import PQueue from "p-queue";
import pino from "pino";
import type { BackgroundRemover } from "../application/background-remover.ts";
import type { FaceDetector } from "../application/face-detector.ts";
import { exportManifestName, variantOutputName } from "../domain/image-pipeline.ts";
import { cacheBackgroundRemover } from "./foreground-mask-cache.ts";
import { pipelineRecipes } from "./pipeline-recipes.ts";
import { createGraphPipelineRenderer, createPipelineRenderer } from "./sharp-pipeline.ts";
import { loadWatchConfig } from "./watch-config.ts";
import { runWatchFolders } from "./watch-folder.ts";

/** Holds at most one generation of a model. Callers serialize initialization and inference. */
function modelSlot<T extends { close: () => Promise<void> }>(open: (key: string) => Promise<T>) {
  let current: Readonly<{ key: string; adapter: T }> | undefined;

  async function close() {
    const previous = current;
    current = undefined;
    await previous?.adapter.close();
  }

  return {
    async get(key: string) {
      if (current?.key === key) return current.adapter;
      await close();
      const adapter = await open(key);
      current = { key, adapter };

      return adapter;
    },
    close,
  };
}

/**
 * Validates YAML, saves immutable recipes and starts all configured watch folders.
 *
 * @param file - YAML configuration file to load before accepting jobs.
 * @param shutdown - Signal to stop admissions and finish jobs already in progress.
 * @returns Resolves after watcher shutdown and release of loaded model sessions.
 * @throws On invalid configuration, snapshot or model preparation failure, or a watch service error.
 */
export async function runConfiguredWatch(file: string, shutdown: AbortSignal): Promise<void> {
  const { settings, pipelines } = await loadWatchConfig(file);

  if (shutdown.aborted) return;

  const recipes = pipelineRecipes(settings.stateDirectory, settings.modelCache);
  const logger = pino({ level: settings.logLevel });
  const inference = new PQueue({ concurrency: 1 });

  const ben2 = modelSlot(async (key) => {
    const directory = await recipes.modelDirectory(key, "BEN2");
    const { openBen2 } = await import("./ben2.ts");
    const model = await openBen2(directory, settings.maskCache !== undefined);

    const remove =
      model.cacheIdentity && settings.maskCache
        ? cacheBackgroundRemover(
            model.remove,
            join(settings.stateDirectory, "cache", "ben2"),
            model.cacheIdentity,
            settings.maskCache,
            logger,
          )
        : model.remove;

    return { remove, close: model.close };
  });

  const ultraFace = modelSlot(async (key) => {
    const directory = await recipes.modelDirectory(key, "UltraFace");

    return (await import("./ultraface.ts")).openUltraFace(directory);
  });

  function renderer(recipe: Awaited<ReturnType<typeof recipes.load>>) {
    const ben2Key = recipe.ben2;
    const ultraFaceKey = recipe.ultraFace;

    const remove: BackgroundRemover | undefined = ben2Key
      ? (image) => inference.add(async () => (await ben2.get(ben2Key)).remove(image))
      : undefined;

    const detect: FaceDetector | undefined = ultraFaceKey
      ? (image, threshold) =>
          inference.add(async () => (await ultraFace.get(ultraFaceKey)).detect(image, threshold))
      : undefined;

    const createRenderer =
      recipe.engine === "graph" ? createGraphPipelineRenderer : createPipelineRenderer;

    return createRenderer(recipe.steps, remove, detect);
  }

  const resolve = async (key: string) => renderer(await recipes.load(key));

  try {
    const configured = [];

    for (const { id, directories, steps } of pipelines) {
      const key = await recipes.save(settings.pipelineEngine, steps);
      const recipe = await recipes.load(key);

      if (shutdown.aborted) return;

      if (recipe.ben2) await ben2.get(recipe.ben2);

      if (recipe.ultraFace) await ultraFace.get(recipe.ultraFace);
      configured.push({
        id,
        directories,
        outputNames: steps.flatMap((step) => {
          if (step.type !== "export") return [];
          const names = step.variants.map(variantOutputName);

          if (step.manifest) names.push(exportManifestName);

          return names;
        }),
        stabilityMs: settings.stabilityMs,
        render: renderer(recipe),
        recipe: { id: key, resolve },
      });
    }

    await runWatchFolders(configured, settings.concurrency, logger, shutdown, settings);
  } finally {
    await Promise.all([ben2.close(), ultraFace.close()]);
  }
}
