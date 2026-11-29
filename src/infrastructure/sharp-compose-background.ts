import sharp from "sharp";
import type { Sharp } from "sharp";
import type { CompositionBackground } from "../domain/image-pipeline.ts";
import { materialize, openSharpImage, readRgba } from "./sharp-image.ts";

/** Composites the frame over the selected background at the frame's current dimensions. */
export async function composeBackground(
  image: Sharp,
  background: CompositionBackground,
): Promise<Sharp> {
  if (background.type === "color") {
    return materialize(image.flatten({ background: background.color }));
  }

  const frame = await readRgba(image);
  const { width, height } = frame.raw;
  const source = await openSharpImage(background.image);

  const backdrop = await readRgba(
    source.autoOrient().resize(width, height, {
      fit: background.fit,
      position: "centre",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    }),
  );

  return materialize(
    sharp(backdrop.data, { raw: backdrop.raw }).composite([
      { input: frame.data, raw: frame.raw, left: 0, top: 0 },
    ]),
  );
}
