import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import PQueue from "p-queue";
import pino from "pino";
import type { BackgroundRemover } from "../application/background-remover.ts";
import type { FaceDetector } from "../application/face-detector.ts";
import type { Dashboard, ServiceOverview } from "../application/service-overview.ts";
import { recipeOutputNames } from "../domain/image-pipeline.ts";
import { cacheBackgroundRemover } from "./foreground-mask-cache.ts";
import type { MaskCacheLimits } from "./foreground-mask-cache.ts";
import {
  inlineRecipe,
  JobOptionsError,
  maxInlineDimension,
  maxInlinePixels,
  overrideRecipe,
} from "./http-job-recipe.ts";
import type { JobRecipeSelection } from "./http-job-recipe.ts";
import { pipelineRecipes } from "./pipeline-recipes.ts";
import { openSharpImage } from "./sharp-image.ts";
import { createGraphPipelineRenderer, createPipelineRenderer } from "./sharp-pipeline.ts";
import { loadWatchConfig } from "./watch-config.ts";
import { configRevision, reloadWatchConfig } from "./watch-config-reload.ts";
import { runWatchFolders } from "./watch-folder.ts";
import type { ActiveWatchRecipe } from "./watch-folder.ts";

type WatchConfig = Awaited<ReturnType<typeof loadWatchConfig>>;

/** Captures the listener, journal, topology and controls bound for the life of the service. */
function restartSettings({ settings, pipelines }: WatchConfig) {
  const {
    stateDirectory,
    http,
    s3,
    s3Input,
    concurrency,
    stabilityMs,
    maxRetries,
    scanIntervalSeconds,
    logLevel,
  } = settings;

  const directories = pipelines
    .map(({ id, directories, s3Input }) => ({ id, directories, s3Input }))
    .sort((left, right) => left.id.localeCompare(right.id));

  return JSON.stringify({
    stateDirectory,
    http,
    s3,
    s3Input,
    concurrency,
    stabilityMs,
    maxRetries,
    scanIntervalSeconds,
    logLevel,
    directories,
  });
}

/** Holds at most one generation of a model. Callers serialize initialization and inference. */
function modelSlot<T extends { close: () => Promise<void> }>(open: (key: string) => Promise<T>) {
  let current: Readonly<{ key: string; adapter: T }> | undefined;

  async function close() {
    const previous = current;
    current = undefined;
    await previous?.adapter.close();
  }

  return {
    current: () => current?.key,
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
 * Starts the configured watch folders and replaces their active recipes after validated YAML edits.
 *
 * @param file - YAML configuration file to load before accepting jobs.
 * @param shutdown - Signal to stop admissions and finish jobs already in progress.
 * @param dashboard - Optional HTML document served alongside the HTTP API.
 * @returns Resolves after the watchers, reload task and model sessions have closed.
 * @throws On invalid initial configuration, snapshot or model preparation failure, or a watch service error.
 */
export async function runConfiguredWatch(
  file: string,
  shutdown: AbortSignal,
  dashboard?: Dashboard,
): Promise<void> {
  const path = resolve(file);
  const base = dirname(path);

  const displayPath = (location: string) => {
    const result = relative(base, location);

    return isAbsolute(result) ? "On another volume (path hidden)" : result || ".";
  };

  const initialRevision = await configRevision(path).catch(() => undefined);
  const initial = await loadWatchConfig(path);
  const { settings, pipelines } = initial;

  if (shutdown.aborted) return;

  const recipes = pipelineRecipes(settings.stateDirectory, settings.modelCache);
  const logger = pino({ level: settings.logLevel });
  const inference = new PQueue({ concurrency: 1 });

  const ben2 = modelSlot(async (key) => {
    const directory = await recipes.modelDirectory(key, "BEN2");
    const { openBen2 } = await import("./ben2.ts");

    return openBen2(directory, true);
  });

  const ultraFace = modelSlot(async (key) => {
    const directory = await recipes.modelDirectory(key, "UltraFace");

    return (await import("./ultraface.ts")).openUltraFace(directory);
  });

  function renderer(
    recipe: Awaited<ReturnType<typeof recipes.load>>,
    maskCache: MaskCacheLimits | undefined,
  ) {
    const ben2Key = recipe.ben2;
    const ultraFaceKey = recipe.ultraFace;
    let previousModel: Awaited<ReturnType<typeof ben2.get>> | undefined;
    let cachedRemoval: BackgroundRemover | undefined;

    const remove: BackgroundRemover | undefined = ben2Key
      ? (image) =>
          inference.add(async () => {
            const model = await ben2.get(ben2Key);

            if (maskCache && model.cacheIdentity && model !== previousModel) {
              cachedRemoval = cacheBackgroundRemover(
                model.remove,
                join(settings.stateDirectory, "cache", "ben2"),
                model.cacheIdentity,
                maskCache,
                logger,
              );
              previousModel = model;
            }

            return (cachedRemoval ?? model.remove)(image);
          })
      : undefined;

    const detect: FaceDetector | undefined = ultraFaceKey
      ? (image, threshold) =>
          inference.add(async () => (await ultraFace.get(ultraFaceKey)).detect(image, threshold))
      : undefined;

    const createRenderer =
      recipe.engine === "graph" ? createGraphPipelineRenderer : createPipelineRenderer;

    return createRenderer(recipe.steps, remove, detect);
  }

  const validatedModels = new Set<string>();
  const reloadStop = new AbortController();
  const signal = AbortSignal.any([shutdown, reloadStop.signal]);
  let reload: Promise<void> | undefined;

  async function prepare(candidate: WatchConfig) {
    const { pipelineEngine, modelCache, maskCache } = candidate.settings;
    const store = pipelineRecipes(settings.stateDirectory, modelCache);
    const configured = new Map<string, ActiveWatchRecipe>();
    const validatedImages = new Set<string>();
    const resources = new Map<string, string>();
    const ben2Keys = new Set<string>();
    const ultraFaceKeys = new Set<string>();
    let faceModelKey: string | undefined;

    for (const { id, path } of candidate.resources) {
      if (signal.aborted) break;
      const key = await store.captureImage(path);
      const storedPath = await store.imagePath(key);
      const image = await openSharpImage(storedPath);
      const { width, height } = await image.metadata();

      if (width * height > maxInlinePixels || Math.max(width, height) > maxInlineDimension) {
        throw new Error(`Managed resource "${id}" exceeds the inline image limits.`);
      }

      await image.stats();
      validatedImages.add(storedPath);
      resources.set(id, key);
    }

    for (const { id, steps } of [...candidate.pipelines, ...candidate.presets]) {
      if (signal.aborted) break;

      const key = await store.save(pipelineEngine, steps);
      const recipe = await store.load(key);

      if (recipe.ben2) ben2Keys.add(recipe.ben2);

      if (recipe.ultraFace) ultraFaceKeys.add(recipe.ultraFace);

      if (recipe.ultraFace) faceModelKey = recipe.ultraFace;

      for (const step of recipe.steps) {
        const path =
          step.type === "watermark"
            ? step.image
            : step.type === "compose-background" && step.background.type === "image"
              ? step.background.image
              : undefined;

        if (!path || validatedImages.has(path)) continue;

        const image = await openSharpImage(path);
        await image.stats();
        validatedImages.add(path);
      }

      // Untested generations may be initialized only between inference calls.
      for (const [generation, slot] of [
        [recipe.ben2, ben2],
        [recipe.ultraFace, ultraFace],
      ] as const) {
        if (!generation || validatedModels.has(generation) || signal.aborted) continue;

        await inference.add(async () => {
          if (signal.aborted) return;
          await slot.get(generation);
          validatedModels.add(generation);
        });
      }

      configured.set(id, {
        key,
        outputNames: recipeOutputNames(recipe.steps),
        render: renderer(recipe, maskCache),
      });
    }

    return {
      configured,
      maskCache,
      resources,
      engine: pipelineEngine,
      faceModelKey,
      ben2Keys,
      ultraFaceKeys,
    };
  }

  try {
    let active = await prepare(initial);

    if (signal.aborted) return;

    const restart = restartSettings(initial);

    async function select(selection: JobRecipeSelection) {
      const current = active;

      if ("inline" in selection) {
        const steps = inlineRecipe(selection.inline.steps, current.resources);
        const key = await recipes.saveDefinition({ engine: current.engine, steps });

        return { key, outputNames: recipeOutputNames(steps) };
      }

      const preset = current.configured.get(selection.preset);

      if (!preset) throw new JobOptionsError(422, "unknown_preset", "Preset was not found.");

      if (!selection.overrides) return preset;

      const original = await recipes.definition(preset.key);
      const steps = overrideRecipe(original.steps, selection.overrides);
      const key = await recipes.saveDefinition({ ...original, steps });

      return { key, outputNames: recipeOutputNames(steps) };
    }

    reload = reloadWatchConfig(
      path,
      initialRevision,
      async () => {
        const candidate = await loadWatchConfig(path);

        if (restartSettings(candidate) !== restart) {
          throw new Error("Changing the directory layout or service settings requires a restart.");
        }

        const replacement = await prepare(candidate);

        return () => {
          active = replacement;
        };
      },
      logger,
      signal,
    );

    await runWatchFolders(
      pipelines.map(({ id, directories, s3Input }) => {
        const configuredPipeline = {
          id,
          directories,
          stabilityMs: settings.stabilityMs,
          select,
          active() {
            const recipe = active.configured.get(id);

            if (!recipe) throw new Error(`No active recipe for pipeline "${id}".`);

            return recipe;
          },
          async resolve(key: string) {
            return renderer(await recipes.load(key), active.maskCache);
          },
        };

        if (s3Input === undefined) return configuredPipeline;

        return { ...configuredPipeline, s3Input };
      }),
      settings.concurrency,
      logger,
      signal,
      {
        ...settings,
        dashboard,
        displayPath,
        serviceOverview(): Omit<ServiceOverview, "queued" | "running"> {
          const models = [
            { name: "BEN2", keys: active.ben2Keys, loaded: ben2.current() },
            { name: "UltraFace", keys: active.ultraFaceKeys, loaded: ultraFace.current() },
          ];

          return {
            models: models.flatMap(({ name, keys, loaded }) =>
              keys.size ? [{ name, loaded: loaded !== undefined && keys.has(loaded) }] : [],
            ),
            concurrency: settings.concurrency,
            inferenceConcurrency: 1,
            maxRetries: settings.maxRetries,
            modelCache: displayPath(settings.modelCache),
            maskCache: active.maskCache
              ? {
                  ...active.maskCache,
                  path: displayPath(join(settings.stateDirectory, "cache", "ben2")),
                }
              : null,
          };
        },
      },
      () => ({
        engine: active.engine,
        imageResourceIds: Array.from(active.resources.keys()),
        presets: Array.from(active.configured, ([id, recipe]) => ({
          id,
          outputs: recipe.outputNames,
        })),
      }),
      {
        active: () => active.faceModelKey,
        detector: (key) => (image, threshold) =>
          inference.add(async () => (await ultraFace.get(key)).detect(image, threshold)),
      },
    );
  } finally {
    reloadStop.abort();

    try {
      await reload;
    } finally {
      await Promise.all([ben2.close(), ultraFace.close()]);
    }
  }
}
