import type { PixelBounds } from "../domain/auto-crop.ts";
import type { ImageDimensions } from "../domain/image.ts";
import { fitCatalogScale, scaleCatalogSubject, subjectSize } from "../domain/series-frame.ts";
import type { SeriesEncoder, SeriesInput } from "./normalize-series.ts";

/** A foreground measurement and an opaque source revision supplied by the adapter. */
export type CatalogMeasurement = Readonly<{ subject: PixelBounds; revision: string }>;

type CatalogFrame =
  | Readonly<{ status: "measured"; measurement: CatalogMeasurement }>
  | Readonly<{ status: "failed"; error: unknown }>;

/** Measures the series sequentially and prepares an encoder using one scale for every valid item. */
export async function prepareCatalog(
  inputs: readonly SeriesInput[],
  area: ImageDimensions,
  measure: (path: string) => Promise<CatalogMeasurement>,
  render: (
    path: string,
    measurement: CatalogMeasurement,
    size: ImageDimensions,
  ) => Promise<Uint8Array>,
  signal: AbortSignal,
): Promise<Readonly<{ scale: number | null; encode: SeriesEncoder }>> {
  let largestWidth = 0;
  let largestHeight = 0;
  const frames = new Map<string, CatalogFrame>();

  for (const { path } of inputs) {
    signal.throwIfAborted();

    if (frames.has(path)) continue;

    try {
      const measurement = await measure(path);
      const { width, height } = subjectSize(measurement.subject);
      largestWidth = Math.max(largestWidth, width);
      largestHeight = Math.max(largestHeight, height);
      frames.set(path, { status: "measured", measurement });
    } catch (error) {
      signal.throwIfAborted();
      frames.set(path, { status: "failed", error });
    }
  }

  const scale = largestWidth
    ? fitCatalogScale(area, { width: largestWidth, height: largestHeight })
    : null;

  return {
    scale,
    async encode(path) {
      const frame = frames.get(path);

      if (frame?.status === "failed") throw frame.error;

      if (!frame || scale === null)
        throw new Error("No catalog measurement is available for this source.");

      return render(path, frame.measurement, scaleCatalogSubject(frame.measurement.subject, scale));
    },
  };
}
