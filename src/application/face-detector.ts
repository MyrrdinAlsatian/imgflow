import type { NormalizedFaceBounds } from "../domain/face-crop.ts";
import type { RgbImage } from "./background-remover.ts";

/** Returns the strongest face above the threshold, in normalized top-left image coordinates. */
export type FaceDetector = (
  image: RgbImage,
  threshold: number,
) => Promise<NormalizedFaceBounds | undefined>;
