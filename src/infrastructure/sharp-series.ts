import sharp from "sharp";
import type { FaceDetector } from "../application/face-detector.ts";
import type { SeriesEncoder } from "../application/normalize-series.ts";
import { autoCropDefaults } from "../domain/auto-crop.ts";
import type { AutoCropOptions } from "../domain/auto-crop.ts";
import { detectForegroundBounds } from "../domain/foreground-bounds.ts";
import type { ImageDimensions } from "../domain/image.ts";
import { placeSeriesSubject, seriesContentArea } from "../domain/series-frame.ts";
import type { SeriesPadding } from "../domain/series-frame.ts";
import { detectFace } from "./sharp-face-crop.ts";
import { openSharpImage, readRgba } from "./sharp-image.ts";

type SeriesFrameOptions = Readonly<{
  canvas: ImageDimensions;
  padding: SeriesPadding;
  background: string;
  quality: number;
  detectionMode: AutoCropOptions["detectionMode"];
}>;

/** Orients and fits a detected subject into a fixed canvas, then encodes it as WebP. */
export function createSeriesEncoder(
  options: SeriesFrameOptions,
  detect?: FaceDetector,
): SeriesEncoder {
  const { canvas, padding, background, quality, detectionMode } = options;
  const area = seriesContentArea(canvas, padding);

  return async (path) => {
    const input = await openSharpImage(path);
    const { data, raw } = await readRgba(input.autoOrient());
    const subject = detectForegroundBounds(data, raw, { ...autoCropDefaults, detectionMode });

    if (!subject) throw new Error("No foreground was detected.");

    const source = sharp(data, { raw });
    const face = detect ? await detectFace(source, detect, 0.7) : undefined;

    const fitted = await source
      .extract({
        left: subject.left,
        top: subject.top,
        width: subject.right - subject.left,
        height: subject.bottom - subject.top,
      })
      .resize(area.width, area.height, { fit: "inside" })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { width, height } = fitted.info;
    const placement = placeSeriesSubject(area, fitted.info, subject, raw, face);

    return sharp({ create: { ...canvas, channels: 4, background } })
      .composite([{ input: fitted.data, raw: { width, height, channels: 4 }, ...placement }])
      .webp({ quality })
      .toBuffer();
  };
}
