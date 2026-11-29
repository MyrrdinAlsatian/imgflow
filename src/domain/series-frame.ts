import type { PixelBounds } from "./auto-crop.ts";
import type { NormalizedFaceBounds } from "./face-crop.ts";
import type { ImageDimensions } from "./image.ts";

export type SeriesPadding = Readonly<{ top: number; right: number; bottom: number; left: number }>;

/** The area in which every subject must fit on the common canvas. */
export function seriesContentArea({ width, height }: ImageDimensions, padding: SeriesPadding) {
  return {
    left: padding.left,
    top: padding.top,
    width: width - padding.left - padding.right,
    height: height - padding.top - padding.bottom,
  };
}

/** Returns the dimensions of the detected subject, excluding the surrounding source image. */
export function subjectSize(subject: PixelBounds): ImageDimensions {
  return { width: subject.right - subject.left, height: subject.bottom - subject.top };
}

/** Computes a single scale at which all measured subjects fit within the shared margins. */
export function fitCatalogScale(area: ImageDimensions, largest: ImageDimensions): number {
  return Math.min(area.width / largest.width, area.height / largest.height);
}

/** Applies the catalog's common scale, rounding to a valid whole-pixel frame. */
export function scaleCatalogSubject(subject: PixelBounds, scale: number): ImageDimensions {
  const { width, height } = subjectSize(subject);

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Positions fitted pixels while preserving all four minimum margins and the full subject. */
export function placeSeriesSubject(
  area: ReturnType<typeof seriesContentArea>,
  fitted: ImageDimensions,
  subject: PixelBounds,
  source: ImageDimensions,
  face: NormalizedFaceBounds | undefined,
  vertical: "center" | "bottom" = "center",
) {
  const centerX = face
    ? ((face.left + face.right) / 2) * source.width
    : (subject.left + subject.right) / 2;

  const centerY = face
    ? ((face.top + face.bottom) / 2) * source.height
    : (subject.top + subject.bottom) / 2;

  const offset = (available: number, size: number, center: number, start: number, end: number) => {
    const anchor = Math.min(1, Math.max(0, (center - start) / (end - start)));

    return Math.max(0, Math.min(available - size, Math.round(available / 2 - anchor * size)));
  };

  return {
    left: area.left + offset(area.width, fitted.width, centerX, subject.left, subject.right),
    top:
      area.top +
      (vertical === "bottom"
        ? area.height - fitted.height
        : offset(area.height, fitted.height, centerY, subject.top, subject.bottom)),
  };
}
