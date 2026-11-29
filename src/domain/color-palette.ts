/** Default and maximum numbers of dominant colors written to an export manifest. */
export const defaultPaletteColors = 5;

/** Upper bound on the number of colors requested by a recipe. */
export const maxPaletteColors = 16;

/** CSS color syntaxes supported in the export manifest. */
export const paletteFormats = ["hex", "rgb", "hsl", "oklch"] as const;

export type PaletteFormat = (typeof paletteFormats)[number];

export type PaletteOptions = Readonly<{ colors: number; format?: PaletteFormat | undefined }>;

type Rgb = readonly [red: number, green: number, blue: number];

type ColorBucket = { weight: number; red: number; green: number; blue: number };

function formatHsl([red, green, blue]: Rgb): string {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const chroma = max - min;
  const lightness = (max + min) / 510;
  const cssNumber = (value: number) => Math.round(value * 100) / 100;

  if (chroma === 0) return `hsl(0 0% ${cssNumber(lightness * 100)}%)`;

  const sector =
    max === red
      ? (green - blue) / chroma
      : max === green
        ? 2 + (blue - red) / chroma
        : 4 + (red - green) / chroma;

  const hue = cssNumber((sector * 60 + 360) % 360);
  const saturation = chroma / (255 - Math.abs(max + min - 255));

  return `hsl(${hue} ${cssNumber(saturation * 100)}% ${cssNumber(lightness * 100)}%)`;
}

function linearSrgb(channel: number): number {
  const value = channel / 255;

  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** Converts linear sRGB through Björn Ottosson's Oklab matrices, then serializes CSS OKLCH. */
function formatOklch([red, green, blue]: Rgb): string {
  const r = linearSrgb(red);
  const g = linearSrgb(green);
  const b = linearSrgb(blue);
  const lmsL = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const lmsM = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const lmsS = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * lmsL + 0.793617785 * lmsM - 0.0040720468 * lmsS;
  const labA = 1.9779984951 * lmsL - 2.428592205 * lmsM + 0.4505937099 * lmsS;
  const labB = 0.0259040371 * lmsL + 0.7827717662 * lmsM - 0.808675766 * lmsS;
  const chroma = Math.hypot(labA, labB);
  const cssLightness = Number(lightness.toFixed(5));

  if (chroma <= 0.000004) return `oklch(${cssLightness} 0 none)`;

  const angle = Math.atan2(labB, labA) * (180 / Math.PI);
  const hue = Number(((angle + 360) % 360).toFixed(2)) % 360;

  return `oklch(${cssLightness} ${Number(chroma.toFixed(5))} ${hue})`;
}

/** Formats one opaque sRGB color as a CSS value in the selected notation. */
function formatColor(rgb: Rgb, format: PaletteFormat): string {
  switch (format) {
    case "rgb":
      return `rgb(${rgb.join(" ")})`;
    case "hsl":
      return formatHsl(rgb);
    case "oklch":
      return formatOklch(rgb);
    case "hex":
      return (
        "#" +
        rgb
          .map((channel) => channel.toString(16).padStart(2, "0"))
          .join("")
          .toUpperCase()
      );
  }
}

/** Extracts dominant sRGB colors from packed RGBA pixels, weighting each pixel by opacity. */
export function dominantColors(
  pixels: Uint8Array,
  limit: number,
  format: PaletteFormat = "hex",
): readonly string[] {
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
    .map(([, { weight, red, green, blue }]) =>
      formatColor(
        [Math.round(red / weight), Math.round(green / weight), Math.round(blue / weight)],
        format,
      ),
    );
}
