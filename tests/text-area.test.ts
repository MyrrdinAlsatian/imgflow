import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-text-area-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function configuration(options: string) {
  const config = join(root, "pipeline.yaml");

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
      - { type: reserve-text-area, aspectRatio: "4:5", ${options} }
      - type: export
        variants: [{ format: png }]
`,
  );

  return loadWatchConfig(config);
}

async function prepare(options: string) {
  const {
    pipelines: [configured],
  } = await configuration(options);

  if (!configured) throw new Error("Missing pipeline.");

  const source = join(root, "source.png");
  const staging = join(root, "staging");
  const data = Buffer.alloc(7 * 6 * 4);
  data.set([255, 0, 0, 1], (2 * 7 + 2) * 4);
  data.set([255, 0, 0, 128], (2 * 7 + 3) * 4);
  data.set([255, 0, 0, 255], (3 * 7 + 4) * 4);
  await sharp(data, { raw: { width: 7, height: 6, channels: 4 } })
    .png()
    .toFile(source);
  await mkdir(staging);

  return { staging, render: () => createPipelineRenderer(configured.steps)(source, staging) };
}

test.each([
  { side: "left", left: 1, top: 1 },
  { side: "right", left: 0, top: 1 },
  { side: "top", left: 0, top: 2 },
  { side: "bottom", left: 0, top: 0 },
])(
  "reserves the $side strip and preserves faint edges on an exact-ratio canvas",
  async ({ side, left, top }) => {
    const { staging, render } = await prepare(`side: ${side}, fraction: 0.25`);
    await render();

    const { data, info } = await sharp(join(staging, "image.png"))
      .raw()
      .toBuffer({ resolveWithObject: true });

    expect(info).toMatchObject({ width: 4, height: 5, channels: 4 });
    const expected = Buffer.alloc(4 * 5 * 4);
    expected.set([255, 0, 0, 1], 4 * (4 * top + left));
    expected.set([255, 0, 0, 128], 4 * (4 * top + left + 1));
    expected.set([255, 0, 0, 255], 4 * (4 * (top + 1) + left + 2));
    expect(data).toEqual(expected);
  },
);

test("fills the strip and composites the subject over a solid background", async () => {
  const { staging, render } = await prepare("side: left, fraction: 0.25, background: '#0000FF'");
  await render();

  const data = await sharp(join(staging, "image.png")).ensureAlpha().raw().toBuffer();
  expect([...data.subarray(0, 4)]).toEqual([0, 0, 255, 255]);
  expect([...data.subarray(24, 28)]).toEqual([128, 0, 127, 255]);
});

test("reports impossible layouts before exporting and rejects invalid fractions", async () => {
  await expect(configuration("fraction: 1")).rejects.toThrow("pipelines.studio.steps[0].fraction");
  const { staging, render } = await prepare("fraction: 0.99999");

  await expect(render()).rejects.toThrow(/Step 1 \(reserve-text-area\).*exceeds the image limits/);
  expect(await readdir(staging)).toEqual([]);
});
