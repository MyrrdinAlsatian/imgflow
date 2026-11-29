import sharp from "sharp";
import type { Sharp } from "sharp";
import type { ColorCorrection } from "../domain/color-correction.ts";
import { readRgba } from "./sharp-image.ts";

const midpoint = 127.5;

/** Adjusts packed sRGB pixels and leaves the original alpha of each pixel in place. */
export async function correctColor(
  image: Sharp,
  { brightness, contrast, saturation }: ColorCorrection,
): Promise<Sharp> {
  if (brightness === 1 && contrast === 1 && saturation === 1) return image;

  const { data, raw } = await readRgba(image);
  const gain = contrast * brightness;
  const bias = midpoint * (1 - contrast) * brightness;

  // Apply contrast around mid-gray, then brightness, and clamp once after all adjustments.
  const adjust = (channel: number, gray: number) => {
    const saturated = gray + (channel - gray) * saturation;

    return Math.round(Math.max(0, Math.min(255, saturated * gain + bias)));
  };

  for (let offset = 0; offset < data.length; offset += 4) {
    if (data.readUInt8(offset + 3) === 0) continue;

    const red = data.readUInt8(offset);
    const green = data.readUInt8(offset + 1);
    const blue = data.readUInt8(offset + 2);
    const gray = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    data.writeUInt8(adjust(red, gray), offset);
    data.writeUInt8(adjust(green, gray), offset + 1);
    data.writeUInt8(adjust(blue, gray), offset + 2);
  }

  return sharp(data, { raw });
}
