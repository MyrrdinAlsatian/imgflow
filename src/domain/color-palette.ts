/** Default and maximum numbers of dominant colors written to an export manifest. */
export const defaultPaletteColors = 5;

/** Upper bound on the number of colors requested by a recipe. */
export const maxPaletteColors = 16;

type ColorBucket = { weight: number; red: number; green: number; blue: number };

/** Extracts dominant sRGB colors from packed RGBA pixels, weighting each pixel by opacity. */
export function dominantColors(pixels: Uint8Array, limit: number): readonly string[] {
  const buckets = new Map<number, ColorBucket>();
  const rgba = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);

  for (let offset = 0; offset < pixels.length; offset += 4) {
    const alpha = rgba.getUint8(offset + 3);

    if (alpha === 0) continue;

    const red = rgba.getUint8(offset);
    const green = rgba.getUint8(offset + 1);
    const blue = rgba.getUint8(offset + 2);
    const key = ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3);
    const bucket = buckets.get(key) ?? { weight: 0, red: 0, green: 0, blue: 0 };
    bucket.weight += alpha;
    bucket.red += red * alpha;
    bucket.green += green * alpha;
    bucket.blue += blue * alpha;
    buckets.set(key, bucket);
  }

  return [...buckets]
    .sort(([leftKey, left], [rightKey, right]) => right.weight - left.weight || leftKey - rightKey)
    .slice(0, limit)
    .map(
      ([, { weight, red, green, blue }]) =>
        "#" +
        [red, green, blue]
          .map((channel) =>
            Math.round(channel / weight)
              .toString(16)
              .padStart(2, "0"),
          )
          .join("")
          .toUpperCase(),
    );
}
