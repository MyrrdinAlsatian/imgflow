import type { Sharp } from "sharp";
import type { FaceDetector } from "../application/face-detector.ts";
import { faceDetectionSize, planFaceCrop } from "../domain/face-crop.ts";
import type { FaceCropOptions } from "../domain/face-crop.ts";
import { materialize } from "./sharp-image.ts";

/** Detects a face in a small RGB view while keeping coordinates relative to the source. */
export async function detectFace(image: Sharp, detect: FaceDetector, threshold: number) {
  const { width, height } = faceDetectionSize;

  const pixels = await image
    .clone()
    .resize(width, height, { fit: "fill" })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer();

  return detect({ width, height, pixels }, threshold);
}

/** Runs detection on a small RGB view and crops the original-resolution frame. */
export async function faceCrop(
  image: Sharp,
  options: FaceCropOptions,
  detect: FaceDetector,
): Promise<Sharp> {
  const face = await detectFace(image, detect, options.threshold);
  const crop = planFaceCrop(await image.metadata(), face, options);

  if (!crop) return image;

  return materialize(
    image.extract(crop.extract).extend({ ...crop.extend, background: options.background }),
  );
}
