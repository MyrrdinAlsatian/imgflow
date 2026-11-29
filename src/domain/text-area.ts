import { fitsImageCanvas } from "./auto-crop.ts";
import { maxImageDimension } from "./image.ts";
import type { ImageDimensions } from "./image.ts";

/** Canvas ratio, reserved fraction and background for a subject-and-text composition. */
export type TextAreaOptions = Readonly<{
  aspectRatio: ImageDimensions;
  side: "left" | "right" | "top" | "bottom";
  fraction: number;
  background: string;
}>;

/** Returns padding for the smallest exact-ratio frame that keeps the subject outside the strip. */
export function planTextArea(subject: ImageDimensions, options: TextAreaOptions) {
  const { aspectRatio, fraction, side } = options;
  const horizontal = side === "left" || side === "right";

  const reserved = (units: number) =>
    Math.ceil(units * (horizontal ? aspectRatio.width : aspectRatio.height) * fraction);

  const fitsSubject = (units: number) => {
    const space = reserved(units);

    return (
      units * aspectRatio.width - (horizontal ? space : 0) >= subject.width &&
      units * aspectRatio.height - (horizontal ? 0 : space) >= subject.height
    );
  };

  let first = 1;
  let last = Math.floor(maxImageDimension / Math.max(aspectRatio.width, aspectRatio.height));

  if (!fitsSubject(last)) throw new Error("The reserved text area exceeds the image limits.");

  while (first < last) {
    const middle = Math.floor((first + last) / 2);

    if (fitsSubject(middle)) last = middle;
    else first = middle + 1;
  }

  const width = first * aspectRatio.width;
  const height = first * aspectRatio.height;
  const space = reserved(first);

  if (!fitsImageCanvas({ width, height })) {
    throw new Error("The reserved text area exceeds the image limits.");
  }

  const left =
    (side === "left" ? space : 0) +
    Math.floor((width - subject.width - (horizontal ? space : 0)) / 2);

  const top =
    (side === "top" ? space : 0) +
    Math.floor((height - subject.height - (horizontal ? 0 : space)) / 2);

  return { left, top, right: width - subject.width - left, bottom: height - subject.height - top };
}
