import { planAutoCrop } from "./auto-crop.ts";
import type { PixelBounds } from "./auto-crop.ts";
import { maxImageDimension } from "./image.ts";
import type { ImageDimensions } from "./image.ts";

/** Framing settings used after detecting a face. */
export type FaceCropOptions = Readonly<{
  aspectRatio: ImageDimensions;
  padding: number;
  threshold: number;
  fallback: "center" | "keep";
  background: string;
}>;

/** UltraFace RFB-320 takes a fixed RGB frame at this resolution. */
export const faceDetectionSize = { width: 320, height: 240 } as const;

/** Edges of a detected face expressed as fractions of the image width and height. */
export type NormalizedFaceBounds = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

/** Reframes the detected face, or selects the largest centered exact-ratio crop. */
export function planFaceCrop(
  image: ImageDimensions,
  face: NormalizedFaceBounds | undefined,
  options: FaceCropOptions,
): ReturnType<typeof planAutoCrop> | undefined {
  if (face) {
    const subject: PixelBounds = {
      left: Math.floor(face.left * image.width),
      top: Math.floor(face.top * image.height),
      right: Math.ceil(face.right * image.width),
      bottom: Math.ceil(face.bottom * image.height),
    };

    return planAutoCrop(image, subject, { ...options, alignment: "center" });
  }

  if (options.fallback === "keep") return undefined;

  const { width: ratioWidth, height: ratioHeight } = options.aspectRatio;

  const units = Math.floor(
    Math.min(
      Math.min(image.width, maxImageDimension) / ratioWidth,
      Math.min(image.height, maxImageDimension) / ratioHeight,
    ),
  );

  if (units === 0) {
    return planAutoCrop(
      image,
      { left: 0, top: 0, right: image.width, bottom: image.height },
      { aspectRatio: options.aspectRatio, padding: 0, alignment: "center" },
    );
  }

  const width = units * ratioWidth;
  const height = units * ratioHeight;

  return {
    extract: {
      left: Math.floor((image.width - width) / 2),
      top: Math.floor((image.height - height) / 2),
      width,
      height,
    },
    extend: { left: 0, top: 0, right: 0, bottom: 0 },
  };
}
