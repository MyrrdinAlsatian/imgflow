import { maxImageDimension, maxImagePixels } from "./image.ts";
import type { ImageDimensions } from "./image.ts";

/** Pixel offsets, Gaussian sigma, opacity and sRGB color of a drop shadow. */
export type DropShadowOptions = Readonly<{
  offsetX: number;
  offsetY: number;
  sigma: number;
  opacity: number;
  color: string;
}>;

/** Default settings for a soft shadow below the subject. */
export const dropShadowDefaults = {
  offsetX: 0,
  offsetY: 8,
  sigma: 8,
  opacity: 0.35,
  color: "#000000",
} as const satisfies DropShadowOptions;

/**
 * Places the subject and shifted alpha mask on a canvas padded by three sigma around the mask.
 * Rejects canvases beyond the supported dimensions or pixel budget before allocating them.
 */
export function dropShadowLayout(
  { width, height }: ImageDimensions,
  { offsetX, offsetY, sigma }: DropShadowOptions,
) {
  const halo = Math.ceil(3 * sigma);
  const left = Math.max(0, halo - offsetX);
  const top = Math.max(0, halo - offsetY);
  const canvasWidth = width + left + Math.max(0, halo + offsetX);
  const canvasHeight = height + top + Math.max(0, halo + offsetY);

  if (
    canvasWidth > maxImageDimension ||
    canvasHeight > maxImageDimension ||
    canvasWidth * canvasHeight > maxImagePixels
  ) {
    throw new Error(`Drop shadow canvas ${canvasWidth}×${canvasHeight} exceeds the image limits.`);
  }

  return { width: canvasWidth, height: canvasHeight, left, top };
}
