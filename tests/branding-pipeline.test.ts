import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createPipelineRenderer } from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-branding-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

const standardExport = `      - type: export
        variants:
          - format: png
          - format: webp
            resize: { width: 20, height: 20 }
          - format: jpeg
          - format: avif`;

async function writeConfig(steps: string, exportStep = standardExport) {
  const path = join(root, "pipeline.yaml");
  await writeFile(
    path,
    `version: 1
pipelines:
  photos:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
${steps}
${exportStep}
`,
  );

  return path;
}

test("embeds copyright in each export and composites the relative logo with opacity", async () => {
  const source = join(root, "source.png");
  await sharp({ create: { width: 40, height: 30, channels: 4, background: "transparent" } })
    .withXmp("Old metadata")
    .png()
    .toFile(source);
  const original = await readFile(source);
  await sharp({ create: { width: 6, height: 4, channels: 3, background: "red" } })
    .png()
    .toFile(join(root, "logo.png"));

  const file = await writeConfig(`      - type: copyright
        text: "© Atelier & <Éditions>"
      - type: resize
        width: 40
        height: 30
      - type: watermark
        image: ./logo.png
        position: bottom-right
        margin: 2
        widthRatio: 0.3
        opacity: 0.5`);

  const { pipelines } = await loadWatchConfig(file);
  const [pipeline] = pipelines;

  if (!pipeline) throw new Error("Missing pipeline.");
  const staging = join(root, "staging");
  await mkdir(staging);
  await createPipelineRenderer(pipeline.steps)(source, staging);

  for (const extension of ["png", "webp", "jpg", "avif"]) {
    const output = sharp(await readFile(join(staging, `image.${extension}`)));
    const metadata = await output.metadata();
    const xmp = metadata.xmp?.toString("utf8");
    expect(xmp).toContain("<dc:rights>");
    expect(xmp).toContain("© Atelier &amp; &lt;Éditions&gt;");
    expect(xmp).not.toContain("Old metadata");
    expect(xmp).not.toContain("Processed with PixelFlow");
    expect(metadata.width).toBe(extension === "webp" ? 20 : 40);

    if (extension === "png") {
      const pixels = await output.raw().toBuffer();
      expect(pixels[3]).toBe(0);
      const offset = (25 * 40 + 35) * 4;
      expect([...pixels.subarray(offset, offset + 4)]).toEqual([255, 0, 0, 128]);
      expect(pixels[(25 * 40 + 39) * 4 + 3]).toBe(0);
    }
  }

  expect(await readFile(source)).toEqual(original);
});

test("reports malformed copyright or watermark options at their YAML field", async () => {
  let file = await writeConfig(`      - type: copyright
        text: "   "`);

  await expect(loadWatchConfig(file)).rejects.toThrow("pipelines.photos.steps[0].text");
  file = await writeConfig(`      - type: watermark
        image: ./logo.png
        opacity: 2`);
  await expect(loadWatchConfig(file)).rejects.toThrow("pipelines.photos.steps[0].opacity");
});

test.each([false, true])(
  "removes source GPS and keeps only the requested copyright (normalize: %s)",
  async (normalize) => {
    const source = join(root, "source.jpg");

    await sharp({ create: { width: 40, height: 30, channels: 3, background: "#e02454" } })
      .withMetadata({ orientation: 6 })
      .withExif({
        IFD0: { Artist: "Private owner" },
        IFD3: {
          GPSLatitudeRef: "N",
          GPSLatitude: "51/1 30/1 3230/100",
          GPSLongitudeRef: "W",
          GPSLongitude: "0/1 7/1 4366/100",
        },
      })
      .withIccProfile("srgb")
      .withXmp("<source>Private XMP</source>")
      .jpeg()
      .toFile(source);

    const original = await readFile(source);
    const input = await sharp(original).metadata();

    const gpsPointer =
      input.exif?.includes(Buffer.from([0x25, 0x88, 0x04, 0x00])) ||
      input.exif?.includes(Buffer.from([0x88, 0x25, 0x00, 0x04]));

    expect(gpsPointer).toBe(true);
    expect(input.orientation).toBe(6);
    expect(input.icc).toBeDefined();
    expect(input.xmp?.toString()).toContain("Private XMP");

    const firstStep = normalize ? "      - type: normalize\n" : "";

    const yaml = await writeConfig(
      `${firstStep}      - { type: copyright, text: "Public copyright" }`,
      `      - type: export
        manifest: true
        variants:
          - { format: jpeg, metadata: copyright }
          - { format: png }
          - { format: avif }
          - { format: webp, widths: [15], budget: { maxBytes: 4000 } }
          - { format: jpeg, name: clean, metadata: strip }`,
    );

    const {
      pipelines: [configured],
    } = await loadWatchConfig(yaml);

    if (!configured) throw new Error("Missing pipeline.");

    const staging = join(root, "staging");
    await mkdir(staging);
    await createPipelineRenderer(configured.steps)(source, staging);

    const measured = [];

    for (const name of ["image.jpg", "image.png", "image.avif", "image@15w.webp", "clean.jpg"]) {
      const encoded = await readFile(join(staging, name));
      const metadata = await sharp(encoded).metadata();
      expect(metadata.exif).toBeUndefined();
      expect(metadata.icc).toBeUndefined();
      expect(metadata.iptc).toBeUndefined();
      expect(metadata.orientation).toBeUndefined();

      if (name === "clean.jpg") {
        expect(metadata.xmp).toBeUndefined();
      } else {
        expect(metadata.xmp?.toString()).toContain(
          '<rdf:li xml:lang="x-default">Public copyright</rdf:li>',
        );
        expect(metadata.xmp?.toString()).not.toContain("Private XMP");
      }

      if (name === "image@15w.webp") {
        expect(metadata.width).toBe(15);
        expect(encoded.length).toBeLessThanOrEqual(4000);
      } else {
        expect(metadata).toMatchObject(
          normalize ? { width: 30, height: 40 } : { width: 40, height: 30 },
        );
      }

      measured.push({
        kind: "image",
        name,
        width: metadata.width,
        height: metadata.height,
        bytes: encoded.length,
      });
    }

    const manifest: unknown = JSON.parse(await readFile(join(staging, "manifest.json"), "utf8"));
    expect(manifest).toMatchObject({ version: 1, files: expect.arrayContaining(measured) });
    expect(await readFile(source)).toEqual(original);
  },
);

test("credits PixelFlow only when the export allows XMP and has no explicit copyright", async () => {
  const source = join(root, "source.png");
  await sharp({ create: { width: 40, height: 30, channels: 3, background: "#e02454" } })
    .withXmp("<source>Private description</source>")
    .png()
    .toFile(source);

  const yaml = await writeConfig(
    "",
    standardExport + "\n          - { format: jpeg, name: clean, metadata: strip }",
  );

  const {
    pipelines: [configured],
  } = await loadWatchConfig(yaml);

  if (!configured) throw new Error("Missing pipeline.");

  const staging = join(root, "staging");
  await mkdir(staging);
  await createPipelineRenderer(configured.steps)(source, staging);

  for (const extension of ["png", "webp", "jpg", "avif"]) {
    const { xmp } = await sharp(join(staging, `image.${extension}`)).metadata();
    const text = xmp?.toString("utf8");
    expect(text).toContain("<dc:description>");
    expect(text).toContain("Processed with PixelFlow");
    expect(text).not.toContain("<dc:rights>");
    expect(text).not.toContain("Private description");
  }

  expect((await sharp(join(staging, "clean.jpg")).metadata()).xmp).toBeUndefined();
});

test("rejects an unknown variant metadata policy at its YAML field", async () => {
  const yaml = await writeConfig(
    "",
    `      - type: export
        variants:
          - { format: jpeg, metadata: keep-all }`,
  );

  await expect(loadWatchConfig(yaml)).rejects.toThrow(
    "pipelines.photos.steps[0].variants[0].metadata",
  );
});
