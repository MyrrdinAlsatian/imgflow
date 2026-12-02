import { join } from "node:path";
import { stat, writeFile } from "node:fs/promises";
import sharp from "sharp";
import type { Sharp } from "sharp";
import type { BackgroundRemover } from "../application/background-remover.ts";
import type { FaceDetector } from "../application/face-detector.ts";
import { executePipelineGraph } from "../application/execute-pipeline-graph.ts";
import type { PaletteOptions } from "../domain/color-palette.ts";
import {
  exportManifestName,
  lqipDefaults,
  lqipOutputName,
  responsiveLqipName,
  variantFileName,
  variantOutputName,
} from "../domain/image-pipeline.ts";
import type {
  ExportManifest,
  ExportManifestFile,
  ExportPreviewAlgorithm,
} from "../domain/image-pipeline.ts";
import type { ImageVariant, LqipOptions, PipelineStep } from "../domain/image-pipeline.ts";
import { compilePipelineGraph } from "../domain/pipeline-graph.ts";
import type { ExportStep } from "../domain/pipeline-graph.ts";
import type { JobRenderer, RenderedVariant } from "../application/process-watch-job.ts";
import { autoCrop } from "./sharp-auto-crop.ts";
import { correctColor } from "./sharp-color-correction.ts";
import { composeBackground } from "./sharp-compose-background.ts";
import { applyDropShadow } from "./sharp-drop-shadow.ts";
import { faceCrop } from "./sharp-face-crop.ts";
import { reserveTextArea } from "./sharp-text-area.ts";
import { analyzeExportImage } from "./sharp-export-analysis.ts";
import { applyForeground, materialize, openSharpImage, readRgba } from "./sharp-image.ts";

type Transform = Exclude<PipelineStep, { type: "export" | "copyright" | "lqip" }>;

type StepByType = { [Step in Transform as Step["type"]]: Step };

/** Maps each transformation kind to a handler with the corresponding validated options. */
type StepRegistry = {
  [Name in keyof StepByType]: (image: Sharp, step: StepByType[Name]) => Promise<Sharp>;
};

async function pixelate(image: Sharp, blockSize: number): Promise<Sharp> {
  const { data, raw } = await readRgba(image);
  const width = Math.max(1, Math.ceil(raw.width / blockSize));
  const height = Math.max(1, Math.ceil(raw.height / blockSize));
  const reduced = await materialize(sharp(data, { raw }).resize(width, height, { fit: "fill" }));

  return materialize(reduced.resize(raw.width, raw.height, { fit: "fill", kernel: "nearest" }));
}

async function transformVariant(
  image: Sharp,
  variant: ImageVariant,
  width?: number,
): Promise<Sharp> {
  let transformed = image.clone();

  if (width !== undefined) {
    transformed = await materialize(transformed.resize({ width, withoutEnlargement: true }));
  } else if (variant.resize) {
    transformed = await materialize(
      transformed.resize(variant.resize.width, variant.resize.height, {
        fit: "inside",
        withoutEnlargement: true,
      }),
    );
  }

  if (variant.effects?.blurSigma !== undefined) {
    transformed = await materialize(transformed.blur(variant.effects.blurSigma));
  }

  if (variant.effects?.pixelBlockSize !== undefined) {
    transformed = await pixelate(transformed, variant.effects.pixelBlockSize);
  }

  return transformed;
}

/**
 * Crops around pixels whose alpha is at least 16 out of 255, with a proportional margin
 * clipped to the original bounds. Keeps the frame dimensions if no pixel meets the threshold.
 *
 * @param image - Frame at this step of the pipeline.
 * @param padding - Fraction of the foreground width and height added on each side.
 */
async function trimForeground(image: Sharp, padding: number): Promise<Sharp> {
  const { data, raw } = await readRgba(image);
  const { width, height } = raw;
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data.readUInt8((y * width + x) * 4 + 3) < 16) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }

  const decoded = sharp(data, { raw });

  if (right < 0) return decoded;

  const padX = Math.ceil((right - left + 1) * padding);
  const padY = Math.ceil((bottom - top + 1) * padding);
  left = Math.max(0, left - padX);
  top = Math.max(0, top - padY);
  right = Math.min(width - 1, right + padX);
  bottom = Math.min(height - 1, bottom + padY);

  if (left === 0 && top === 0 && right === width - 1 && bottom === height - 1) return decoded;

  return materialize(
    decoded.extract({ left, top, width: right - left + 1, height: bottom - top + 1 }),
  );
}

function encode(image: Sharp, variant: ImageVariant): Sharp {
  switch (variant.format) {
    case "webp":
      return image.webp({ quality: variant.quality });
    case "avif":
      return image.avif({ quality: variant.quality });
    case "png":
      return image.png({ compressionLevel: variant.compressionLevel });
    case "jpeg":
      return image.flatten({ background: variant.background }).jpeg({ quality: variant.quality });
  }
}

/** Probes WebP quality without re-encoding a lossy intermediate or changing resolution. */
async function encodeUnderBudget(
  image: Sharp,
  variant: Extract<ImageVariant, { format: "webp" }>,
  destination: string,
) {
  const budget = variant.budget;

  if (!budget) return encode(image, variant).toFile(destination);

  const probe = (quality: number) =>
    image.clone().webp({ quality }).toBuffer({ resolveWithObject: true });

  const preferred = await probe(variant.quality);

  if (preferred.data.length <= budget.maxBytes) {
    await writeFile(destination, preferred.data);

    return preferred.info;
  }

  let best = budget.minQuality === variant.quality ? preferred : await probe(budget.minQuality);

  if (best.data.length > budget.maxBytes) {
    throw new Error(
      `WebP byte budget of ${budget.maxBytes} exceeded at minimum quality ${budget.minQuality} (${best.data.length} bytes).`,
    );
  }

  let lower = budget.minQuality + 1;
  let upper = variant.quality - 1;

  while (lower <= upper) {
    const quality = Math.floor((lower + upper) / 2);
    const candidate = await probe(quality);

    if (candidate.data.length <= budget.maxBytes) {
      best = candidate;
      lower = quality + 1;
    } else {
      upper = quality - 1;
    }
  }

  await writeFile(destination, best.data);

  return best.info;
}

/** Stages one image and reports the dimensions returned by the encoder. */
async function renderVariant(
  image: Sharp,
  variant: ImageVariant,
  staging: string,
  xmp: string,
  width?: number,
) {
  const name = variantFileName(variant, width);

  try {
    let transformed = await transformVariant(image, variant, width);

    if (variant.format === "avif") {
      const { orientation } = await transformed.metadata();

      // The HEIF encoder can copy source EXIF orientation into a container transform.
      // Rebuild the frame without source metadata and leave rotation to the normalize step.
      if (orientation !== undefined && orientation !== 1) {
        transformed = await materialize(transformed);
      }
    }

    // Sharp strips source metadata on output. Only a generated XMP packet may be injected.
    if (variant.metadata !== "strip") transformed.withXmp(xmp);

    const path = join(staging, name);

    const info =
      variant.format === "webp"
        ? await encodeUnderBudget(transformed, variant, path)
        : await encode(transformed, variant).toFile(path);

    return { name, dimensions: { width: info.width, height: info.height } };
  } catch (error) {
    throw new Error(
      `Could not render "${name}": ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

/** Stages each actual responsive width, its optional WebP placeholder, and the srcset. */
async function renderResponsive(
  image: Sharp,
  variant: ImageVariant,
  requested: readonly number[],
  staging: string,
  xmp: string,
): Promise<readonly RenderedVariant[]> {
  const { width } = await image.metadata();
  const widths = new Set(requested.map((value) => Math.min(value, width)));
  const rendered: RenderedVariant[] = [];
  const entries: string[] = [];

  for (const target of widths) {
    const file = await renderVariant(image, variant, staging, xmp, target);
    entries.push(`${file.name} ${file.dimensions.width}w`);

    if (!variant.lqip) {
      rendered.push(file);

      continue;
    }

    const lqip = responsiveLqipName(file.name);

    const placeholder = await stageLqip(
      sharp(join(staging, file.name)),
      staging,
      lqip,
      lqipDefaults,
      variant.metadata === "strip" ? undefined : xmp,
    );

    rendered.push({ ...file, lqip }, placeholder);
  }

  const name = variantOutputName(variant);

  await writeFile(join(staging, name), entries.join(", ") + "\n");
  rendered.push({ name });

  return rendered;
}

/** Stages a versioned inventory of the encoded images and their srcset files. */
async function writeExportManifest(
  staging: string,
  rendered: readonly RenderedVariant[],
  preview: ExportPreviewAlgorithm | undefined,
  palette: PaletteOptions | undefined,
): Promise<RenderedVariant> {
  const files: ExportManifestFile[] = [];

  for (const { name, dimensions, lqip } of rendered) {
    const path = join(staging, name);
    const { size: bytes } = await stat(path);

    if (!dimensions) {
      files.push({ kind: "srcset", name, bytes });
      continue;
    }

    const image = { kind: "image" as const, name, bytes, ...dimensions, ...(lqip && { lqip }) };

    try {
      files.push({ ...image, ...(await analyzeExportImage(path, preview, palette)) });
    } catch (error) {
      throw new Error(`Could not analyze export "${name}".`, { cause: error });
    }
  }

  const manifest: ExportManifest = { version: 1, files };

  await writeFile(join(staging, exportManifestName), JSON.stringify(manifest, null, 2) + "\n");

  return { name: exportManifestName };
}

/** Encodes a single localized XMP property independently of the source image's metadata. */
function exportXmp(property: "rights" | "description", text: string): string {
  const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

  return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:${property}><rdf:Alt><rdf:li xml:lang="x-default">${escaped}</rdf:li></rdf:Alt></dc:${property}></rdf:Description></rdf:RDF></x:xmpmeta>`;
}

const defaultProcessingXmp = exportXmp("description", "Processed with PixelFlow");

/** Blends a proportionally sized logo into the current frame using its existing alpha. */
async function watermark(image: Sharp, step: StepByType["watermark"]): Promise<Sharp> {
  if (step.opacity === 0) return image;

  const frame = await readRgba(image);
  const { width, height } = frame.raw;
  const margin = Math.min(step.margin, Math.floor((Math.min(width, height) - 1) / 2));
  const logo = await openSharpImage(step.image);

  const overlay = await readRgba(
    logo
      .autoOrient()
      .resize(
        Math.min(width - 2 * margin, Math.max(1, Math.round(width * step.widthRatio))),
        height - 2 * margin,
        { fit: "inside" },
      ),
  );

  for (let offset = 3; offset < overlay.data.length; offset += 4) {
    overlay.data.writeUInt8(Math.round(overlay.data.readUInt8(offset) * step.opacity), offset);
  }

  const remainingWidth = width - overlay.raw.width;
  const remainingHeight = height - overlay.raw.height;
  const centered = step.position === "center";

  const left = centered
    ? Math.floor(remainingWidth / 2)
    : step.position.endsWith("left")
      ? margin
      : remainingWidth - margin;

  const top = centered
    ? Math.floor(remainingHeight / 2)
    : step.position.startsWith("top")
      ? margin
      : remainingHeight - margin;

  return materialize(
    sharp(frame.data, { raw: frame.raw }).composite([
      { input: overlay.data, raw: overlay.raw, left, top },
    ]),
  );
}

function applyStep<Name extends keyof StepByType>(
  registry: StepRegistry,
  image: Sharp,
  step: StepByType[Name] & { type: Name },
): Promise<Sharp> {
  return registry[step.type](image, step);
}

function createStepRegistry(remover?: BackgroundRemover, detect?: FaceDetector): StepRegistry {
  return {
    watermark,
    "drop-shadow": applyDropShadow,
    "compose-background": (image, { background }) => composeBackground(image, background),
    "color-correction": correctColor,
    "reserve-text-area": reserveTextArea,
    "face-crop": (image, step) => {
      if (!detect) throw new Error("The UltraFace session is not available.");

      return faceCrop(image, step, detect);
    },
    normalize: (image) => materialize(image.autoOrient()),
    "remove-background": (image) => {
      if (!remover) throw new Error("The BEN2 session is not available.");

      return applyForeground(image, remover);
    },
    "auto-crop": autoCrop,
    trim: (image, { padding }) => trimForeground(image, padding),
    resize: (image, { width, height, fit, background }) =>
      materialize(
        image.resize(width, height, {
          fit,
          background,
          withoutEnlargement: fit === "inside",
        }),
      ),
  };
}

async function stageVariant(image: Sharp, variant: ImageVariant, staging: string, xmp: string) {
  if (variant.widths) return renderResponsive(image, variant, variant.widths, staging, xmp);

  return [await renderVariant(image, variant, staging, xmp)];
}

/** Encodes a proportionally reduced WebP from a clone of the supplied image. */
async function stageLqip(
  image: Sharp,
  staging: string,
  name: string,
  { width, height, quality }: LqipOptions,
  xmp?: string,
): Promise<RenderedVariant> {
  const placeholder = image
    .clone()
    .resize(width, height, { fit: "inside", withoutEnlargement: true })
    .webp({ quality });

  if (xmp !== undefined) placeholder.withXmp(xmp);

  const info = await placeholder.toFile(join(staging, name));

  return { name, dimensions: { width: info.width, height: info.height } };
}

async function finishExport(
  staging: string,
  rendered: readonly RenderedVariant[],
  step: ExportStep,
) {
  if (!step.manifest) return rendered;

  const manifest = await writeExportManifest(staging, rendered, step.preview, step.palette);

  return [...rendered, manifest];
}

/**
 * Builds the linear reference renderer, with the shared transforms and independent export variants.
 * Source, transformation and encoder failures reject the render. Step errors include the step position.
 */
export function createPipelineRenderer(
  steps: readonly PipelineStep[],
  remover?: BackgroundRemover,
  detect?: FaceDetector,
): JobRenderer {
  const registry = createStepRegistry(remover, detect);

  return async (inputPath, staging) => {
    let image = await openSharpImage(inputPath);
    let xmp = defaultProcessingXmp;
    const rendered: RenderedVariant[] = [];

    for (const [index, step] of steps.entries()) {
      try {
        if (step.type === "copyright") {
          xmp = exportXmp("rights", step.text);
          continue;
        }

        if (step.type === "lqip") {
          rendered.push(await stageLqip(image, staging, lqipOutputName, step, xmp));
          continue;
        }

        if (step.type !== "export") {
          image = await applyStep(registry, image, step);
          continue;
        }

        for (const variant of step.variants) {
          rendered.push(...(await stageVariant(image, variant, staging, xmp)));
        }

        return await finishExport(staging, rendered, step);
      } catch (error) {
        throw new Error(
          `Step ${index + 1} (${step.type}) failed: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
    }

    throw new Error("Pipeline did not export any variants.");
  };
}

/**
 * Compiles once and executes the v1 graph for each job. Branches share the trunk frame and
 * each encoder creates its own Sharp clone before applying variant settings.
 */
export function createGraphPipelineRenderer(
  steps: readonly PipelineStep[],
  remover?: BackgroundRemover,
  detect?: FaceDetector,
): JobRenderer {
  const nodes = compilePipelineGraph(steps);
  const registry = createStepRegistry(remover, detect);

  return async (inputPath, staging, observeNode) => {
    const placeholders: RenderedVariant[] = [];

    return executePipelineGraph(
      nodes,
      { image: await openSharpImage(inputPath), xmp: defaultProcessingXmp },
      {
        async transform({ image, xmp }, step) {
          if (step.type === "copyright") return { image, xmp: exportXmp("rights", step.text) };

          if (step.type === "lqip") {
            placeholders.push(await stageLqip(image, staging, lqipOutputName, step, xmp));

            return { image, xmp };
          }

          return { image: await applyStep(registry, image, step), xmp };
        },
        encode: ({ image, xmp }, variant) => stageVariant(image, variant, staging, xmp),
        finish: (rendered, step) => finishExport(staging, [...placeholders, ...rendered], step),
      },
      observeNode,
    );
  };
}
