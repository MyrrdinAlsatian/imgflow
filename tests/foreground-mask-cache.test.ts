import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pino from "pino";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BackgroundRemover } from "../src/application/background-remover.ts";
import type { PipelineStep } from "../src/domain/image-pipeline.ts";
import { cacheBackgroundRemover } from "../src/infrastructure/foreground-mask-cache.ts";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";
import { watchDirectories } from "../src/infrastructure/watch-files.ts";
import { runWatchFolders } from "../src/infrastructure/watch-folder.ts";

let root: string;
let cache: string;
const logger = pino({ level: "silent" });
const fixture = new URL("./fixtures/transparent.png", import.meta.url);
const jobId = /^[a-f0-9-]{36}$/;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-mask-cache-"));
  cache = join(root, "cache");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

function pipeline(quality: number): readonly PipelineStep[] {
  return [
    { type: "remove-background", model: "ben2" },
    { type: "copyright", text: "Cache test" },
    { type: "export", variants: [{ format: "webp", quality, name: "image" }] },
  ];
}

function fakeModel() {
  return vi
    .fn<BackgroundRemover>()
    .mockImplementation(async ({ width, height }) => new Uint8Array(width * height).fill(128));
}

test("shares one BEN2 inference across jobs with different quality and matches uncached exports", async () => {
  const model = fakeModel();

  const remove = cacheBackgroundRemover(
    model,
    cache,
    "model-v1",
    { maxBytes: 1024, maxAgeSeconds: 60 },
    logger,
  );

  const rows = [70, 85].map((quality) => ({
    quality,
    directories: watchDirectories(join(root, String(quality))),
    stabilityMs: 20,
    render: createPipelineRenderer(pipeline(quality), remove),
  }));

  for (const { directories } of rows) {
    await mkdir(directories.input, { recursive: true });
    await copyFile(fixture, join(directories.input, "photo.png"));
  }

  const shutdown = new AbortController();

  const service = runWatchFolders(rows, 2, logger, shutdown.signal, {
    stateDirectory: join(root, "state"),
    maxRetries: 0,
    scanIntervalSeconds: 60,
  });

  try {
    const published = await vi.waitFor(
      async () =>
        Promise.all(
          rows.map(async ({ directories }) => {
            const [id] = (await readdir(directories.output)).filter((name) => jobId.test(name));

            if (!id) throw new Error("Waiting for the published job.");

            await stat(join(directories.archive, id, "photo.png"));

            return id;
          }),
        ),
      { timeout: 4000 },
    );

    expect(new Set(published).size).toBe(2);
    expect(model).toHaveBeenCalledOnce();

    for (const [index, { directories, quality }] of rows.entries()) {
      const id = published[index];

      if (!id) throw new Error("Missing published job.");

      const reference = join(root, `reference-${quality}`);

      await mkdir(reference);
      await createPipelineRenderer(pipeline(quality), model)(
        join(directories.archive, id, "photo.png"),
        reference,
      );
      const cached = await readFile(join(directories.output, id, "image.webp"));
      const uncached = await readFile(join(reference, "image.webp"));

      expect(cached).toEqual(uncached);
      expect((await sharp(cached).metadata()).xmp?.toString()).toContain("Cache test");
      expect((await sharp(cached).metadata()).hasAlpha).toBe(true);
    }
  } finally {
    shutdown.abort();
    await service;
  }
});

test("persists masks across instances and rebuilds corrupted or expired records", async () => {
  const model = fakeModel();
  const limits = { maxBytes: 100, maxAgeSeconds: 60 };
  const image = { width: 2, height: 1, pixels: Buffer.alloc(6, 50) };
  const remove = cacheBackgroundRemover(model, cache, "model-v1", limits, logger);
  const returned = await remove(image);
  returned[0] = 0;

  const reopened = cacheBackgroundRemover(model, cache, "model-v1", limits, logger);
  expect(await reopened(image)).toEqual(Uint8Array.of(128, 128));
  expect(model).toHaveBeenCalledOnce();
  const [file] = await readdir(cache);

  if (!file) throw new Error("Missing cached mask.");

  const path = join(cache, file);
  const record = await readFile(path);
  record.writeUInt8(0, record.length - 1);
  await writeFile(path, record);
  expect(await reopened(image)).toEqual(Uint8Array.of(128, 128));
  expect(model).toHaveBeenCalledTimes(2);

  const expired = new Date(Date.now() - 120_000);
  await utimes(path, expired, expired);
  await reopened(image);
  expect(model).toHaveBeenCalledTimes(3);
  await cacheBackgroundRemover(model, cache, "model-v2", limits, logger)(image);
  expect(model).toHaveBeenCalledTimes(4);
});

test("evicts an old entry before exceeding the byte limit and bypasses oversized masks", async () => {
  const model = fakeModel();

  const remove = cacheBackgroundRemover(
    model,
    cache,
    "model-v1",
    { maxBytes: 40, maxAgeSeconds: 60 },
    logger,
  );

  const first = { width: 2, height: 1, pixels: Buffer.alloc(6, 1) };
  const second = { ...first, pixels: Buffer.alloc(6, 2) };

  await remove(first);
  const old = await readdir(cache);
  await remove(second);
  expect(await readdir(cache)).toHaveLength(1);
  expect(await readdir(cache)).not.toEqual(old);
  await remove(second);
  await remove(first);
  expect(model).toHaveBeenCalledTimes(3);

  const oversized = { width: 9, height: 1, pixels: Buffer.alloc(27, 1) };
  await remove(oversized);
  await remove(oversized);
  expect(model).toHaveBeenCalledTimes(5);
  expect(await readdir(cache)).toHaveLength(1);
});

test("falls back to inference when the cache cannot be read or written", async () => {
  await writeFile(cache, "an unavailable cache directory");
  const model = fakeModel();

  const remove = cacheBackgroundRemover(
    model,
    cache,
    "model-v1",
    { maxBytes: 1024, maxAgeSeconds: 60 },
    logger,
  );

  expect(await remove({ width: 2, height: 1, pixels: Buffer.alloc(6) })).toEqual(
    Uint8Array.of(128, 128),
  );
  expect(model).toHaveBeenCalledOnce();
});

test("reapplies a reduced disk budget when reopening the cache", async () => {
  const model = fakeModel();
  const first = { width: 2, height: 1, pixels: Buffer.alloc(6, 1) };
  const second = { ...first, pixels: Buffer.alloc(6, 2) };

  const initial = cacheBackgroundRemover(
    model,
    cache,
    "model-v1",
    { maxBytes: 100, maxAgeSeconds: 60 },
    logger,
  );

  await initial(first);
  await initial(second);
  expect(await readdir(cache)).toHaveLength(2);

  const reopened = cacheBackgroundRemover(
    model,
    cache,
    "model-v1",
    { maxBytes: 40, maxAgeSeconds: 60 },
    logger,
  );

  await reopened(second);
  expect(await readdir(cache)).toHaveLength(1);
});

test("does not retain failed inference results", async () => {
  const model = fakeModel().mockRejectedValueOnce(new Error("Inference failed"));

  const remove = cacheBackgroundRemover(
    model,
    cache,
    "model-v1",
    { maxBytes: 100, maxAgeSeconds: 60 },
    logger,
  );

  const image = { width: 2, height: 1, pixels: Buffer.alloc(6) };

  await expect(remove(image)).rejects.toThrow("Inference failed");
  expect(await readdir(cache)).toEqual([]);
  expect(await remove(image)).toEqual(Uint8Array.of(128, 128));
  expect(model).toHaveBeenCalledTimes(2);
});

test("validates limits in YAML and keeps the cache opt-in", async () => {
  const config = join(root, "pipeline.yaml");

  const recipe = `pipelines:
  photo:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - { type: export, variants: [{ format: webp }] }
`;

  await writeFile(config, "version: 1\n" + recipe);
  expect((await loadWatchConfig(config)).settings.maskCache).toBeUndefined();
  await writeFile(config, "version: 1\nsettings:\n  maskCache: {}\n" + recipe);
  expect((await loadWatchConfig(config)).settings.maskCache).toEqual({
    maxBytes: 256 * 1024 * 1024,
    maxAgeSeconds: 604800,
  });
  await writeFile(config, "version: 1\nsettings:\n  maskCache: { maxBytes: 0 }\n" + recipe);
  await expect(loadWatchConfig(config)).rejects.toThrow("settings.maskCache.maxBytes");
});
