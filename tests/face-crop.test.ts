import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FaceDetector } from "../src/application/face-detector.ts";
import { runConfiguredWatch } from "../src/infrastructure/configured-watch.ts";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-face-crop-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function writeConfig(options: string) {
  const path = join(root, "pipeline.yaml");

  await writeFile(
    path,
    `version: 1
pipelines:
  studio:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - { type: face-crop${options} }
      - type: export
        variants: [{ format: png }]
`,
  );

  return path;
}

async function renderFixture(options: string, detect: FaceDetector) {
  const config = await writeConfig(options);

  const {
    pipelines: [configured],
  } = await loadWatchConfig(config);

  if (!configured) throw new Error("Missing pipeline.");

  const source = join(root, "source.png");
  const staging = join(root, "staging");
  const rgba = Buffer.alloc(8 * 4 * 4);

  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      rgba.set([20 * x, 50 * y, 0, 128], 4 * (y * 8 + x));
    }
  }

  await mkdir(staging);
  await sharp(rgba, { raw: { width: 8, height: 4, channels: 4 } })
    .png()
    .toFile(source);
  await createPipelineRenderer(configured.steps, undefined, detect)(source, staging);

  return sharp(join(staging, "image.png"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
}

test("frames an off-center face at original pixel resolution and keeps its alpha", async () => {
  const detect = vi.fn<FaceDetector>().mockResolvedValue({
    left: 0.625,
    top: 0.25,
    right: 0.875,
    bottom: 0.75,
  });

  const { data, info } = await renderFixture(
    ", aspectRatio: '1:1', padding: 0, threshold: 0.8",
    detect,
  );

  expect(detect).toHaveBeenCalledOnce();
  expect(detect).toHaveBeenCalledWith({ width: 320, height: 240, pixels: expect.any(Buffer) }, 0.8);
  expect(info).toMatchObject({ width: 2, height: 2 });
  expect([...data.subarray(0, 4)]).toEqual([100, 50, 0, 128]);
});

test("extends a near-edge face crop on a transparent canvas", async () => {
  const detect: FaceDetector = async () => ({ left: 0, top: 0, right: 0.25, bottom: 0.5 });
  const { data, info } = await renderFixture(", aspectRatio: '1:1', padding: 0.5", detect);
  expect(info).toMatchObject({ width: 4, height: 4 });
  expect([...data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  expect(data.readUInt8((4 + 1) * 4 + 3)).toBe(128);
});

test.each([
  { fallback: "center", width: 4, red: 40 },
  { fallback: "keep", width: 8, red: 0 },
])("uses the $fallback fallback when no face is detected", async ({ fallback, width, red }) => {
  const { data, info } = await renderFixture(
    `, aspectRatio: '1:1', fallback: ${fallback}`,
    async () => undefined,
  );

  expect(info).toMatchObject({ width, height: 4 });
  expect([...data.subarray(0, 4)]).toEqual([red, 0, 0, 128]);
});

test("rejects invalid thresholds and reports an unprepared local model", async () => {
  const invalid = await writeConfig(", threshold: 1.2");
  await expect(loadWatchConfig(invalid)).rejects.toThrow("pipelines.studio.steps[0].threshold");

  const config = await writeConfig("");
  await expect(runConfiguredWatch(config, AbortSignal.timeout(1000))).rejects.toThrow(
    "UltraFace model file is unavailable",
  );
});
