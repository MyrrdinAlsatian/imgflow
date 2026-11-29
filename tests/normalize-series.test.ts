import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { visibleAlphaBounds } from "../src/domain/foreground-bounds.ts";
import { createCatalogSource, createSeriesEncoder } from "../src/infrastructure/sharp-series.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-series-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function subject(name: string, left: number, top: number, width: number, height: number) {
  const file = join(root, name);
  await sharp({ create: { width: 100, height: 100, channels: 4, background: "transparent" } })
    .composite([
      { input: { create: { width, height, channels: 4, background: "#cc0000" } }, left, top },
    ])
    .png()
    .toFile(file);

  return file;
}

async function bounds(image: string | Buffer) {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (data.readUInt8(alpha) < 128) data.writeUInt8(0, alpha);
  }

  const box = visibleAlphaBounds(data, info);

  if (!box) throw new Error("The fixture should expose a visible subject.");

  return { box, width: info.width, height: info.height };
}

test("normalizes ordered CLI inputs on a common canvas, keeps originals and records individual failures", async () => {
  const tall = await subject("tall.png", 30, 10, 20, 40);
  const wide = await subject("wide.png", 5, 40, 40, 20);
  const original = await readFile(tall);
  const file = join(root, "series.yaml");
  await writeFile(
    file,
    `
version: 1
images: [wide.png, missing.png, tall.png]
output: batches
canvas: { width: 100, height: 90 }
padding: { left: 10, right: 20, top: 8, bottom: 12 }
`,
  );

  const result = spawnSync(process.execPath, ["src/main.ts", "batch", "normalize", file], {
    encoding: "utf8",
  });

  expect(result.stderr).toBe("");
  expect(result.status).toBe(1);
  const [id] = await readdir(join(root, "batches"));

  if (!id) throw new Error("The collection should have been published.");

  const directory = join(root, "batches", id);
  expect(result.stdout).toContain('"failed":1');
  expect(await readdir(directory)).toEqual(["0001.webp", "0003.webp", "manifest.json"]);
  const manifest: unknown = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  expect(manifest).toMatchObject({
    version: 1,
    canvas: { width: 100, height: 90 },
    padding: { left: 10, right: 20, top: 8, bottom: 12 },
    items: [
      { source: "wide.png", status: "completed", file: "0001.webp" },
      { source: "missing.png", status: "failed", error: expect.stringContaining("missing.png") },
      { source: "tall.png", status: "completed", file: "0003.webp" },
    ],
  });

  for (const [name, ratio] of [
    ["0001.webp", 2],
    ["0003.webp", 0.5],
  ] as const) {
    const { box, width, height } = await bounds(join(directory, name));
    expect([width, height]).toEqual([100, 90]);
    expect(box.left).toBeGreaterThanOrEqual(10);
    expect(box.right).toBeLessThanOrEqual(80);
    expect(box.top).toBeGreaterThanOrEqual(8);
    expect(box.bottom).toBeLessThanOrEqual(78);
    expect((box.right - box.left) / (box.bottom - box.top)).toBeCloseTo(ratio, 1);
  }

  expect(await readFile(tall)).toEqual(original);
  expect((await stat(wide)).isFile()).toBe(true);
});

test("aligns the catalog on a baseline and applies one scale across its valid sources", async () => {
  await subject("small.png", 40, 22, 20, 16);
  await subject("large.png", 10, 48, 40, 36);
  const file = join(root, "catalog.yaml");
  await writeFile(
    file,
    `
version: 1
images: [small.png, missing.png, large.png]
output: batches
canvas: { width: 100, height: 90 }
padding: { left: 10, right: 20, top: 8, bottom: 12 }
detectionMode: alpha
`,
  );

  const result = spawnSync(process.execPath, ["src/main.ts", "batch", "align", file], {
    encoding: "utf8",
  });

  expect(result.stderr).toBe("");
  expect(result.status).toBe(1);
  const [id] = await readdir(join(root, "batches"));

  if (!id) throw new Error("The catalog should have been published.");

  const directory = join(root, "batches", id);
  const manifest: unknown = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  expect(manifest).toMatchObject({
    catalog: { scale: 70 / 42, alignment: "bottom" },
    items: [
      { source: "small.png", status: "completed", file: "0001.webp" },
      { source: "missing.png", status: "failed", error: expect.stringContaining("missing.png") },
      { source: "large.png", status: "completed", file: "0003.webp" },
    ],
  });
  expect(await readdir(directory)).toEqual(["0001.webp", "0003.webp", "manifest.json"]);

  const small = await bounds(join(directory, "0001.webp"));
  const large = await bounds(join(directory, "0003.webp"));

  expect([small.width, small.height, large.width, large.height]).toEqual([100, 90, 100, 90]);
  expect(Math.abs(small.box.bottom - large.box.bottom)).toBeLessThanOrEqual(1);
  expect(large.box.bottom).toBeGreaterThan(74);
  expect(large.box.bottom).toBeLessThanOrEqual(78);
  expect(small.box.left).toBeGreaterThan(large.box.left);
  expect(large.box.left).toBeGreaterThanOrEqual(10);
  expect(large.box.right).toBeLessThanOrEqual(80);
  expect((small.box.right - small.box.left) / (large.box.right - large.box.left)).toBeCloseTo(
    0.5,
    1,
  );
});

test("publishes paginated contact sheets without moving images past failed slots", async () => {
  await subject("wide.png", 5, 40, 40, 20);
  await subject("tall.png", 30, 10, 20, 40);
  const file = join(root, "sheets.yaml");
  await writeFile(
    file,
    `
version: 1
images: [wide.png, missing.png, tall.png, wide.png]
output: batches
canvas: { width: 100, height: 90 }
contactSheet: { columns: 2, rows: 1, cellWidth: 40, cellHeight: 30, gap: 4, background: transparent }
`,
  );
  const result = spawnSync(process.execPath, ["src/main.ts", "batch", "normalize", file], {
    encoding: "utf8",
  });
  expect(result.stderr).toBe("");
  expect(result.status).toBe(1);
  const [id] = await readdir(join(root, "batches"));
  if (!id) throw new Error("The batch should have been published.");

  const directory = join(root, "batches", id);
  expect(await readdir(directory)).toEqual([
    "0001.webp",
    "0003.webp",
    "0004.webp",
    "contact-0001.webp",
    "contact-0002.webp",
    "manifest.json",
  ]);
  const manifest: unknown = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  expect(manifest).toMatchObject({
    contactSheets: [
      { file: "contact-0001.webp", width: 84, height: 30 },
      { file: "contact-0002.webp", width: 84, height: 30 },
    ],
    items: [
      { status: "completed", contactSheet: { file: "contact-0001.webp", row: 1, column: 1 } },
      { source: "missing.png", status: "failed", error: expect.stringContaining("missing.png") },
      { status: "completed", contactSheet: { file: "contact-0002.webp", row: 1, column: 1 } },
      { status: "completed", contactSheet: { file: "contact-0002.webp", row: 1, column: 2 } },
    ],
  });
  const first = await bounds(join(directory, "contact-0001.webp"));
  const second = await bounds(join(directory, "contact-0002.webp"));
  expect([first.width, first.height, second.width, second.height]).toEqual([84, 30, 84, 30]);
  expect(first.box.right).toBeLessThanOrEqual(40);
  expect(second.box.right).toBeGreaterThan(44);
});

test("rejects a catalog source changed after measuring it", async () => {
  const path = await subject("product.png", 10, 15, 30, 40);

  const source = createCatalogSource({
    canvas: { width: 100, height: 100 },
    padding: { left: 5, right: 5, top: 5, bottom: 5 },
    background: "transparent",
    quality: 85,
    detectionMode: "alpha",
    alignment: "bottom",
  });

  const measured = await source.measure(path);
  await writeFile(path, Buffer.alloc(3));

  await expect(source.render(path, measured, { width: 40, height: 50 })).rejects.toThrow(
    "The source changed after the catalog measurement.",
  );
});

test("uses the strongest face as an anchor without discarding the foreground", async () => {
  const input = await subject("portrait.png", 30, 15, 20, 60);
  const detect = vi.fn(async () => ({ left: 0.3, right: 0.33, top: 0.2, bottom: 0.3 }));

  const options = {
    canvas: { width: 100, height: 100 },
    padding: { left: 5, right: 5, top: 5, bottom: 5 },
    background: "transparent",
    quality: 85,
    detectionMode: "alpha",
  } as const;

  const geometric = await bounds(Buffer.from(await createSeriesEncoder(options)(input)));
  const anchored = await bounds(Buffer.from(await createSeriesEncoder(options, detect)(input)));
  expect(detect).toHaveBeenCalledWith(expect.objectContaining({ width: 320, height: 240 }), 0.7);
  expect(anchored.box.left).toBeGreaterThan(geometric.box.left + 5);
  expect(anchored.box.right - anchored.box.left).toBe(geometric.box.right - geometric.box.left);
});

test("rejects a series whose margins leave no content area before creating output", async () => {
  const file = join(root, "series.yaml");
  await writeFile(
    file,
    `
version: 1
images: [image.png]
output: batches
canvas: { width: 12, height: 12 }
padding: { left: 6, right: 6 }
`,
  );

  const result = spawnSync(process.execPath, ["src/main.ts", "batch", "normalize", file], {
    encoding: "utf8",
  });

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Invalid series padding");
  expect(await readdir(root)).toEqual(["series.yaml"]);
});
