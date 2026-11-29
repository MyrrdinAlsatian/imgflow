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
