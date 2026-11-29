import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { dominantColors } from "../domain/color-palette.ts";
import { maxImagePixels } from "../domain/image.ts";
import type {
  ExportImageAnalysis,
  ExportPreview,
  ExportPreviewAlgorithm,
} from "../domain/image-pipeline.ts";
import { readRgba } from "./sharp-image.ts";

const maxSampleEdge = 100;

/** Analyzes one bounded RGBA sample of the encoded file for any enabled manifest options. */
export async function analyzeExportImage(
  path: string,
  preview: ExportPreviewAlgorithm | undefined,
  colors: number | undefined,
): Promise<ExportImageAnalysis> {
  if (!preview && colors === undefined) return {};

  const sample = sharp(path, { failOn: "warning", limitInputPixels: maxImagePixels }).resize({
    width: maxSampleEdge,
    height: maxSampleEdge,
    fit: "inside",
    withoutEnlargement: true,
  });

  const { data, raw } = await readRgba(sample);
  const hash = preview === "thumbhash" ? rgbaToThumbHash(raw.width, raw.height, data) : undefined;
  const palette = colors === undefined ? undefined : dominantColors(data, colors);

  const placeholder: ExportPreview | undefined = hash
    ? { algorithm: "thumbhash", value: Buffer.from(hash).toString("base64") }
    : undefined;

  if (palette === undefined) return placeholder ? { preview: placeholder } : {};

  return placeholder ? { preview: placeholder, palette } : { palette };
}
