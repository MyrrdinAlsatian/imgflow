import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import * as v from "valibot";
import { parse } from "yaml";
import {
  flushSeriesDirectory,
  renderSeries,
  seriesFrameFields,
  validSeriesMargins,
} from "./series-render.ts";
import type { SeriesMode } from "./series-render.ts";

const path = v.pipe(
  v.string(),
  v.check((value) => value.trim().length > 0, "Expected a path."),
);

const seriesSchema = v.strictObject({
  version: v.literal(1),
  images: v.pipe(v.array(path), v.minLength(1)),
  output: path,
  ...seriesFrameFields,
  alignment: v.optional(v.picklist(["center", "face"]), "center"),
  modelCache: v.optional(path, "models"),
});

const catalogSchema = v.strictObject({
  ...seriesSchema.entries,
  alignment: v.optional(v.picklist(["bottom", "center", "face"]), "bottom"),
});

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

  if (!validSeriesMargins(result.output)) {
    throw new Error("Invalid series padding: leave at least one pixel of content on each axis.");
  }

  return result.output;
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
    await mkdir(output, { recursive: true });
    const staging = await mkdtemp(join(output, ".series-"));

    try {
      const counts = await renderSeries(sources, config, mode, staging, signal, model?.detect);
      signal.throwIfAborted();

      const directory = join(output, randomUUID());
      await rename(staging, directory);
      await flushSeriesDirectory(output);

      return { directory, ...counts };
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } finally {
    await model?.close();
  }
}
