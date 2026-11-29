import { expect, test } from "vitest";
import { dominantColors } from "../src/domain/color-palette.ts";

test("ignores invisible RGB and ranks grouped colors by total opacity", () => {
  const pixels = Uint8Array.from([
    248, 0, 0, 255, 254, 0, 0, 255, 0, 240, 0, 255, 0, 0, 255, 32, 0, 0, 255, 32, 0, 0, 255, 32,
    255, 255, 0, 0,
  ]);

  expect(dominantColors(pixels, 2)).toEqual(["#FB0000", "#00F000"]);
});

test("returns no colors for a fully transparent image and orders tied buckets consistently", () => {
  const invisible = Uint8Array.from([255, 255, 0, 0]);
  const tied = Uint8Array.from([255, 0, 0, 255, 0, 0, 255, 255]);

  expect(dominantColors(invisible, 5)).toEqual([]);
  expect(dominantColors(tied, 5)).toEqual(["#0000FF", "#FF0000"]);
});

test("formats the same ranked sRGB colors as hex, RGB or HSL", () => {
  const pixels = Uint8Array.from([
    255, 0, 128, 255, 0, 255, 0, 200, 0, 0, 255, 150, 128, 128, 128, 100,
  ]);

  expect(dominantColors(pixels, 4)).toEqual(["#FF0080", "#00FF00", "#0000FF", "#808080"]);
  expect(dominantColors(pixels, 4, "rgb")).toEqual([
    "rgb(255 0 128)",
    "rgb(0 255 0)",
    "rgb(0 0 255)",
    "rgb(128 128 128)",
  ]);
  expect(dominantColors(pixels, 4, "hsl")).toEqual([
    "hsl(329.88 100% 50%)",
    "hsl(120 100% 50%)",
    "hsl(240 100% 50%)",
    "hsl(0 0% 50.2%)",
  ]);
});

test("converts sRGB primaries and neutral colors to CSS OKLCH", () => {
  const pixels = Uint8Array.from([
    255, 0, 0, 255, 0, 255, 0, 220, 0, 0, 255, 200, 128, 128, 128, 180, 255, 255, 255, 160, 0, 0, 0,
    140,
  ]);

  expect(dominantColors(pixels, 6, "oklch")).toEqual([
    "oklch(0.62796 0.25768 29.23)",
    "oklch(0.86644 0.29483 142.5)",
    "oklch(0.45201 0.31321 264.05)",
    "oklch(0.59987 0 none)",
    "oklch(1 0 none)",
    "oklch(0 0 none)",
  ]);
});
