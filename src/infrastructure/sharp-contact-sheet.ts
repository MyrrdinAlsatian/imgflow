import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { SeriesItem } from "../application/normalize-series.ts";
import type { SeriesProgressObserver } from "../application/series-progress.ts";
import {
  contactSheetDimensions,
  contactSheetFileName,
  contactSheetPlacement,
} from "../domain/contact-sheet.ts";
import type { ContactSheetOptions } from "../domain/contact-sheet.ts";

/** Composes one page at a time from the already-rendered images, keeping failed slots blank. */
export async function writeContactSheets(
  directory: string,
  items: readonly SeriesItem[],
  options: ContactSheetOptions,
  quality: number,
  signal: AbortSignal,
  observe?: SeriesProgressObserver,
) {
  const { columns, rows, cellWidth, cellHeight, background } = options;
  const pageSize = columns * rows;
  const { width, height } = contactSheetDimensions(options);
  const pages: { file: string; width: number; height: number }[] = [];
  const entries = [];

  await observe?.({ type: "start", step: "contact-sheet" });

  for (let offset = 0; offset < items.length; offset += pageSize) {
    signal.throwIfAborted();
    const page = pages.length + 1;
    const file = contactSheetFileName(page);
    const overlays = [];
    await observe?.({ type: "page", step: "contact-sheet", page, status: "running" });

    for (const [index, item] of items.slice(offset, offset + pageSize).entries()) {
      signal.throwIfAborted();

      if (item.status === "failed") {
        entries.push(item);
        continue;
      }

      const { row, column, left, top } = contactSheetPlacement(index, options);

      const data = await sharp(await readFile(join(directory, item.file)))
        .resize(cellWidth, cellHeight, { fit: "contain", background })
        .ensureAlpha()
        .raw()
        .toBuffer();

      overlays.push({
        input: data,
        raw: { width: cellWidth, height: cellHeight, channels: 4 as const },
        left,
        top,
      });
      entries.push({ ...item, contactSheet: { file, row, column } });
    }

    signal.throwIfAborted();
    const canvas = sharp({ create: { width, height, channels: 4, background } });
    const image = overlays.length ? canvas.composite(overlays) : canvas;
    const encoded = await image.webp({ quality }).toBuffer();
    await writeFile(join(directory, file), encoded, { flag: "wx", flush: true });
    pages.push({ file, width, height });
    await observe?.({ type: "page", step: "contact-sheet", page, status: "completed" });
  }

  await observe?.({ type: "finish", step: "contact-sheet" });

  return { pages, items: entries };
}
