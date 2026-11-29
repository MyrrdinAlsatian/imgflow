import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test } from "vitest";
import { maxImageDimension } from "../src/domain/image.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-shadow-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function shadowPipeline(options: string) {
  const yaml = join(root, "pipeline.yaml");

  await writeFile(
    yaml,
    `version: 1
pipelines:
  studio:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - { type: drop-shadow${options} }
      - type: export
        variants: [{ format: png }]
`,
  );

  const {
    pipelines: [configured],
  } = await loadWatchConfig(yaml);

  if (!configured) throw new Error("Missing pipeline.");

  const staging = join(root, "staging");
  await mkdir(staging);

  return { render: createPipelineRenderer(configured.steps), staging };
}

test("shifts and colors the alpha mask while preserving the original pixels on top", async () => {
  const source = join(root, "subject.png");
  const pixels = Buffer.from([255, 0, 0, 255, 255, 0, 0, 128]);

  await sharp(pixels, { raw: { width: 2, height: 1, channels: 4 } })
    .png()
    .toFile(source);

  const { render, staging } = await shadowPipeline(
    ", offsetX: 2, offsetY: -1, sigma: 0, opacity: 0.5, color: '#00FF00'",
  );

  await render(source, staging);

  const { data, info } = await sharp(join(staging, "image.png"))
    .raw()
    .toBuffer({ resolveWithObject: true });

  expect(info).toMatchObject({ width: 4, height: 2, channels: 4 });
  expect([...data]).toEqual([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 128, 0, 255, 0, 64, 255, 0, 0, 255, 255, 0, 0, 128, 0, 0, 0,
    0, 0, 0, 0, 0,
  ]);
});

test("softens the shadow on transparent pixels around the original subject", async () => {
  const source = join(root, "subject.png");
  await sharp({ create: { width: 1, height: 1, channels: 4, background: "white" } })
    .png()
    .toFile(source);

  const { render, staging } = await shadowPipeline(
    ", offsetX: 0, offsetY: 0, sigma: 1, opacity: 1",
  );

  await render(source, staging);

  const { data, info } = await sharp(join(staging, "image.png"))
    .raw()
    .toBuffer({ resolveWithObject: true });

  expect(info).toMatchObject({ width: 7, height: 7 });
  const alpha = (x: number, y: number) => data.readUInt8(4 * (y * info.width + x) + 3);
  expect(alpha(0, 0)).toBe(0);
  expect(alpha(4, 3)).toBeGreaterThan(0);
  expect(alpha(4, 3)).toBeLessThan(255);
  expect(alpha(2, 3)).toBe(alpha(4, 3));
  expect(alpha(3, 3)).toBe(255);
});

test("rejects invalid parameters and refuses an oversized shadow canvas", async () => {
  await expect(shadowPipeline(", sigma: 101")).rejects.toThrow("pipelines.studio.steps[0].sigma");
  const source = join(root, "large.png");
  await sharp({ create: { width: maxImageDimension, height: 1, channels: 4, background: "white" } })
    .png()
    .toFile(source);
  const { render, staging } = await shadowPipeline(", offsetX: 1, offsetY: 0, sigma: 0");

  await expect(render(source, staging)).rejects.toThrow(
    /Step 1 \(drop-shadow\).*exceeds the image limits/,
  );
});
