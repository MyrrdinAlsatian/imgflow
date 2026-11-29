import { stat } from "node:fs/promises";
import sharp from "sharp";
import type { CatalogMeasurement } from "../application/align-catalog.ts";
import type { FaceDetector } from "../application/face-detector.ts";
import type { SeriesEncoder } from "../application/normalize-series.ts";
import { autoCropDefaults } from "../domain/auto-crop.ts";
import type { AutoCropOptions, PixelBounds } from "../domain/auto-crop.ts";
import { detectForegroundBounds } from "../domain/foreground-bounds.ts";
import type { ImageDimensions } from "../domain/image.ts";
import { placeSeriesSubject, seriesContentArea, subjectSize } from "../domain/series-frame.ts";
import type { SeriesPadding } from "../domain/series-frame.ts";
import { detectFace } from "./sharp-face-crop.ts";
import { openSharpImage, readRgba } from "./sharp-image.ts";
import { fileSignature } from "./watch-files.ts";

type SeriesFrameOptions = Readonly<{
  canvas: ImageDimensions;
  padding: SeriesPadding;
  background: string;
  quality: number;
  detectionMode: AutoCropOptions["detectionMode"];
  alignment?: "center" | "bottom" | "face";
}>;

async function readSeriesFrame(path: string) {
  const input = await openSharpImage(path);

  return readRgba(input.autoOrient());
}

type SeriesFrame = Awaited<ReturnType<typeof readSeriesFrame>>;

function measureSubject(
  { data, raw }: SeriesFrame,
  detectionMode: SeriesFrameOptions["detectionMode"],
) {
  const subject = detectForegroundBounds(data, raw, { ...autoCropDefaults, detectionMode });

  if (!subject) throw new Error("No foreground was detected.");

  return subject;
}

function createSeriesRenderer(
  { canvas, padding, background, quality, alignment }: SeriesFrameOptions,
  detect?: FaceDetector,
) {
  const area = seriesContentArea(canvas, padding);

  return async ({ data, raw }: SeriesFrame, subject: PixelBounds, target?: ImageDimensions) => {
    const source = sharp(data, { raw });
    const face = detect ? await detectFace(source, detect, 0.7) : undefined;

    const fitted = await source
      .extract({
        left: subject.left,
        top: subject.top,
        ...subjectSize(subject),
      })
      .resize(target?.width ?? area.width, target?.height ?? area.height, {
        fit: target ? "fill" : "inside",
      })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { width, height } = fitted.info;
    const vertical = alignment === "bottom" ? "bottom" : "center";
    const placement = placeSeriesSubject(area, fitted.info, subject, raw, face, vertical);

    return sharp({ create: { ...canvas, channels: 4, background } })
      .composite([{ input: fitted.data, raw: { width, height, channels: 4 }, ...placement }])
      .webp({ quality })
      .toBuffer();
  };
}

/** Orients and fits a detected subject into a fixed canvas, then encodes it as WebP. */
export function createSeriesEncoder(
  options: SeriesFrameOptions,
  detect?: FaceDetector,
): SeriesEncoder {
  const render = createSeriesRenderer(options, detect);

  return async (path) => {
    const frame = await readSeriesFrame(path);

    return render(frame, measureSubject(frame, options.detectionMode));
  };
}

/** Measures and renders one catalog source at a time, rejecting revisions changed between passes. */
export function createCatalogSource(options: SeriesFrameOptions, detect?: FaceDetector) {
  const render = createSeriesRenderer(options, detect);
  const revision = async (path: string) => fileSignature(await stat(path, { bigint: true }));

  return {
    async measure(path: string): Promise<CatalogMeasurement> {
      const before = await revision(path);
      const subject = measureSubject(await readSeriesFrame(path), options.detectionMode);

      if ((await revision(path)) !== before)
        throw new Error("The source changed while being measured.");

      return { subject, revision: before };
    },
    async render(path: string, measurement: CatalogMeasurement, target: ImageDimensions) {
      if ((await revision(path)) !== measurement.revision) {
        throw new Error("The source changed after the catalog measurement.");
      }

      const result = await render(await readSeriesFrame(path), measurement.subject, target);

      if ((await revision(path)) !== measurement.revision)
        throw new Error("The source changed while rendering.");

      return result;
    },
  };
}
