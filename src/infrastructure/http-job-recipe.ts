import * as v from "valibot";
import { maxImageQuality } from "../domain/image.ts";
import type { ImageVariant, PipelineStep } from "../domain/image-pipeline.ts";
import { describeRecipeOption } from "./recipe-option-description.ts";
import { recipeSteps, recipeStepSchemas, validateRecipeSteps } from "./watch-config.ts";

export const maxJobOptionsBytes = 16 * 1024;
export const maxInlinePixels = 16_777_216;
export const maxInlineDimension = 4096;
const maxSteps = 12;
const maxOutputs = 16;
const maxJsonDepth = 12;

const inlineStepTypes: ReadonlySet<PipelineStep["type"]> = new Set([
  "normalize",
  "trim",
  "copyright",
  "color-correction",
  "resize",
  "lqip",
  "watermark",
  "compose-background",
  "export",
]);

const forbiddenInlineVariantOptions = ["effects", "budget"] as const;

/** A request failure that can be reported without exposing internal paths or errors. */
export class JobOptionsError extends Error {
  readonly statusCode: 400 | 413 | 415 | 422;
  readonly code: string;

  constructor(statusCode: 400 | 413 | 415 | 422, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const portableName = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i));
const quality = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxImageQuality));

const overrides = v.strictObject({
  variants: v.pipe(
    v.array(
      v.variant("format", [
        v.strictObject({ name: portableName, format: v.literal("webp"), quality }),
        v.strictObject({ name: portableName, format: v.literal("avif"), quality }),
        v.strictObject({ name: portableName, format: v.literal("jpeg"), quality }),
        v.strictObject({
          name: portableName,
          format: v.literal("png"),
          compressionLevel: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(9)),
        }),
      ]),
    ),
    v.minLength(1),
    v.maxLength(maxOutputs),
  ),
});

const selection = v.union([
  v.strictObject({ preset: portableName, overrides: v.optional(overrides) }),
  v.strictObject({ inline: v.strictObject({ version: v.literal(1), steps: recipeSteps }) }),
]);

/** Public step and option descriptions derived from the actual recipe validators. */
export const httpRecipeCapabilities = {
  recipeVersion: 1,
  modes: ["preset", "preset-with-overrides", "inline"],
  limits: {
    maxOptionsBytes: maxJobOptionsBytes,
    maxJsonDepth,
    maxSteps,
    maxOutputs,
    maxInlinePixels,
    maxInlineDimension,
  },
  steps: recipeStepSchemas.map(({ entries }) => ({
    type: entries.type.literal,
    inline: inlineStepTypes.has(entries.type.literal),
    options: Object.fromEntries(
      Object.entries(entries)
        .filter(([name]) => name !== "type")
        .map(([name, field]) => [name, describeRecipeOption(field)]),
    ),
  })),
  overrides: describeRecipeOption(overrides),
  inlineRestrictions: {
    forbiddenVariantOptions: forbiddenInlineVariantOptions,
    resourceReferenceFields: ["watermark.image", "compose-background.background.image"],
    firstOnlyStep: "normalize",
    finalRequiredStep: "export",
  },
};

/** Normalized request options with mutually exclusive preset and inline modes. */
export type JobRecipeSelection = v.InferOutput<typeof selection>;

function invalid(message: string): never {
  throw new JobOptionsError(422, "invalid_recipe", message);
}

function checkDepth(text: string): void {
  let depth = 0;
  let quoted = false;
  let escaped = false;

  for (const character of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{" || character === "[") {
      depth++;

      if (depth > maxJsonDepth) invalid("Recipe JSON exceeds the maximum nesting depth.");
    } else if (character === "}" || character === "]") depth--;
  }
}

/** Parses bounded JSON, avoiding YAML aliases and tags in network-supplied recipes. */
export function parseJobRecipe(text: string): JobRecipeSelection {
  if (Buffer.byteLength(text) > maxJobOptionsBytes) {
    throw new JobOptionsError(413, "options_too_large", "Recipe JSON exceeds 16 KiB.");
  }

  checkDepth(text);

  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    throw new JobOptionsError(400, "invalid_json", "The options part must contain valid JSON.");
  }

  const result = v.safeParse(selection, value, { abortEarly: true });

  if (!result.success)
    invalid("Expected a preset with optional variant overrides, or an inline v1 recipe.");

  return result.output;
}

function checkRecipe(steps: readonly PipelineStep[]): void {
  try {
    validateRecipeSteps(steps, "recipe");
  } catch (error) {
    invalid(error instanceof Error ? error.message : "Invalid pipeline recipe.");
  }

  if (steps.length > maxSteps) invalid(`Recipes may contain at most ${maxSteps} steps.`);
  let outputs = 0;

  for (const step of steps) {
    if (step.type === "lqip") outputs += 1;

    if (step.type !== "export") continue;
    outputs += Number(step.manifest ?? false);

    for (const variant of step.variants) {
      outputs += 1 + (variant.widths?.length ?? 0) * (variant.lqip ? 2 : 1);
    }
  }

  if (outputs > maxOutputs) invalid(`Recipes may publish at most ${maxOutputs} files.`);
}

type Overrides = v.InferOutput<typeof overrides>;

/** Applies only encoder settings to named preset variants, preserving the stored resources. */
export function overrideRecipe(
  steps: readonly PipelineStep[],
  changes: Overrides,
): readonly PipelineStep[] {
  const pending = new Map<string, Overrides["variants"][number]>();

  for (const change of changes.variants) {
    const key = `${change.format}:${change.name}`;

    if (pending.has(key)) invalid("Each variant can be overridden once.");
    pending.set(key, change);
  }

  const updated = steps.map((step) => {
    if (step.type !== "export") return step;

    const variants = step.variants.map((variant): ImageVariant => {
      const key = `${variant.format}:${variant.name}`;
      const change = pending.get(key);

      if (!change) return variant;
      pending.delete(key);

      if (variant.format === "png" && change.format === "png") {
        return { ...variant, compressionLevel: change.compressionLevel };
      }

      if (variant.format !== "png" && change.format !== "png") {
        return { ...variant, quality: change.quality };
      }

      return variant;
    });

    return { ...step, variants };
  });

  if (pending.size) invalid("An override references an unknown preset variant.");
  checkRecipe(updated);

  return updated;
}

/** Enforces the inline processor allowlist and replaces public resource IDs with stored references. */
export function inlineRecipe(
  steps: readonly PipelineStep[],
  resources: ReadonlyMap<string, string>,
): readonly PipelineStep[] {
  checkRecipe(steps);

  const asset = (name: string) => {
    const key = resources.get(name);

    if (!key) invalid("Recipe image must reference a configured resource identifier.");

    return key;
  };

  const dimensions = (width: number, height: number) => {
    if (width > maxInlineDimension || height > maxInlineDimension) {
      invalid(`Inline resize dimensions may not exceed ${maxInlineDimension} pixels.`);
    }
  };

  return steps.map((step) => {
    if (!inlineStepTypes.has(step.type))
      invalid("This processor is unavailable in inline recipes.");

    switch (step.type) {
      case "resize":
        dimensions(step.width, step.height);

        return step;
      case "watermark":
        return { ...step, image: asset(step.image) };
      case "compose-background":
        if (step.background.type === "color") return step;

        return { ...step, background: { ...step.background, image: asset(step.background.image) } };
      case "export":
        for (const variant of step.variants) {
          if (variant.resize) dimensions(variant.resize.width, variant.resize.height);

          for (const width of variant.widths ?? []) dimensions(width, 1);

          if (variant.effects || (variant.format === "webp" && variant.budget)) {
            invalid("Inline export variants cannot use effects or a WebP size budget.");
          }
        }

        return step;
      default:
        return step;
    }
  });
}
