import { open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { prepareCatalog } from "../application/align-catalog.ts";
import type { FaceDetector } from "../application/face-detector.ts";
import { normalizeSeries } from "../application/normalize-series.ts";
import type { SeriesInput } from "../application/normalize-series.ts";
import type { SeriesProgressObserver } from "../application/series-progress.ts";
import { fitsImageCanvas } from "../domain/auto-crop.ts";
import { contactSheetDimensions, contactSheetLimits } from "../domain/contact-sheet.ts";
import { maxImageDimension, maxImageQuality } from "../domain/image.ts";
import { seriesContentArea } from "../domain/series-frame.ts";
import { createCatalogSource, createSeriesEncoder } from "./sharp-series.ts";
import { writeContactSheets } from "./sharp-contact-sheet.ts";

export type SeriesMode = "normalize" | "align";

const dimension = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxImageDimension));

const margin = v.optional(
  v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(maxImageDimension)),
  0,
);

const sheetDimension = v.pipe(dimension, v.maxValue(contactSheetLimits.maxPageDimension));
const backgroundColor = v.union([
  v.literal("transparent"),
  v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i)),
]);
const contactSheet = v.pipe(
  v.strictObject({
    columns: v.optional(v.pipe(dimension, v.maxValue(contactSheetLimits.maxColumns)), 3),
    rows: v.optional(v.pipe(dimension, v.maxValue(contactSheetLimits.maxRows)), 4),
    cellWidth: v.optional(sheetDimension, 160),
    cellHeight: v.optional(sheetDimension, 160),
    gap: v.optional(
      v.pipe(
        v.number(),
        v.integer(),
        v.minValue(0),
        v.maxValue(contactSheetLimits.maxPageDimension),
      ),
      8,
    ),
    background: v.optional(backgroundColor, "#ffffff"),
  }),
  v.check((options) => {
    const { width, height } = contactSheetDimensions(options);
    return (
      width <= contactSheetLimits.maxPageDimension && height <= contactSheetLimits.maxPageDimension
    );
  }, "The contact sheet page exceeds 4096 pixels on an axis."),
);

/** Frame fields shared by the local CLI and the HTTP batch API. */
export const seriesFrameFields = {
  canvas: v.pipe(
    v.strictObject({ width: dimension, height: dimension }),
    v.check(fitsImageCanvas, "The canvas exceeds the pixel limit."),
  ),
  padding: v.optional(
    v.strictObject({ top: margin, right: margin, bottom: margin, left: margin }),
    {},
  ),
  background: v.optional(backgroundColor, "transparent"),
  contactSheet: v.optional(contactSheet),
  detectionMode: v.optional(v.picklist(["auto", "alpha", "white"]), "auto"),
  quality: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxImageQuality)),
    85,
  ),
};

const frame = v.strictObject({
  ...seriesFrameFields,
  alignment: v.picklist(["center", "bottom", "face"]),
});

export type SeriesFrame = v.InferOutput<typeof frame>;

/** Checks that the normalized margins leave a non-empty content area. */
export function validSeriesMargins({
  canvas,
  padding,
}: Pick<SeriesFrame, "canvas" | "padding">): boolean {
  const area = seriesContentArea(canvas, padding);

  return area.width > 0 && area.height > 0;
}

/** Flushes directory entries on platforms where the filesystem exposes that operation. */
export async function flushSeriesDirectory(directory: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(directory, "r");

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Writes a complete series into a private staging directory for atomic publication by the caller. */
export async function renderSeries(
  sources: readonly SeriesInput[],
  config: SeriesFrame,
  mode: SeriesMode,
  staging: string,
  signal: AbortSignal,
  detect?: FaceDetector,
  reportError?: (error: Error) => string,
  observe?: SeriesProgressObserver,
) {
  let catalog: Awaited<ReturnType<typeof prepareCatalog>> | undefined;

  if (mode === "align") {
    const source = createCatalogSource(config, detect);
    await observe?.({ type: "start", step: "measure" });
    catalog = await prepareCatalog(
      sources,
      seriesContentArea(config.canvas, config.padding),
      source.measure,
      source.render,
      signal,
      observe && ((item) => observe({ type: "item", step: "measure", item })),
    );
    await observe?.({ type: "finish", step: "measure" });
  }

  signal.throwIfAborted();
  await observe?.({ type: "start", step: "render" });
  const items = await normalizeSeries(
    sources,
    catalog?.encode ?? createSeriesEncoder(config, detect),
    (name, data) => writeFile(join(staging, name), data, { flag: "wx", flush: true }),
    signal,
    reportError,
    observe && ((item) => observe({ type: "item", step: "render", item })),
  );
  await observe?.({ type: "finish", step: "render" });

  const sheets = config.contactSheet
    ? await writeContactSheets(staging, items, config.contactSheet, config.quality, signal, observe)
    : undefined;

  const manifest = {
    version: 1,
    canvas: config.canvas,
    padding: config.padding,
    background: config.background,
    catalog: catalog ? { scale: catalog.scale, alignment: config.alignment } : undefined,
    contactSheets: sheets?.pages,
    items: sheets?.items ?? items,
  };

  await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
    flag: "wx",
    flush: true,
  });
  await flushSeriesDirectory(staging);

  const completed = items.filter((item) => item.status === "completed").length;

  return { completed, failed: items.length - completed };
}
