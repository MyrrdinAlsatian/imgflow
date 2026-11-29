import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { maxImagePixels } from "../domain/image.ts";
import type { ExportPreview } from "../domain/image-pipeline.ts";
import { readRgba } from "./sharp-image.ts";

const maxSampleEdge = 100;

/** Samples the encoded file so the placeholder reflects its final geometry, color and alpha. */
export async function createThumbHash(path: string): Promise<ExportPreview> {
  const sample = sharp(path, { failOn: "warning", limitInputPixels: maxImagePixels }).resize({
    width: maxSampleEdge,
    height: maxSampleEdge,
    fit: "inside",
    withoutEnlargement: true,
  });

  const { data, raw } = await readRgba(sample);
  const hash = rgbaToThumbHash(raw.width, raw.height, data);

  return { algorithm: "thumbhash", value: Buffer.from(hash).toString("base64") };
}
