import { readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import * as v from "valibot";
import { parse } from "yaml";
import {
  autoCropDefaults,
  fitsImageCanvas,
  maxAnalysisResolution,
  reduceAspectRatio,
} from "../domain/auto-crop.ts";
import {
  blurSigmaRange,
  maxImageDimension,
  maxImagePixels,
  maxImageQuality,
  pixelBlockSizeRange,
} from "../domain/image.ts";
import {
  lqipDefaults,
  lqipOutputName,
  maxLqipDimension,
  variantMetadataPolicies,
  variantOutputName,
} from "../domain/image-pipeline.ts";
import type { PipelineStep } from "../domain/image-pipeline.ts";
import { defaultPaletteColors, maxPaletteColors, paletteFormats } from "../domain/color-palette.ts";
import { colorCorrectionRange } from "../domain/color-correction.ts";
import { dropShadowDefaults } from "../domain/drop-shadow.ts";
import { defaultMaxRetries, defaultScanIntervalSeconds } from "../domain/job.ts";
import type { WatchDirectories } from "./watch-files.ts";

type LoadedWatchPipeline = Readonly<{
  id: string;
  steps: PipelineStep[];
  directories: WatchDirectories;
  s3Input?: Readonly<{ prefix: string }> | undefined;
}>;

const pathSchema = v.pipe(
  v.string(),
  v.check((value) => value.trim().length > 0, "Expected a path."),
);

const s3BucketSchema = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/));

const s3RegionSchema = v.optional(v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/)), "us-east-1");

const s3EndpointSchema = v.pipe(
  v.string(),
  v.url(),
  v.check((value) => {
    const url = URL.parse(value);

    return (
      url !== null &&
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }, "Expected an HTTP or HTTPS endpoint without credentials, query or fragment."),
);

const s3InputPrefixSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\/?$/i),
  v.transform((value) => (value.endsWith("/") ? value : `${value}/`)),
);

const nameSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i, "Expected a portable name."),
  v.check((value) => !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(value), "Name is reserved."),
);

const color = v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i, "Expected an opaque #RRGGBB color."));
const positive = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const dimension = v.pipe(positive, v.maxValue(maxImageDimension));
const lqipDimension = v.pipe(positive, v.maxValue(maxLqipDimension));
const quality = v.pipe(positive, v.maxValue(maxImageQuality));
const proportion = v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1));

const colorMultiplier = v.optional(
  v.pipe(
    v.number(),
    v.finite(),
    v.minValue(colorCorrectionRange.min),
    v.maxValue(colorCorrectionRange.max),
  ),
  1,
);

const shadowOffset = v.pipe(
  v.number(),
  v.safeInteger(),
  v.minValue(-maxImageDimension),
  v.maxValue(maxImageDimension),
);

const cropMargin = v.optional(proportion, autoCropDefaults.padding);

const cropPadding = v.union([
  proportion,
  v.strictObject({ top: cropMargin, right: cropMargin, bottom: cropMargin, left: cropMargin }),
]);

const byte = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(255));

const backgroundColor = v.union([v.literal("transparent"), color]);

const aspectRatio = v.pipe(
  v.string(),
  v.regex(/^[1-9][0-9]{0,4}:[1-9][0-9]{0,4}$/, "Expected a positive integer ratio such as 4:5."),
  v.transform((value) => {
    const [width, height] = value.split(":").map(Number);

    return reduceAspectRatio(width!, height!);
  }),
  v.check(fitsImageCanvas, "The smallest canvas for this ratio exceeds the image limits."),
);

const name = v.optional(nameSchema, "image");
const variantResize = v.strictObject({ width: dimension, height: dimension });

const variantEffects = v.pipe(
  v.strictObject({
    blurSigma: v.optional(
      v.pipe(
        v.number(),
        v.finite(),
        v.minValue(blurSigmaRange.min),
        v.maxValue(blurSigmaRange.max),
      ),
    ),
    pixelBlockSize: v.optional(
      v.pipe(
        v.number(),
        v.safeInteger(),
        v.minValue(pixelBlockSizeRange.min),
        v.maxValue(pixelBlockSizeRange.max),
      ),
    ),
  }),
  v.check(
    ({ blurSigma, pixelBlockSize }) => blurSigma !== undefined || pixelBlockSize !== undefined,
    "Configure at least one image effect.",
  ),
);

const variantOptions = {
  resize: v.optional(variantResize),
  widths: v.optional(
    v.pipe(
      v.array(dimension),
      v.minLength(1),
      v.maxLength(12),
      v.transform((widths) => [...new Set(widths)].sort((left, right) => left - right)),
    ),
  ),
  lqip: v.optional(v.boolean()),
  effects: v.optional(variantEffects),
  metadata: v.optional(v.picklist(variantMetadataPolicies)),
};

const variant = v.variant("format", [
  v.strictObject({
    format: v.literal("webp"),
    name,
    quality: v.optional(quality, 85),
    budget: v.optional(
      v.strictObject({
        maxBytes: positive,
        minQuality: v.optional(quality, 1),
      }),
    ),
    ...variantOptions,
  }),
  v.strictObject({
    format: v.literal("avif"),
    name,
    quality: v.optional(quality, 65),
    ...variantOptions,
  }),
  v.strictObject({
    format: v.literal("png"),
    name,
    compressionLevel: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(9)), 6),
    ...variantOptions,
  }),
  v.strictObject({
    format: v.literal("jpeg"),
    name,
    quality: v.optional(quality, 85),
    background: v.optional(color, "#ffffff"),
    ...variantOptions,
  }),
]);

const step = v.variant("type", [
  v.strictObject({ type: v.literal("normalize") }),
  v.strictObject({
    type: v.literal("lqip"),
    width: v.optional(lqipDimension, lqipDefaults.width),
    height: v.optional(lqipDimension, lqipDefaults.height),
    quality: v.optional(quality, lqipDefaults.quality),
  }),
  v.strictObject({
    type: v.literal("copyright"),
    text: v.pipe(
      v.string(),
      v.trim(),
      v.minLength(1),
      v.check(
        (text) =>
          Array.from(text).every((character) => {
            const code = character.codePointAt(0) ?? 0;

            return (
              code === 9 ||
              code === 10 ||
              code === 13 ||
              (code >= 32 && code <= 0xd7ff) ||
              (code >= 0xe000 && code <= 0xfffd) ||
              code >= 0x10000
            );
          }),
        "Expected text that can be stored in XMP.",
      ),
    ),
  }),
  v.strictObject({
    type: v.literal("watermark"),
    image: pathSchema,
    position: v.optional(
      v.picklist(["top-left", "top-right", "bottom-left", "bottom-right", "center"]),
      "bottom-right",
    ),
    widthRatio: v.optional(
      v.pipe(
        proportion,
        v.check((value) => value > 0, "Expected a positive width ratio."),
      ),
      0.2,
    ),
    opacity: v.optional(proportion, 0.8),
    margin: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0)), 12),
  }),
  v.strictObject({ type: v.literal("remove-background"), model: v.literal("ben2") }),
  v.strictObject({
    type: v.literal("auto-crop"),
    enabled: v.optional(v.boolean(), autoCropDefaults.enabled),
    detectionMode: v.optional(
      v.picklist(["alpha", "white", "auto"]),
      autoCropDefaults.detectionMode,
    ),
    alphaThreshold: v.optional(v.pipe(byte, v.minValue(1)), autoCropDefaults.alphaThreshold),
    colorTolerance: v.optional(byte, autoCropDefaults.colorTolerance),
    aspectRatio: v.optional(aspectRatio, autoCropDefaults.aspectRatio),
    padding: v.optional(cropPadding, autoCropDefaults.padding),
    alignment: v.optional(v.picklist(["center", "top", "bottom"]), autoCropDefaults.alignment),
    background: v.optional(backgroundColor, autoCropDefaults.background),
    analysisResolution: v.optional(
      v.pipe(positive, v.maxValue(maxAnalysisResolution)),
      autoCropDefaults.analysisResolution,
    ),
    removeArtifacts: v.optional(v.boolean(), autoCropDefaults.removeArtifacts),
    minComponentAreaRatio: v.optional(proportion, autoCropDefaults.minComponentAreaRatio),
  }),
  v.strictObject({
    type: v.literal("drop-shadow"),
    offsetX: v.optional(shadowOffset, dropShadowDefaults.offsetX),
    offsetY: v.optional(shadowOffset, dropShadowDefaults.offsetY),
    sigma: v.optional(
      v.union([
        v.literal(0),
        v.pipe(
          v.number(),
          v.finite(),
          v.minValue(blurSigmaRange.min),
          v.maxValue(blurSigmaRange.max),
        ),
      ]),
      dropShadowDefaults.sigma,
    ),
    opacity: v.optional(proportion, dropShadowDefaults.opacity),
    color: v.optional(color, dropShadowDefaults.color),
  }),
  v.strictObject({
    type: v.literal("compose-background"),
    background: v.variant("type", [
      v.strictObject({ type: v.literal("color"), color }),
      v.strictObject({
        type: v.literal("image"),
        image: pathSchema,
        fit: v.optional(v.picklist(["cover", "contain"]), "cover"),
      }),
    ]),
  }),
  v.strictObject({
    type: v.literal("color-correction"),
    brightness: colorMultiplier,
    contrast: colorMultiplier,
    saturation: colorMultiplier,
  }),
  v.strictObject({
    type: v.literal("face-crop"),
    aspectRatio: v.optional(aspectRatio, "4:5"),
    padding: v.optional(proportion, 0.5),
    threshold: v.optional(proportion, 0.7),
    fallback: v.optional(v.picklist(["center", "keep"]), "center"),
    background: v.optional(backgroundColor, "transparent"),
  }),
  v.strictObject({
    type: v.literal("reserve-text-area"),
    aspectRatio: v.optional(aspectRatio, "4:5"),
    side: v.optional(v.picklist(["left", "right", "top", "bottom"]), "left"),
    fraction: v.optional(
      v.pipe(
        proportion,
        v.check(
          (value) => value > 0 && value < 1,
          "The reserved fraction must be strictly between 0 and 1.",
        ),
      ),
      1 / 3,
    ),
    background: v.optional(backgroundColor, "transparent"),
  }),
  v.strictObject({
    type: v.literal("trim"),
    padding: v.optional(proportion, 0),
  }),
  v.strictObject({
    type: v.literal("resize"),
    width: dimension,
    height: dimension,
    fit: v.optional(v.picklist(["inside", "contain", "cover"]), "inside"),
    background: v.optional(backgroundColor, "transparent"),
  }),
  v.strictObject({
    type: v.literal("export"),
    variants: v.pipe(v.array(variant), v.minLength(1)),
    manifest: v.optional(v.boolean()),
    preview: v.optional(v.literal("thumbhash")),
    palette: v.optional(
      v.strictObject({
        colors: v.optional(v.pipe(positive, v.maxValue(maxPaletteColors)), defaultPaletteColors),
        format: v.optional(v.picklist(paletteFormats), "hex"),
      }),
    ),
  }),
]);

/** Step definitions shared by validation and HTTP discovery. */
export const recipeStepSchemas = step.options;

/** Validates serialized recipe steps using the same option schema as YAML. */
export const recipeSteps = v.pipe(v.array(step), v.minLength(1));

const settings = v.strictObject({
  s3: v.optional(
    v.strictObject({
      bucket: s3BucketSchema,
      region: s3RegionSchema,
      prefix: v.optional(
        v.pipe(v.string(), v.regex(/^(?:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*)?$/i)),
        "pixelflow",
      ),
      endpoint: v.optional(s3EndpointSchema),
      forcePathStyle: v.optional(v.boolean()),
      conditionalWrites: v.optional(v.boolean()),
    }),
  ),
  s3Input: v.optional(
    v.strictObject({
      bucket: s3BucketSchema,
      region: s3RegionSchema,
      endpoint: v.optional(s3EndpointSchema),
      forcePathStyle: v.optional(v.boolean()),
    }),
  ),
  http: v.optional(
    v.strictObject({
      host: v.optional(v.picklist(["127.0.0.1", "::1", "0.0.0.0", "::"]), "127.0.0.1"),
      port: v.optional(v.pipe(positive, v.maxValue(65_535)), 8080),
      maxUploadBytes: v.optional(v.pipe(positive, v.maxValue(100 * 1024 * 1024)), 20 * 1024 * 1024),
    }),
  ),
  concurrency: v.optional(positive, 1),
  pipelineEngine: v.optional(v.picklist(["linear", "graph"]), "linear"),
  stabilityMs: v.optional(v.pipe(positive, v.maxValue(2_147_483_647)), 2000),
  modelCache: v.optional(pathSchema, "models"),
  maskCache: v.optional(
    v.strictObject({
      maxBytes: v.optional(positive, 256 * 1024 * 1024),
      maxAgeSeconds: v.optional(v.pipe(positive, v.maxValue(31_536_000)), 7 * 24 * 60 * 60),
    }),
  ),
  stateDirectory: v.optional(pathSchema, join("data", "state")),
  logLevel: v.optional(
    v.picklist(["trace", "debug", "info", "warn", "error", "fatal", "silent"]),
    "info",
  ),
  maxRetries: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0)), defaultMaxRetries),
  scanIntervalSeconds: v.optional(
    v.pipe(positive, v.maxValue(2_147_483)),
    defaultScanIntervalSeconds,
  ),
});

const schema = v.strictObject({
  version: v.literal(1),
  settings: v.optional(settings, {}),
  resources: v.optional(v.record(nameSchema, pathSchema), {}),
  presets: v.optional(v.record(nameSchema, v.strictObject({ steps: recipeSteps })), {}),
  pipelines: v.pipe(
    v.record(
      nameSchema,
      v.strictObject({
        watch: pathSchema,
        output: pathSchema,
        archive: pathSchema,
        failed: pathSchema,
        processing: v.optional(pathSchema),
        s3Input: v.optional(v.strictObject({ prefix: s3InputPrefixSchema })),
        steps: recipeSteps,
      }),
    ),
    v.check((pipelines) => Object.keys(pipelines).length > 0, "Define at least one pipeline."),
  ),
});

/** Formats a schema issue path with dotted keys and bracketed array indexes. */
function issuePath(issue: v.BaseIssue<unknown>): string {
  const keys = issue.path ?? [];

  return (
    keys
      .map(({ key }, index) => {
        const parsedKey = v.safeParse(
          v.union([
            v.pipe(
              v.number(),
              v.safeInteger(),
              v.minValue(0),
              v.transform((value) => ({ kind: "index" as const, value })),
            ),
            v.pipe(
              v.string(),
              v.transform((value) => ({ kind: "property" as const, value })),
            ),
          ]),
          key,
        );

        if (!parsedKey.success) return "";

        return parsedKey.output.kind === "index"
          ? `[${parsedKey.output.value}]`
          : `${index === 0 ? "" : "."}${parsedKey.output.value}`;
      })
      .join("") || "configuration"
  );
}

/** Resolves existing ancestors too, so a symlink cannot hide overlapping directories. */
async function physicalPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    const parent = dirname(path);

    if (parent === path) return path;

    return join(await physicalPath(parent), relative(parent, path));
  }
}

function includesPath(parent: string, child: string): boolean {
  const fromParent = relative(parent, child);

  return (
    fromParent === "" ||
    (!isAbsolute(fromParent) && fromParent !== ".." && !fromParent.startsWith(`..${sep}`))
  );
}

/** Enforces step ordering and cross-option constraints for normalized recipes. */
export function validateRecipeSteps(steps: readonly PipelineStep[], prefix: string): void {
  const names = new Set<string>();

  for (const [index, current] of steps.entries()) {
    const field = `${prefix}.steps[${index}]`;
    const last = index === steps.length - 1;

    if (last !== (current.type === "export")) {
      throw new Error(`${field}.type: exactly one export step is required at the end.`);
    }

    if (current.type === "normalize" && index !== 0) {
      throw new Error(`${field}.type: normalize can only be the first step.`);
    }

    if (current.type === "lqip") {
      if (names.has(lqipOutputName)) {
        throw new Error(`${field}.type: at most one lqip step is allowed.`);
      }

      names.add(lqipOutputName);
    }

    if (
      current.type === "resize" &&
      current.fit !== "inside" &&
      current.width * current.height > maxImagePixels
    ) {
      throw new Error(`${field}.width: the resize canvas must not exceed 64 million pixels.`);
    }

    if (current.type === "export") {
      if (current.preview && !current.manifest) {
        throw new Error(`${field}.preview: preview requires manifest: true.`);
      }

      if (current.palette && !current.manifest) {
        throw new Error(`${field}.palette: palette requires manifest: true.`);
      }

      for (const [variantIndex, variant] of current.variants.entries()) {
        const variantField = `${field}.variants[${variantIndex}]`;

        if (variant.widths && variant.resize) {
          throw new Error(`${variantField}.widths: widths and resize are mutually exclusive.`);
        }

        if (variant.lqip && !variant.widths) {
          throw new Error(`${variantField}.lqip: lqip requires widths.`);
        }

        if (
          variant.format === "webp" &&
          variant.budget &&
          variant.budget.minQuality > variant.quality
        ) {
          throw new Error(`${variantField}.budget.minQuality: must not exceed quality.`);
        }

        const fileName = variantOutputName(variant).toLowerCase();

        if (names.has(fileName))
          throw new Error(
            `${field}.variants[${variantIndex}].name: duplicate output filename "${fileName}".`,
          );
        names.add(fileName);
      }
    }
  }
}

/** Resolves local recipe assets relative to the configuration file. */
function resolveRecipeImages(steps: readonly PipelineStep[], base: string): PipelineStep[] {
  return steps.map((step) => {
    if (step.type === "watermark") return { ...step, image: resolve(base, step.image) };

    if (step.type === "compose-background" && step.background.type === "image") {
      return {
        ...step,
        background: { ...step.background, image: resolve(base, step.background.image) },
      };
    }

    return step;
  });
}

/**
 * Parses watch pipelines and reusable presets, applies defaults and validates their configuration.
 *
 * @param file - Configuration file. Relative directory and model paths use its parent as their base.
 * @returns Resolved settings and typed pipelines ready for watcher setup.
 * @throws If the file cannot be read, YAML parsing fails or a configuration rule is violated.
 * Validation errors identify the field where possible.
 */
export async function loadWatchConfig(file: string) {
  const path = resolve(file);
  const base = dirname(path);

  try {
    const yaml: unknown = parse(await readFile(path, "utf8"), { uniqueKeys: true });
    const result = v.safeParse(schema, yaml);

    if (!result.success) {
      throw new Error(
        result.issues.map((issue) => `${issuePath(issue)}: ${issue.message}`).join("\n"),
      );
    }

    const pipelineIds = new Set(Object.keys(result.output.pipelines));

    for (const [id, pipeline] of Object.entries(result.output.pipelines)) {
      if (pipeline.s3Input && !result.output.settings.s3Input) {
        throw new Error(`pipelines.${id}.s3Input: requires settings.s3Input.`);
      }
    }

    const presets = Object.entries(result.output.presets).map(([id, { steps }]) => {
      const prefix = `presets.${id}`;

      if (pipelineIds.has(id)) throw new Error(`${prefix}: identifier already used by a pipeline.`);
      validateRecipeSteps(steps, prefix);

      return { id, steps: resolveRecipeImages(steps, base) };
    });

    const stateDirectory = resolve(base, result.output.settings.stateDirectory);

    const directoriesSeen = [
      {
        field: "settings.stateDirectory",
        path: await physicalPath(stateDirectory).catch((error: Error) => {
          throw new Error(`settings.stateDirectory: ${error.message}`, { cause: error });
        }),
      },
    ];

    const pipelines: LoadedWatchPipeline[] = [];

    for (const [id, pipeline] of Object.entries(result.output.pipelines)) {
      const prefix = `pipelines.${id}`;
      const steps = pipeline.steps;

      validateRecipeSteps(steps, prefix);

      const directoryFields = {
        watch: pipeline.watch,
        processing: pipeline.processing ?? join("data", "processing", id),
        output: pipeline.output,
        archive: pipeline.archive,
        failed: pipeline.failed,
      };

      for (const [key, location] of Object.entries(directoryFields)) {
        const field = `${prefix}.${key}`;

        const canonical = await physicalPath(resolve(base, location)).catch((error: Error) => {
          throw new Error(`${field}: ${error.message}`, {
            cause: error,
          });
        });

        const overlap = directoriesSeen.find(
          (entry) => includesPath(entry.path, canonical) || includesPath(canonical, entry.path),
        );

        if (overlap) throw new Error(`${field}: directory overlaps ${overlap.field}.`);
        directoriesSeen.push({ field, path: canonical });
      }

      const directories: WatchDirectories = {
        input: resolve(base, directoryFields.watch),
        processing: resolve(base, directoryFields.processing),
        output: resolve(base, directoryFields.output),
        archive: resolve(base, directoryFields.archive),
        failed: resolve(base, directoryFields.failed),
      };

      const configuredPipeline = {
        id,
        steps: resolveRecipeImages(steps, base),
        directories,
      };

      if (pipeline.s3Input === undefined) {
        pipelines.push(configuredPipeline);
      } else {
        pipelines.push({ ...configuredPipeline, s3Input: pipeline.s3Input });
      }
    }

    return {
      settings: {
        ...result.output.settings,
        stateDirectory,
        modelCache: resolve(base, result.output.settings.modelCache),
      },
      resources: Object.entries(result.output.resources).map(([id, path]) => ({
        id,
        path: resolve(base, path),
      })),
      presets,
      pipelines,
    };
  } catch (error) {
    throw new Error(
      `Invalid configuration "${path}": ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}
