import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pino from "pino";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runConfiguredWatch } from "../src/infrastructure/configured-watch.ts";
import { inspectJob, queueManualRetry } from "../src/infrastructure/journal-admin.ts";
import { openJobJournal } from "../src/infrastructure/sqlite-journal.ts";
import {
  createGraphPipelineRenderer,
  createPipelineRenderer,
} from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";
import { openWatchStorage, watchDirectories } from "../src/infrastructure/watch-files.ts";
import { runWatchFolders } from "../src/infrastructure/watch-folder.ts";

const fixture = fileURLToPath(new URL("./fixtures/oriented.jpg", import.meta.url));
let root: string;
let config: string;
let shutdown: AbortController;
let service: Promise<void> | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-config-"));
  config = join(root, "pipelines.yaml");
  shutdown = new AbortController();
  service = undefined;
});

afterEach(async () => {
  shutdown.abort();
  try {
    await service;
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("retains the original recipe for queued jobs, HTTP orphans and manual retries", async () => {
  const writeConfig = (engine: string, output: string) =>
    writeFile(
      config,
      `version: 1
settings:
  stateDirectory: state
  pipelineEngine: ${engine}
  stabilityMs: 20
  logLevel: silent
pipelines:
  photos:
    watch: input
    processing: processing
    output: output
    archive: archive
    failed: failed
    steps:
      - type: reserve-text-area
        aspectRatio: '8:10'
      - type: watermark
        image: logo.png
        widthRatio: 1
        opacity: 1
        margin: 0
      - type: export
        variants:
          - format: png
            name: ${output}
`,
    );

  const logo = (background: string) =>
    sharp({ create: { width: 2, height: 2, channels: 3, background } })
      .png()
      .toFile(join(root, "logo.png"));

  const state = join(root, "state");
  await writeConfig("graph", "old");
  const { pipelines } = await loadWatchConfig(config);
  const [pipeline] = pipelines;

  if (!pipeline) throw new Error("Missing photos pipeline.");
  const { directories } = pipeline;
  await logo("#ff0000");
  await mkdir(directories.input);
  await copyFile(fixture, join(directories.input, "seed.jpg"));
  service = runConfiguredWatch(config, shutdown.signal);

  const seed = await vi.waitFor(async () => {
    const [id] = await readdir(directories.archive);

    if (!id) throw new Error("Waiting for the seed job.");
    await stat(join(directories.archive, id, "seed.jpg"));

    return id;
  });

  shutdown.abort();
  await service;
  service = undefined;

  const source = await readFile(fixture);
  const { journal, close } = await openJobJournal(state);
  const pending = { id: randomUUID(), name: "queued.jpg", scope: directories.input };
  const orphan = { id: randomUUID(), name: "image.jpg", scope: directories.input };
  const failure = { id: randomUUID(), name: "failed.jpg", scope: directories.input };

  try {
    const recipeId = journal.recipe(seed);

    if (!recipeId) throw new Error("Missing seed recipe.");
    const storage = await openWatchStorage(directories);
    await storage.storeUpload(pending, source);
    journal.add(pending, JSON.stringify(directories), null, recipeId);
    await storage.storeUpload(orphan, source, recipeId);

    const retained = join(directories.failed, failure.id, "original");

    await mkdir(retained, { recursive: true });
    await writeFile(join(retained, failure.name), source);
    journal.add(failure, JSON.stringify(directories), null, recipeId);
    journal.set(failure, "failed", "Interrupted test render", join(retained, failure.name));
  } finally {
    await close();
  }

  await writeConfig("linear", "new");
  await logo("#0000ff");
  await copyFile(fixture, join(directories.input, "new.jpg"));

  const retry = await queueManualRetry(state, failure.id);

  shutdown = new AbortController();
  service = runConfiguredWatch(config, shutdown.signal);

  await vi.waitFor(
    async () => {
      const archived = await readdir(directories.archive);
      expect(archived).toHaveLength(5);

      const fresh = archived.find((id) => ![seed, pending.id, orphan.id, retry.id].includes(id));

      if (!fresh) throw new Error("Missing new deposit.");

      for (const job of [pending, orphan, retry]) {
        const oldOutput = join(directories.output, job.id, "old.png");
        expect(await readFile(oldOutput)).toEqual(
          await readFile(join(directories.output, seed, "old.png")),
        );
        expect((await inspectJob(state, job.id)).nodeHistory.length).toBeGreaterThan(0);
      }

      const output = sharp(join(directories.output, fresh, "new.png"));
      const { width, height } = await output.metadata();

      const blue = await output
        .extract({ left: width - 1, top: height - 1, width: 1, height: 1 })
        .raw()
        .toBuffer();

      expect([...blue.subarray(0, 3)]).toEqual([0, 0, 255]);
      expect(await readdir(directories.processing)).toEqual([]);
    },
    { timeout: 4000 },
  );
});

test.each(["linear", "graph"])("publishes two YAML pipelines with %s", async (engine) => {
  await writeFile(
    config,
    `
version: 1
settings:
  pipelineEngine: ${engine}
  stabilityMs: 30
  logLevel: silent
pipelines:
  portrait:
    watch: in/portrait
    output: out/portrait
    archive: archive/portrait
    failed: failed/portrait
    steps:
      - type: normalize
      - type: resize
        width: 30
        height: 40
      - type: export
        variants:
          - format: webp
          - format: avif
          - format: jpeg
            name: preview
  icon:
    watch: in/icon
    output: out/icon
    archive: archive/icon
    failed: failed/icon
    steps:
      - type: trim
      - type: resize
        width: 16
        height: 16
        fit: contain
      - type: export
        variants:
          - format: png
          - format: jpeg
            name: matte
            background: '#112233'
`,
  );
  const portrait = join(root, "in", "portrait");
  const icon = join(root, "in", "icon");
  await mkdir(portrait, { recursive: true });
  await mkdir(icon, { recursive: true });
  await copyFile(fixture, join(portrait, "photo"));
  const pixels = Buffer.alloc(12 * 8 * 4);
  for (let y = 3; y < 5; y++) {
    for (let x = 4; x < 8; x++) pixels.set([255, 0, 0, 255], (y * 12 + x) * 4);
  }
  const originalIcon = await sharp(pixels, { raw: { width: 12, height: 8, channels: 4 } })
    .png()
    .toBuffer();
  await writeFile(join(icon, "photo"), originalIcon);
  service = runConfiguredWatch(config, shutdown.signal);

  const job = (id: string) =>
    vi.waitFor(
      async () => {
        const archive = join(root, "archive", id);
        const [key] = await readdir(archive);
        if (!key) throw new Error(`Waiting for ${id}.`);
        await stat(join(archive, key, "photo"));
        return key;
      },
      { timeout: 4000 },
    );
  const [portraitId, iconId] = await Promise.all([job("portrait"), job("icon")]);
  expect(await readFile(join(root, "archive", "portrait", portraitId, "photo"))).toEqual(
    await readFile(fixture),
  );
  expect(await readFile(join(root, "archive", "icon", iconId, "photo"))).toEqual(originalIcon);

  const portraitOutput = join(root, "out", "portrait", portraitId);
  expect((await readdir(portraitOutput)).sort()).toEqual([
    "image.avif",
    "image.webp",
    "preview.jpg",
  ]);
  for (const [name, format] of [
    ["image.avif", "heif"],
    ["image.webp", "webp"],
    ["preview.jpg", "jpeg"],
  ] as const) {
    const image = sharp(await readFile(join(portraitOutput, name)));
    const meta = await image.metadata();
    expect(meta).toMatchObject({ format, width: 20, height: 40 });
    if (format === "heif") expect(meta.compression).toBe("av1");
    expect(meta.exif).toBeUndefined();
    expect((await image.raw().toBuffer()).length).toBeGreaterThan(0);
  }
  const png = sharp(await readFile(join(root, "out", "icon", iconId, "image.png")));
  expect(await png.metadata()).toMatchObject({
    format: "png",
    width: 16,
    height: 16,
    hasAlpha: true,
  });
  const data = await png.raw().toBuffer();
  expect(data[(2 * 16 + 8) * 4 + 3]).toBe(0);
  expect(data[(5 * 16 + 8) * 4 + 3]).toBe(255);
  const jpeg = sharp(await readFile(join(root, "out", "icon", iconId, "matte.jpg")));
  expect(await jpeg.metadata()).toMatchObject({
    format: "jpeg",
    width: 16,
    height: 16,
    hasAlpha: false,
  });
  const mattePixels = await jpeg.raw().toBuffer();
  for (const [channel, value] of [17, 34, 51].entries()) {
    expect(Math.abs(mattePixels.readUInt8(channel) - value)).toBeLessThan(12);
  }
});

test("renders a blurred and pixelated variant alongside aspect-preserving thumbnails", async () => {
  const width = 64;
  const height = 32;
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 === 0 ? 255 : 0;
      pixels.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  const input = join(root, "pattern.png");
  const staging = join(root, "staging");
  await writeFile(
    input,
    await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer(),
  );
  await mkdir(staging);

  const render = createPipelineRenderer([
    { type: "normalize" },
    {
      type: "export",
      variants: [
        { format: "png", name: "image", compressionLevel: 6 },
        {
          format: "png",
          name: "blurred",
          compressionLevel: 6,
          effects: { blurSigma: 12 },
        },
        {
          format: "png",
          name: "pixelated",
          compressionLevel: 6,
          effects: { pixelBlockSize: 8 },
        },
        {
          format: "png",
          name: "blurred-pixelated",
          compressionLevel: 6,
          effects: { blurSigma: 12, pixelBlockSize: 8 },
        },
        {
          format: "png",
          name: "thumbnail",
          compressionLevel: 6,
          resize: { width: 16, height: 16 },
        },
      ],
    },
  ]);
  const rendered = await render(input, staging);

  expect(rendered.map(({ name }) => name).sort()).toEqual([
    "blurred-pixelated.png",
    "blurred.png",
    "image.png",
    "pixelated.png",
    "thumbnail.png",
  ]);
  const blurredPixels = await sharp(join(staging, "blurred.png")).ensureAlpha().raw().toBuffer();
  const pixelatedPixels = await sharp(join(staging, "pixelated.png"))
    .ensureAlpha()
    .raw()
    .toBuffer();
  const combined = sharp(join(staging, "blurred-pixelated.png"));
  expect(await combined.metadata()).toMatchObject({ format: "png", width, height });
  const combinedPixels = await combined.ensureAlpha().raw().toBuffer();
  const pixelAt = (data: Buffer, x: number, y: number) => [
    ...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
  ];
  expect(blurredPixels.equals(pixels)).toBe(false);
  expect(pixelatedPixels.equals(pixels)).toBe(false);
  expect(combinedPixels.equals(pixelatedPixels)).toBe(false);
  expect(pixelAt(pixelatedPixels, 0, 0)).toEqual(pixelAt(pixelatedPixels, 7, 7));
  expect(pixelAt(combinedPixels, 0, 0)).toEqual(pixelAt(combinedPixels, 7, 7));
  expect(await sharp(join(staging, "thumbnail.png")).metadata()).toMatchObject({
    format: "png",
    width: 16,
    height: 8,
  });
});

test("validates variant resize and effect settings", async () => {
  const yaml = `
version: 1
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: normalize
      - type: export
        variants:
          - format: webp
            name: blurred-pixelated
            resize:
              width: 256
              height: 256
            effects:
              blurSigma: 40
              pixelBlockSize: 32
`;
  await writeFile(config, yaml);
  expect(await loadWatchConfig(config)).toMatchObject({
    pipelines: [
      {
        steps: [
          { type: "normalize" },
          {
            type: "export",
            variants: [
              {
                name: "blurred-pixelated",
                resize: { width: 256, height: 256 },
                effects: { blurSigma: 40, pixelBlockSize: 32 },
              },
            ],
          },
        ],
      },
    ],
  });

  await writeFile(config, yaml.replace("blurSigma: 40", "blurSigma: 0.2"));
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.steps[1].variants[0].effects.blurSigma",
  );
});

test("rejects incompatible or invalid responsive export options", async () => {
  const yaml = `
version: 1
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: export
        variants:
          - `;

  const path = "pipelines.gallery.steps[0].variants[0]";

  for (const [variant, field] of [
    ["{ format: webp, widths: [] }", "widths"],
    ["{ format: webp, widths: [320], resize: { width: 500, height: 500 } }", "widths"],
    [
      "{ format: webp, quality: 20, budget: { maxBytes: 100, minQuality: 30 } }",
      "budget.minQuality",
    ],
    ["{ format: webp, budget: { maxBytes: 0 } }", "budget.maxBytes"],
    ["{ format: avif, budget: { maxBytes: 100 } }", "budget"],
  ]) {
    await writeFile(config, yaml + variant + "\n");
    await expect(loadWatchConfig(config)).rejects.toThrow(`${path}.${field}`);
  }
});

test("validates S3 input settings and normalizes the pipeline prefix", async () => {
  const yaml = `
version: 1
settings:
  s3Input:
    bucket: pixelflow-input
    endpoint: http://127.0.0.1:9000
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    s3Input:
      prefix: incoming/gallery
    steps:
      - type: export
        variants: [{ format: webp }]
`;

  await writeFile(config, yaml);
  expect(await loadWatchConfig(config)).toMatchObject({
    settings: { s3Input: { bucket: "pixelflow-input", region: "us-east-1" } },
    pipelines: [{ s3Input: { prefix: "incoming/gallery/" } }],
  });

  await writeFile(
    config,
    yaml.replace(
      "settings:\n  s3Input:\n    bucket: pixelflow-input\n    endpoint: http://127.0.0.1:9000\n",
      "settings: {}\n",
    ),
  );
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.s3Input: requires settings.s3Input",
  );

  await writeFile(config, yaml.replace("incoming/gallery", "incoming/../gallery"));
  await expect(loadWatchConfig(config)).rejects.toThrow("pipelines.gallery.s3Input.prefix");
});

test("validates manifest analysis options", async () => {
  const yaml = `
version: 1
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: export
        variants: [{ format: webp }]
`;

  await writeFile(config, yaml + "        preview: thumbhash\n");
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.steps[0].preview: preview requires manifest: true",
  );
  await writeFile(config, yaml + "        manifest: true\n        preview: unknown\n");
  await expect(loadWatchConfig(config)).rejects.toThrow("pipelines.gallery.steps[0].preview");
  await writeFile(config, yaml + "        palette: {}\n");
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.steps[0].palette: palette requires manifest: true",
  );
  await writeFile(config, yaml + "        manifest: true\n        palette: { colors: 17 }\n");
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.steps[0].palette.colors",
  );
  await writeFile(config, yaml + "        manifest: true\n        palette: {}\n");
  expect(await loadWatchConfig(config)).toMatchObject({
    pipelines: [{ steps: [{ type: "export", palette: { colors: 5, format: "hex" } }] }],
  });
  await writeFile(config, yaml + "        manifest: true\n        palette: { format: lab }\n");
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.steps[0].palette.format",
  );
});

test("rejects an invalid field from the normal CLI before creating watcher directories", async () => {
  await writeFile(
    config,
    `
version: 1
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: resize
        width: 0
        height: 800
      - type: export
        variants: [{ format: webp }]
`,
  );
  const entry = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const result = spawnSync(process.execPath, [entry, "watch", "--config", config], {
    encoding: "utf8",
    timeout: 5000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("pipelines.gallery.steps[0].width");
  expect(await readdir(root)).toEqual(["pipelines.yaml"]);
});

test.each([
  {
    settings: "{ type: lqip, width: 129 }",
    name: "hero",
    field: "steps[0].width",
  },
  {
    settings: "type: lqip\n      - type: lqip",
    name: "hero",
    field: "steps[1].type: at most one lqip step is allowed.",
  },
  {
    settings: "type: lqip",
    name: "Lqip",
    field: 'variants[0].name: duplicate output filename "lqip.webp".',
  },
])("rejects invalid LQIP settings: $field", async ({ settings, name, field }) => {
  await writeFile(
    config,
    `
version: 1
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - ${settings}
      - type: export
        variants:
          - { format: webp, name: ${name} }
`,
  );

  await expect(loadWatchConfig(config)).rejects.toThrow(field);
});

test("rejects colliding variant names, overlapping paths and misplaced export", async () => {
  const base = `
version: 1
pipelines:
  gallery:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: export
        variants:
          - { format: webp, name: hero }
`;
  await writeFile(config, base + "          - { format: webp, name: Hero }\n");
  await expect(loadWatchConfig(config)).rejects.toThrow(
    "pipelines.gallery.steps[0].variants[1].name",
  );
  await writeFile(config, base.replace("output: output", "output: input/nested"));
  await expect(loadWatchConfig(config)).rejects.toThrow("pipelines.gallery.output");
  await writeFile(config, base + "      - type: normalize\n");
  await expect(loadWatchConfig(config)).rejects.toThrow("pipelines.gallery.steps[0].type");
});

test.each([
  { engine: "linear", createRenderer: createPipelineRenderer },
  { engine: "graph", createRenderer: createGraphPipelineRenderer },
])("discards staging when the second $engine encode fails", async ({ engine, createRenderer }) => {
  const directories = watchDirectories(root);
  await mkdir(directories.input);
  await copyFile(fixture, join(directories.input, "photo.jpg"));

  const render = createRenderer([
    {
      type: "export",
      variants: [
        { name: "image", format: "webp", quality: 85 },
        { name: "image", format: "jpeg", quality: 85, background: "#ffffff" },
        { name: "detail", format: "png", compressionLevel: 6 },
      ],
    },
  ]);
  let firstEncoded = false;
  let lastEncoded = false;
  service = runWatchFolders(
    [
      {
        directories,
        stabilityMs: 25,
        async render(original, staging, observeNode) {
          await mkdir(join(staging, "image.jpg"));
          try {
            return await render(original, staging, observeNode);
          } catch (error) {
            firstEncoded = (await stat(join(staging, "image.webp"))).isFile();
            lastEncoded = (await readdir(staging)).includes("detail.png");
            throw error;
          }
        },
      },
    ],
    1,
    pino({ level: "silent" }),
    shutdown.signal,
    { stateDirectory: join(root, "state"), maxRetries: 0, scanIntervalSeconds: 60 },
  );

  await vi.waitFor(
    async () => {
      const [id] = await readdir(directories.failed);
      if (!id) throw new Error("Waiting for failed original.");
      expect(await readFile(join(directories.failed, id, "original", "photo.jpg"))).toEqual(
        await readFile(fixture),
      );
      expect(await readFile(join(directories.failed, id, "error.json"), "utf8")).toContain(
        "image.jpg",
      );
    },
    { timeout: 4000 },
  );
  expect(firstEncoded).toBe(true);
  expect(lastEncoded).toBe(false);
  expect(await readdir(directories.output)).toEqual([]);
  expect(await readdir(directories.archive)).toEqual([]);
  const [id] = await readdir(directories.failed);

  if (!id) throw new Error("Missing failed job.");

  const { nodeHistory } = await inspectJob(join(root, "state"), id);

  if (engine === "graph") {
    expect(nodeHistory).toMatchObject([
      { nodeId: "variant-1", state: "succeeded" },
      {
        nodeId: "variant-2",
        state: "failed",
        variant: "image.jpg",
        error: expect.stringContaining("image.jpg"),
      },
    ]);
  } else {
    expect(nodeHistory).toEqual([]);
  }
});
