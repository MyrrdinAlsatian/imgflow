import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-color-correction-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function loadCorrection(options: string) {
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
      - { type: color-correction${options} }
      - type: export
        variants: [{ format: png }]
`,
  );

  return loadWatchConfig(config);
}

test.each([
  { options: "", expected: [100, 50, 0, 128, 255, 128, 20, 255] },
  { options: ", saturation: 0", expected: [57, 57, 57, 128, 147, 147, 147, 255] },
  { options: ", saturation: 2", expected: [143, 43, 0, 128, 255, 109, 0, 255] },
  { options: ", contrast: 2, brightness: 1.5", expected: [109, 0, 0, 128, 255, 193, 0, 255] },
])(
  "applies bounded color correction to RGB and preserves alpha ($options)",
  async ({ options, expected }) => {
    const {
      pipelines: [configured],
    } = await loadCorrection(options);

    if (!configured) throw new Error("Missing pipeline.");

    const source = join(root, "source.png");
    const staging = join(root, "staging");
    const rgba = Buffer.from([100, 50, 0, 128, 255, 128, 20, 255, 0, 0, 0, 0]);

    await mkdir(staging);
    await sharp(rgba, { raw: { width: 3, height: 1, channels: 4 } })
      .png()
      .toFile(source);
    await createPipelineRenderer(configured.steps)(source, staging);

    const { data, info } = await sharp(join(staging, "image.png"))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    expect(info).toMatchObject({ width: 3, height: 1, channels: 4 });
    expect([...data]).toEqual([...expected, 0, 0, 0, 0]);
  },
);

test.each([
  { field: "brightness", value: "-0.1" },
  { field: "contrast", value: "2.01" },
  { field: "saturation", value: ".inf" },
])("rejects an invalid $field at the YAML boundary", async ({ field, value }) => {
  await expect(loadCorrection(`, ${field}: ${value}`)).rejects.toThrow(
    `pipelines.studio.steps[0].${field}`,
  );
});
