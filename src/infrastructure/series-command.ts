import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import * as v from "valibot";
import { parse } from "yaml";
import { prepareCatalog } from "../application/align-catalog.ts";
import { normalizeSeries } from "../application/normalize-series.ts";
import { fitsImageCanvas } from "../domain/auto-crop.ts";
import { maxImageDimension, maxImageQuality } from "../domain/image.ts";
import { seriesContentArea } from "../domain/series-frame.ts";
import { createCatalogSource, createSeriesEncoder } from "./sharp-series.ts";

const path = v.pipe(
  v.string(),
  v.check((value) => value.trim().length > 0, "Expected a path."),
);

const dimension = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxImageDimension));

const margin = v.optional(
  v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(maxImageDimension)),
  0,
);

const seriesSchema = v.strictObject({
  version: v.literal(1),
  images: v.pipe(v.array(path), v.minLength(1)),
  output: path,
  canvas: v.pipe(
    v.strictObject({ width: dimension, height: dimension }),
    v.check(fitsImageCanvas, "The canvas exceeds the pixel limit."),
  ),
  padding: v.optional(
    v.strictObject({ top: margin, right: margin, bottom: margin, left: margin }),
    {},
  ),
  background: v.optional(
    v.union([v.literal("transparent"), v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i))]),
    "transparent",
  ),
  detectionMode: v.optional(v.picklist(["auto", "alpha", "white"]), "auto"),
  alignment: v.optional(v.picklist(["center", "face"]), "center"),
  modelCache: v.optional(path, "models"),
  quality: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxImageQuality)),
    85,
  ),
});

const catalogSchema = v.strictObject({
  ...seriesSchema.entries,
  alignment: v.optional(v.picklist(["bottom", "center", "face"]), "bottom"),
});

type SeriesMode = "normalize" | "align";

async function loadSeries(file: string, mode: SeriesMode) {
  const input: unknown = parse(await readFile(file, "utf8"), { uniqueKeys: true });
  const result = v.safeParse(mode === "align" ? catalogSchema : seriesSchema, input);

  if (!result.success) {
    const issues = result.issues.map((issue) => {
      const field = v.getDotPath(issue) ?? "configuration";

      return `${field}: ${issue.message}`;
    });

    throw new Error(`Invalid series configuration "${file}": ${issues.join("\n")}`);
  }

  const { canvas, padding } = result.output;
  const area = seriesContentArea(canvas, padding);

  if (area.width < 1 || area.height < 1) {
    throw new Error("Invalid series padding: leave at least one pixel of content on each axis.");
  }

  return result.output;
}

async function flushDirectory(directory: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(directory, "r");

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Normalizes or aligns a series and publishes its manifest and images together. */
export async function runSeriesCommand(
  file: string,
  signal: AbortSignal,
  mode: SeriesMode = "normalize",
) {
  const base = dirname(resolve(file));
  const config = await loadSeries(file, mode);
  const output = resolve(base, config.output);
  const sources = config.images.map((source) => ({ source, path: resolve(base, source) }));
  signal.throwIfAborted();

  const model =
    config.alignment === "face"
      ? await (await import("./ultraface.ts")).openUltraFace(resolve(base, config.modelCache))
      : undefined;

  try {
    signal.throwIfAborted();
    const catalogSource = mode === "align" ? createCatalogSource(config, model?.detect) : undefined;

    const catalog = catalogSource
      ? await prepareCatalog(
          sources,
          seriesContentArea(config.canvas, config.padding),
          catalogSource.measure,
          catalogSource.render,
          signal,
        )
      : undefined;

    const encode = catalog?.encode ?? createSeriesEncoder(config, model?.detect);
    signal.throwIfAborted();
    await mkdir(output, { recursive: true });
    const staging = await mkdtemp(join(output, ".series-"));

    try {
      const items = await normalizeSeries(
        sources,
        encode,
        (name, data) => writeFile(join(staging, name), data, { flag: "wx", flush: true }),
        signal,
      );

      const manifest = {
        version: 1,
        canvas: config.canvas,
        padding: config.padding,
        background: config.background,
        catalog: catalog ? { scale: catalog.scale, alignment: config.alignment } : undefined,
        items,
      };

      await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
        flag: "wx",
        flush: true,
      });
      await flushDirectory(staging);
      signal.throwIfAborted();

      const directory = join(output, randomUUID());
      await rename(staging, directory);
      await flushDirectory(output);

      return {
        directory,
        completed: items.filter((item) => item.status === "completed").length,
        failed: items.filter((item) => item.status === "failed").length,
      };
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } finally {
    await model?.close();
  }
}
