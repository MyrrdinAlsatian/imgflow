import sharp from "sharp";
import type { Sharp } from "sharp";
import { dropShadowLayout } from "../domain/drop-shadow.ts";
import type { DropShadowOptions } from "../domain/drop-shadow.ts";
import { materialize, readRgba } from "./sharp-image.ts";

/** Composites the original frame over a colored shadow generated from its alpha channel. */
export async function applyDropShadow(image: Sharp, options: DropShadowOptions): Promise<Sharp> {
  if (options.opacity === 0) return image;

  const { width, height, left, top } = dropShadowLayout(await image.metadata(), options);
  const frame = await readRgba(image);
  const mask = Buffer.alloc(width * height);
  const shadowLeft = left + options.offsetX;
  const shadowTop = top + options.offsetY;

  for (let row = 0; row < frame.raw.height; row++) {
    const target = (shadowTop + row) * width + shadowLeft;
    const source = row * frame.raw.width * 4 + 3;

    for (let column = 0; column < frame.raw.width; column++) {
      mask.writeUInt8(frame.data.readUInt8(source + 4 * column), target + column);
    }
  }

  const alpha =
    options.sigma === 0
      ? mask
      : await sharp(mask, { raw: { width, height, channels: 1 } })
          .blur(options.sigma)
          .toColourspace("b-w")
          .raw()
          .toBuffer();

  const background = Buffer.alloc(width * height * 4);
  const color = Number.parseInt(options.color.slice(1), 16) * 256;

  for (let index = 0; index < alpha.length; index++) {
    const opacity = Math.round(alpha.readUInt8(index) * options.opacity);

    if (opacity > 0) background.writeUInt32BE(color + opacity, index * 4);
  }

  return materialize(
    sharp(background, { raw: { width, height, channels: 4 } }).composite([
      { input: frame.data, raw: frame.raw, left, top },
    ]),
  );
}
