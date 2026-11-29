import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as v from "valibot";
import type { PipelineStep } from "../domain/image-pipeline.ts";
import { ultraFaceModel } from "./ultraface-model.ts";
import { recipeSteps } from "./watch-config.ts";

/** Local BEN2 files needed to initialize a session without access to the source model cache. */
const ben2RecipeFiles = [
  "ben2/config.json",
  "ben2/preprocessor_config.json",
  "ben2/onnx/model_fp16.onnx",
] as const;

const id = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/));

const recipeSchema = v.strictObject({
  version: v.literal(1),
  engine: v.picklist(["linear", "graph"]),
  steps: recipeSteps,
  ben2: v.optional(id),
  ultraFace: v.optional(id),
});

type Recipe = v.InferOutput<typeof recipeSchema>;

type Resource = Readonly<{ source: string; name: string }>;

type ResourceDigest = Readonly<{ name: string; digest: string }>;

const hashText = (text: string) => createHash("sha256").update(text).digest("hex");

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(path)) hash.update(chunk);

  return hash.digest("hex");
}

async function flush(path: string, mode: "r" | "r+" = "r"): Promise<void> {
  const handle = await open(path, mode);

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

/** Publishes a complete directory by rename. An identical concurrent writer may win the race. */
async function publish(root: string, key: string, populate: (path: string) => Promise<void>) {
  const target = join(root, key);

  if (await exists(target)) return;

  const staging = join(root, `.recipe-${randomUUID()}`);
  await mkdir(staging, { recursive: true, mode: 0o700 });

  try {
    await populate(staging);

    if (process.platform !== "win32") await flush(staging);

    try {
      await rename(staging, target);
    } catch (error) {
      if (!(await exists(target))) throw error;
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

function imageReferences(
  step: PipelineStep,
  replace: (image: string) => Promise<string>,
): Promise<PipelineStep> {
  if (step.type === "watermark") {
    return replace(step.image).then((image) => ({ ...step, image }));
  }

  if (step.type === "compose-background" && step.background.type === "image") {
    const background = step.background;

    return replace(background.image).then((image) => ({
      ...step,
      background: { ...background, image },
    }));
  }

  return Promise.resolve(step);
}

/** Creates and reads immutable versioned recipes and their content-addressed local resources. */
export function pipelineRecipes(stateDirectory: string, modelCache: string) {
  const root = join(stateDirectory, "recipes");
  const resources = join(root, "resources");
  const definitions = join(root, "definitions");
  const resourcePath = (key: string) => join(resources, v.parse(id, key));

  function fingerprint(entries: readonly ResourceDigest[]) {
    return hashText(JSON.stringify(entries.map(({ name, digest }) => [name, digest])));
  }

  async function verify(key: string, names: readonly string[]): Promise<string> {
    const directory = resourcePath(key);
    const entries: ResourceDigest[] = [];

    for (const name of names) {
      entries.push({ name, digest: await hashFile(join(directory, name)) });
    }

    if (fingerprint(entries) !== key)
      throw new Error(`Recipe resource checksum mismatch: "${key}".`);

    return directory;
  }

  async function capture(files: readonly Resource[]): Promise<string> {
    const entries: (Resource & ResourceDigest)[] = [];

    for (const { source, name } of files) {
      try {
        entries.push({ source, name, digest: await hashFile(source) });
      } catch (cause) {
        throw new Error(`Recipe resource is unavailable: "${source}".`, { cause });
      }
    }

    const key = fingerprint(entries);
    await publish(resources, key, async (staging) => {
      const directories = new Set<string>();

      for (const { source, name, digest } of entries) {
        const target = join(staging, name);
        await mkdir(dirname(target), { recursive: true });
        await copyFile(source, target);

        if ((await hashFile(target)) !== digest) {
          throw new Error(`Recipe resource changed while being copied: "${source}".`);
        }

        await flush(target, process.platform === "win32" ? "r+" : "r");

        for (let parent = dirname(target); parent !== staging; parent = dirname(parent)) {
          directories.add(parent);
        }
      }

      if (process.platform !== "win32") {
        for (const directory of directories) await flush(directory);
      }
    });

    return key;
  }

  const modelFiles = { BEN2: ben2RecipeFiles, UltraFace: [ultraFaceModel.path] };
  const models = new Map<keyof typeof modelFiles, Promise<string>>();

  function captureModel(model: keyof typeof modelFiles) {
    const previous = models.get(model);

    if (previous) return previous;

    const captured = (async () => {
      try {
        return await capture(
          modelFiles[model].map((name) => ({ name, source: join(modelCache, name) })),
        );
      } catch (cause) {
        throw new Error(
          `${model} model file is unavailable in "${modelCache}". Prepare the local cache first.`,
          { cause },
        );
      }
    })();

    models.set(model, captured);

    return captured;
  }

  /**
   * Persists a recipe whose image and model references already belong to this store.
   * Used to derive new snapshots without recapturing a preset's resources.
   */
  async function saveDefinition({
    engine,
    steps,
    ben2,
    ultraFace,
  }: Omit<Recipe, "version" | "steps"> & { steps: readonly PipelineStep[] }): Promise<string> {
    // The existing option schema accepts aspect ratios in their canonical string form.
    const serialized = steps.map((step) =>
      "aspectRatio" in step
        ? { ...step, aspectRatio: `${step.aspectRatio.width}:${step.aspectRatio.height}` }
        : step,
    );

    const content = JSON.stringify({ version: 1, engine, steps: serialized, ben2, ultraFace });
    const key = hashText(content);
    await publish(definitions, key, (directory) =>
      writeFile(join(directory, "recipe.json"), content, { flag: "wx", flush: true }),
    );

    if (process.platform !== "win32") {
      if (await exists(resources)) await flush(resources);
      await flush(definitions);
      await flush(root);
      await flush(stateDirectory);
    }

    return key;
  }

  /** Verifies and reads a definition with its original resource fingerprints. */
  async function definition(key: string): Promise<Recipe> {
    const path = join(definitions, v.parse(id, key), "recipe.json");
    const content = await readFile(path, "utf8");

    if (hashText(content) !== key) throw new Error(`Pipeline recipe checksum mismatch: "${key}".`);
    const value: unknown = JSON.parse(content);

    return v.parse(recipeSchema, value);
  }

  /** Captures an operator-managed image and returns its immutable reference. */
  const captureImage = (source: string) => capture([{ source, name: "image" }]);

  /** Verifies and resolves an image reference already held in the resource store. */
  const imagePath = async (key: string) => join(await verify(key, ["image"]), "image");

  return {
    definition,
    saveDefinition,
    captureImage,
    imagePath,
    /** Verifies the captured files and returns the layout expected by the model adapter. */
    modelDirectory: (key: string, model: keyof typeof modelFiles) => verify(key, modelFiles[model]),
    /** Saves the fully defaulted steps, engine and resources before any job can use them. */
    async save(engine: Recipe["engine"], steps: readonly PipelineStep[]): Promise<string> {
      const frozen = [];

      for (const step of steps) {
        frozen.push(await imageReferences(step, captureImage));
      }

      const ben2 = steps.some(({ type }) => type === "remove-background")
        ? await captureModel("BEN2")
        : undefined;

      const ultraFace = steps.some(({ type }) => type === "face-crop")
        ? await captureModel("UltraFace")
        : undefined;

      return saveDefinition({ engine, steps: frozen, ben2, ultraFace });
    },
    /** Checks the fingerprint and schema before resolving paths in the local resource store. */
    async load(key: string) {
      const recipe = await definition(key);
      const steps = await Promise.all(recipe.steps.map((step) => imageReferences(step, imagePath)));

      return { ...recipe, steps };
    },
  };
}
