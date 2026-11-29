import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test } from "vitest";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-background-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function loadComposition(background: string) {
  const configDirectory = join(root, "recipes");

  await mkdir(configDirectory);
  const config = join(configDirectory, "pipeline.yaml");

  await writeFile(
    config,
    `version: 1
pipelines:
  studio:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: compose-background
        background: ${background}
      - type: export
        variants: [{ format: png }]
`,
  );

  const {
    pipelines: [configured],
  } = await loadWatchConfig(config);

  if (!configured) throw new Error("Missing pipeline.");

  const staging = join(root, "staging");

  await mkdir(staging);

  return { render: createPipelineRenderer(configured.steps), staging };
}

test("blends a semi-transparent subject over a solid color at the current frame size", async () => {
  const subject = join(root, "subject.png");
  const rgba = Buffer.from([0, 0, 0, 0, 255, 0, 0, 128, 255, 0, 0, 255]);

  await sharp(rgba, { raw: { width: 3, height: 1, channels: 4 } })
    .png()
    .toFile(subject);
  const { render, staging } = await loadComposition("{ type: color, color: '#0000FF' }");
  await render(subject, staging);

  const { data, info } = await sharp(join(staging, "image.png"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  expect(info).toMatchObject({ width: 3, height: 1, channels: 4 });
  expect([...data]).toEqual([0, 0, 255, 255, 128, 0, 127, 255, 255, 0, 0, 255]);
});

test.each([
  { fit: "cover", outer: [0, 255, 0, 255] },
  { fit: "contain", outer: [0, 0, 0, 0] },
])("fits a relative background image with $fit", async ({ fit, outer }) => {
  const subject = join(root, "subject.png");
  const pixels = Buffer.alloc(4 * 4 * 4);
  pixels.set([255, 0, 0, 255], (4 + 1) * 4);

  await sharp(pixels, { raw: { width: 4, height: 4, channels: 4 } })
    .png()
    .toFile(subject);

  const { render, staging } = await loadComposition(
    `{ type: image, image: ./background.png, fit: ${fit} }`,
  );

  await sharp({ create: { width: 4, height: 2, channels: 4, background: "#00ff00" } })
    .png()
    .toFile(join(root, "recipes", "background.png"));
  await render(subject, staging);

  const { data, info } = await sharp(join(staging, "image.png"))
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixel = (x: number, y: number) => [
    ...data.subarray((y * info.width + x) * 4, (y * info.width + x + 1) * 4),
  ];

  expect(info).toMatchObject({ width: 4, height: 4, channels: 4 });
  expect(pixel(0, 0)).toEqual(outer);
  expect(pixel(0, 3)).toEqual(outer);
  expect(pixel(0, 1)).toEqual([0, 255, 0, 255]);
  expect(pixel(1, 1)).toEqual([255, 0, 0, 255]);
});

test("rejects an invalid background fit at the YAML boundary", async () => {
  await expect(
    loadComposition("{ type: image, image: ./background.png, fit: fill }"),
  ).rejects.toThrow("pipelines.studio.steps[0].background.fit");
});

test("reports a missing background as a step failure before staging outputs", async () => {
  const subject = join(root, "subject.png");
  await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } })
    .png()
    .toFile(subject);
  const { render, staging } = await loadComposition("{ type: image, image: ./missing.png }");

  await expect(render(subject, staging)).rejects.toThrow(
    /Step 1 \(compose-background\).*missing\.png/,
  );
  expect(await readdir(staging)).toEqual([]);
});
