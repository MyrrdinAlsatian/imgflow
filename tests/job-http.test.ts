import { copyFile, readFile, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, request } from "node:http";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { thumbHashToAverageRGBA, thumbHashToRGBA } from "thumbhash";
import * as v from "valibot";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PaletteFormat } from "../src/domain/color-palette.ts";
import { runConfiguredWatch } from "../src/infrastructure/configured-watch.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";
import * as sharpImage from "../src/infrastructure/sharp-image.ts";
import * as sharpPipeline from "../src/infrastructure/sharp-pipeline.ts";
import * as sharpSeries from "../src/infrastructure/sharp-series.ts";
import { jobDashboardHtml } from "../src/ui/job-dashboard.ts";

let root: string;
let port: number;
let base: string;
let shutdown: AbortController;
let service: Promise<void> | undefined;
const unknownJob = "/jobs/00000000-0000-0000-0000-000000000000";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-http-"));
  const reservation = createServer();
  await new Promise<void>((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, "127.0.0.1", resolve);
  });
  const address = reservation.address();
  await new Promise<void>((resolve) => reservation.close(() => resolve()));

  if (!v.is(v.object({ port: v.number() }), address)) throw new Error("Expected a TCP address.");
  port = address.port;
  base = `http://127.0.0.1:${port}`;
  vi.stubEnv("PIXELFLOW_HTTP_TOKEN", undefined);
});

afterEach(async () => {
  shutdown?.abort();

  try {
    await service;
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
    service = undefined;
  }
});

type ServiceOptions = {
  headless?: boolean;
  token?: string;
  responsiveBudget?: number;
  manifest?: boolean;
  preview?: boolean;
  paletteColors?: number;
  paletteFormat?: PaletteFormat | undefined;
  resourceColor?: string;
  maxUploadBytes?: number;
  extraPreset?: boolean;
  s3Endpoint?: string;
  s3ConditionalWrites?: boolean;
  pipelineEngine?: "linear" | "graph";
};

async function start(options: ServiceOptions = {}) {
  shutdown = new AbortController();
  const config = join(root, "pixelflow.yaml");
  const resources = options.resourceColor ? "resources:\n  logo: logo.png\n" : "";

  if (options.resourceColor) {
    await sharp({ create: { width: 4, height: 4, channels: 3, background: options.resourceColor } })
      .png()
      .toFile(join(root, "logo.png"));
  }

  const responsive =
    options.responsiveBudget === undefined
      ? ""
      : `
          - format: webp
            name: hero
            widths: [1920, 320, 640, 1280, 320]
            budget: { maxBytes: ${options.responsiveBudget}, minQuality: 1 }`;

  const preview = options.preview ? "\n        preview: thumbhash" : "";
  const format = options.paletteFormat ? `, format: ${options.paletteFormat}` : "";

  const palette =
    options.paletteColors === undefined
      ? ""
      : `\n        palette: { colors: ${options.paletteColors}${format} }`;
  const extraPreset = options.extraPreset
    ? `
presets:
  cards:
    steps:
      - type: export
        variants:
          - format: png
            name: card
`
    : "";
  const s3 = options.s3Endpoint
    ? `  s3:
    bucket: pixelflow-tests
    endpoint: ${options.s3Endpoint}${options.s3ConditionalWrites ? "\n    conditionalWrites: true" : ""}
`
    : "";
  const pipelineEngine = options.pipelineEngine
    ? `  pipelineEngine: ${options.pipelineEngine}\n`
    : "";

  await writeFile(
    config,
    `
version: 1
settings:
  maxRetries: 0
  logLevel: silent
${pipelineEngine}  http:
    port: ${port}
    maxUploadBytes: ${options.maxUploadBytes ?? (options.responsiveBudget === undefined ? 8192 : 2000000)}
${s3}${resources}${extraPreset}pipelines:
  photos:
    watch: input
    output: output
    archive: archive
    failed: failed
    steps:
      - type: export
        manifest: ${options.manifest ?? false}${preview}${palette}
        variants:
          - format: webp
          - format: jpeg
            name: preview${responsive}
`,
  );
  service = runConfiguredWatch(config, shutdown.signal, options.headless ? undefined : jobDashboardHtml);
  const authentication = options.token ? { Authorization: `Bearer ${options.token}` } : undefined;
  await Promise.race([
    service.then(() => {
      throw new Error("The service stopped before opening HTTP.");
    }),
    vi.waitFor(
      async () => {
        const response = await fetch(
          base + unknownJob,
          authentication ? { headers: authentication } : {},
        );

        expect(response.status).toBe(404);
        await response.text();
      },
      { timeout: 4000 },
    ),
  ]);
}

async function detailedPhoto(): Promise<Uint8Array<ArrayBuffer>> {
  const data = Buffer.alloc(800 * 400 * 3);

  for (let offset = 0; offset < data.length; offset += 32) {
    createHash("sha256").update(String(offset)).digest().copy(data, offset);
  }

  return new Uint8Array(
    await sharp(data, { raw: { width: 800, height: 400, channels: 3 } })
      .png()
      .toBuffer(),
  );
}

test.each([
  { notation: "default", format: undefined, white: "#FFFFFF", syntax: /^#[0-9A-F]{6}$/ },
  { notation: "RGB", format: "rgb", white: "rgb(255 255 255)", syntax: /^rgb\(\d+ \d+ \d+\)$/ },
  {
    notation: "HSL",
    format: "hsl",
    white: "hsl(0 0% 100%)",
    syntax: /^hsl\([\d.]+ [\d.]+% [\d.]+%\)$/,
  },
  {
    notation: "OKLCH",
    format: "oklch",
    white: "oklch(1 0 none)",
    syntax: /^oklch\([\d.]+ [\d.]+ (?:[\d.]+|none)\)$/,
  },
] as const)(
  "analyzes color and transparency using $notation palette notation",
  async ({ format, white, syntax }) => {
    const pixels = Buffer.alloc(80 * 40 * 4);

    for (let row = 0; row < 40; row++) {
      for (let col = 0; col < 40; col++) {
        pixels.set([230, 20, 40, 255], (row * 80 + col) * 4);
      }
    }

    const image = await sharp(pixels, { raw: { width: 80, height: 40, channels: 4 } })
      .png()
      .toBuffer();

    await start({ manifest: true, preview: true, paletteColors: 2, paletteFormat: format });
    const accepted = await upload(new Uint8Array(image), "image/png");
    expect(accepted.status).toBe(202);
    await accepted.text();

    const path = accepted.headers.get("location") ?? "";
    await waitForStatus(path, { status: "completed" });
    const response = await fetch(`${base}${path}/outputs/manifest.json`);
    expect(response.status).toBe(200);
    const manifest: unknown = await response.json();

    const schema = v.object({
      version: v.literal(1),
      files: v.array(
        v.object({
          name: v.string(),
          preview: v.object({ algorithm: v.literal("thumbhash"), value: v.string() }),
          palette: v.pipe(
            v.array(v.pipe(v.string(), v.regex(syntax))),
            v.minLength(1),
            v.maxLength(2),
          ),
        }),
      ),
    });

    const { files } = v.parse(schema, manifest);
    expect(files.map(({ name }) => name)).toEqual(["image.webp", "preview.jpg"]);

    for (const { name, preview, palette } of files) {
      const hash = Buffer.from(preview.value, "base64");
      expect(hash.toString("base64")).toBe(preview.value);
      const { w, h, rgba } = thumbHashToRGBA(hash);
      expect(w).toBeGreaterThan(h);
      expect(rgba.length).toBe(w * h * 4);
      const { a } = thumbHashToAverageRGBA(hash);
      expect(a).toBeCloseTo(name === "image.webp" ? 0.5 : 1, 1);

      if (name === "preview.jpg") {
        expect(palette).toContain(white);
      } else {
        expect(palette).not.toContain(white);
      }
    }
  },
);

test("publishes budgeted widths, a srcset and a downloadable manifest of the actual files", async () => {
  const data = await detailedPhoto();
  const budget = 100_000;
  const fixed = await sharp(data).webp({ quality: 85 }).toBuffer();
  expect(fixed.length).toBeGreaterThan(budget);
  await start({ responsiveBudget: budget, manifest: true });

  const accepted = await upload(data, "image/png");
  const path = accepted.headers.get("location") ?? "";
  const output = (name: string) => ({ name, url: `${path}/outputs/${name}` });
  expect(accepted.status).toBe(202);
  expect(await accepted.json()).toMatchObject({
    outputs: [
      output("image.webp"),
      output("preview.jpg"),
      output("hero.webp.srcset"),
      output("manifest.json"),
    ],
  });

  const widths = [320, 640, 800];
  const files = widths.map((width) => output(`hero@${width}w.webp`));
  await waitForStatus(path, {
    status: "completed",
    outputs: [
      output("hero.webp.srcset"),
      ...files,
      output("image.webp"),
      output("manifest.json"),
      output("preview.jpg"),
    ],
  });

  for (const [index, file] of files.entries()) {
    const image = await fetch(base + file.url);
    expect(image.status).toBe(200);
    const bytes = Buffer.from(await image.arrayBuffer());
    expect(bytes.length).toBeLessThanOrEqual(budget);
    expect(await sharp(bytes).metadata()).toMatchObject({ width: widths[index], format: "webp" });
  }

  const fixedExport = await fetch(base + output("image.webp").url);
  const fixedBytes = Buffer.from(await fixedExport.arrayBuffer());
  expect(await sharp(fixedBytes).raw().toBuffer()).toEqual(await sharp(fixed).raw().toBuffer());
  const srcset = await fetch(base + output("hero.webp.srcset").url);
  expect(srcset.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(await srcset.text()).toBe(
    "hero@320w.webp 320w, hero@640w.webp 640w, hero@800w.webp 800w\n",
  );

  const images = ["image.webp", "preview.jpg", ...files.map(({ name }) => name)];

  const imageEntries = await Promise.all(
    images.map(async (name) => {
      const download = await fetch(base + output(name).url);
      const bytes = Buffer.from(await download.arrayBuffer());
      const { width, height } = await sharp(bytes).metadata();

      return { kind: "image", name, bytes: bytes.length, width, height };
    }),
  );

  const manifest = await fetch(base + output("manifest.json").url);
  expect(manifest.status).toBe(200);
  expect(manifest.headers.get("content-type")).toBe("application/json; charset=utf-8");
  expect(await manifest.json()).toEqual({
    version: 1,
    files: [
      ...imageEntries,
      {
        kind: "srcset",
        name: "hero.webp.srcset",
        bytes: Number(srcset.headers.get("content-length")),
      },
    ],
  });
});

test("keeps the lot invisible when a late responsive width exceeds its budget", async () => {
  const data = await detailedPhoto();
  const small = await sharp(data).resize({ width: 320 }).webp({ quality: 1 }).toBuffer();
  const medium = await sharp(data).resize({ width: 640 }).webp({ quality: 1 }).toBuffer();
  const budget = Math.ceil((small.length + medium.length) / 2);
  await start({ responsiveBudget: budget, manifest: true });
  const accepted = await upload(data, "image/png");
  expect(accepted.status).toBe(202);
  await accepted.text();

  const path = accepted.headers.get("location") ?? "";
  await waitForStatus(path, { status: "failed", attempts: 1, outputs: [] });
  const jobId = path.split("/").at(-1);

  if (!jobId) throw new Error("The failed job is missing its ID.");

  expect(await readdir(join(root, "output"))).toEqual([]);
  const manifest = await fetch(`${base}${path}/outputs/manifest.json`);
  expect(manifest.status).toBe(404);
  expect(await readFile(join(root, "failed", jobId, "original", "image.png"))).toEqual(
    Buffer.from(data),
  );
  const diagnostic = await readFile(join(root, "failed", jobId, "error.json"), "utf8");
  expect(diagnostic).toContain("hero@640w.webp");
  expect(diagnostic).toContain("WebP byte budget");
});

async function upload(data: Uint8Array<ArrayBuffer> | string, type = "image/jpeg", token?: string) {
  const headers = new Headers({ "Content-Type": type });

  if (token) headers.set("Authorization", `Bearer ${token}`);

  return fetch(base + "/pipelines/photos/jobs", {
    method: "POST",
    headers,
    body: data,
  });
}

function multipart(image: Uint8Array<ArrayBuffer>, options: string, format = "image/jpeg") {
  const form = new FormData();
  form.append("image", new Blob([image], { type: format }), "photo.jpg");
  form.append("options", options);

  return form;
}

function submitForm(form: FormData) {
  return fetch(base + "/pipelines/photos/jobs", { method: "POST", body: form });
}

type ExpectedStatus = {
  status: string;
  jobId?: string;
  pipelineId?: string;
  attempts?: number;
  retryAt?: number | null;
  outputs?: { name: string; url: string }[];
};

async function waitForStatus(path: string, expected: ExpectedStatus): Promise<void> {
  await vi.waitFor(
    async () => {
      const response = await fetch(base + path);
      const body: unknown = await response.json();
      expect(response.status).toBe(200);
      expect(body).toMatchObject(expected);
    },
    { timeout: 4000 },
  );
}

test.each(["linear", "graph"] as const)("publishes an inline LQIP with the %s engine", async (pipelineEngine) => {
  const source = new Uint8Array(
    await sharp({
      create: {
        width: 80,
        height: 40,
        channels: 4,
        background: { r: 32, g: 64, b: 128, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer(),
  );
  await start({ pipelineEngine });
  const options = JSON.stringify({
    inline: {
      version: 1,
      steps: [
        { type: "lqip" },
        { type: "resize", width: 40, height: 40, fit: "cover" },
        { type: "export", manifest: true, variants: [{ format: "webp", name: "hero" }] },
      ],
    },
  });
  const accepted = await submitForm(multipart(source, options, "image/png"));
  const path = accepted.headers.get("location") ?? "";
  const output = (name: string) => ({ name, url: `${path}/outputs/${name}` });
  const placeholder = output("lqip.webp");
  const hero = output("hero.webp");
  const manifest = output("manifest.json");

  expect(accepted.status).toBe(202);
  expect(await accepted.json()).toMatchObject({ outputs: [placeholder, hero, manifest] });

  await waitForStatus(path, { status: "completed", outputs: [hero, placeholder, manifest] });
  const response = await fetch(base + placeholder.url);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(await sharp(bytes).metadata()).toMatchObject({
    format: "webp",
    width: 24,
    height: 12,
    hasAlpha: true,
  });

  const inventory = await fetch(base + manifest.url);
  expect(await inventory.json()).toMatchObject({
    files: [
      { kind: "image", name: placeholder.name, width: 24, height: 12, bytes: bytes.length },
      { kind: "image", name: hero.name, width: 40, height: 40 },
    ],
  });
});

test.each(["linear", "graph"] as const)(
  "publishes one responsive LQIP per actual width with the %s engine",
  async (pipelineEngine) => {
    const source = new Uint8Array(
      await sharp({
        create: {
          width: 80,
          height: 40,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .png()
        .toBuffer(),
    );
    await start({ pipelineEngine });
    const options = JSON.stringify({
      inline: {
        version: 1,
        steps: [
          {
            type: "export",
            manifest: true,
            variants: [{ format: "jpeg", name: "hero", widths: [8, 32, 120, 160], lqip: true }],
          },
        ],
      },
    });
    const accepted = await submitForm(multipart(source, options, "image/png"));
    expect(accepted.status).toBe(202);
    const path = accepted.headers.get("location") ?? "";
    const output = (name: string) => ({ name, url: `${path}/outputs/${name}` });
    const srcset = output("hero.jpg.srcset");
    const manifest = output("manifest.json");
    const sizes = [8, 32, 80];
    const images = sizes.map((width) => `hero@${width}w.jpg`);
    const placeholders = images.map((name) => `${name}.lqip.webp`);

    expect(await accepted.json()).toMatchObject({ outputs: [srcset, manifest] });
    await waitForStatus(path, {
      status: "completed",
      outputs: [srcset.name, manifest.name, ...images, ...placeholders].sort().map(output),
    });

    const inventory = await fetch(base + manifest.url);
    expect(await inventory.json()).toMatchObject({
      files: [
        ...sizes.flatMap((width, index) => {
          const previewWidth = Math.min(width, 24);

          return [
            { name: images[index], width, height: width / 2, lqip: placeholders[index] },
            { name: placeholders[index], width: previewWidth, height: previewWidth / 2 },
          ];
        }),
        { name: srcset.name, kind: "srcset" },
      ],
    });

    const candidates = await fetch(base + srcset.url);
    expect(await candidates.text()).toBe("hero@8w.jpg 8w, hero@32w.jpg 32w, hero@80w.jpg 80w\n");

    for (const [index, name] of placeholders.entries()) {
      const response = await fetch(base + output(name).url);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      const width = index === 0 ? 8 : 24;
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(await sharp(bytes).metadata()).toMatchObject({
        format: "webp",
        width,
        height: width / 2,
        hasAlpha: false,
      });
    }
  },
);

test("admits concurrent preset overrides and inline recipes and recovers both after restart", async () => {
  const source = new Uint8Array(
    await readFile(new URL("./fixtures/oriented.jpg", import.meta.url)),
  );

  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = sharpPipeline.createPipelineRenderer;

  const renderer = vi
    .spyOn(sharpPipeline, "createPipelineRenderer")
    .mockImplementationOnce((...args) => {
      const render = original(...args);

      return async (...input) => {
        entered.resolve();
        await release.promise;

        return render(...input);
      };
    });

  try {
    await start({ resourceColor: "red" });
    const plainForm = multipart(source, JSON.stringify({ preset: "photos" }));
    plainForm.set(
      "options",
      new Blob(['{"preset":"photos"}'], { type: "application/json" }),
      "options.json",
    );
    const plain = await submitForm(plainForm);
    expect(plain.status).toBe(202);
    const plainUrl = plain.headers.get("location") ?? "";
    await plain.text();
    await entered.promise;

    const customized = JSON.stringify({
      preset: "photos",
      overrides: { variants: [{ format: "jpeg", name: "preview", quality: 15 }] },
    });

    const inline = JSON.stringify({
      inline: {
        version: 1,
        steps: [
          { type: "resize", width: 8, height: 8, fit: "cover" },
          { type: "watermark", image: "logo", widthRatio: 1, opacity: 1, margin: 0 },
          { type: "export", variants: [{ format: "png", name: "custom" }] },
        ],
      },
    });

    const [overridden, independent] = await Promise.all([
      submitForm(multipart(source, customized)),
      submitForm(multipart(source, inline)),
    ]);

    expect(overridden.status).toBe(202);
    expect(independent.status).toBe(202);
    const overrideUrl = overridden.headers.get("location") ?? "";
    const inlineUrl = independent.headers.get("location") ?? "";
    expect(await overridden.json()).toMatchObject({
      outputs: [
        { name: "image.webp", url: `${overrideUrl}/outputs/image.webp` },
        { name: "preview.jpg", url: `${overrideUrl}/outputs/preview.jpg` },
      ],
    });
    expect(await independent.json()).toMatchObject({
      outputs: [{ name: "custom.png", url: `${inlineUrl}/outputs/custom.png` }],
    });
    await waitForStatus(overrideUrl, { status: "pending", attempts: 0 });
    await waitForStatus(inlineUrl, { status: "pending", attempts: 0 });

    shutdown.abort();
    release.resolve();
    await service;
    await start({ resourceColor: "blue" });
    await waitForStatus(overrideUrl, { status: "completed" });
    await waitForStatus(inlineUrl, { status: "completed" });

    const [standard, reduced, branded] = await Promise.all([
      fetch(base + plainUrl + "/outputs/preview.jpg"),
      fetch(base + overrideUrl + "/outputs/preview.jpg"),
      fetch(base + inlineUrl + "/outputs/custom.png"),
    ]);

    expect([standard.status, reduced.status, branded.status]).toEqual([200, 200, 200]);
    expect(
      Buffer.from(await reduced.arrayBuffer()).equals(Buffer.from(await standard.arrayBuffer())),
    ).toBe(false);

    const pixel = await sharp(Buffer.from(await branded.arrayBuffer()))
      .extract({ left: 0, top: 0, width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer();

    expect([...pixel]).toEqual([255, 0, 0]);
  } finally {
    release.resolve();
    renderer.mockRestore();
  }
}, 15_000);

test("reloads admissions and HTTP receipts while running and queued jobs keep their recipe", async () => {
  const source = new Uint8Array(
    await readFile(new URL("./fixtures/oriented.jpg", import.meta.url)),
  );

  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = sharpPipeline.createPipelineRenderer;

  const renderer = vi
    .spyOn(sharpPipeline, "createPipelineRenderer")
    .mockImplementationOnce((...args) => {
      const render = original(...args);

      return async (...input) => {
        entered.resolve();
        await release.promise;

        return render(...input);
      };
    });

  try {
    await start();
    const path = join(root, "pixelflow.yaml");
    const initial = await readFile(path, "utf8");
    const candidate = initial.replace("name: preview", "name: updated");

    const expected = (statusUrl: string, name: string) =>
      ["image.webp", name].map((file) => ({ name: file, url: `${statusUrl}/outputs/${file}` }));

    async function submit(name: string) {
      const response = await upload(source);
      const statusUrl = response.headers.get("location") ?? "";
      const body: unknown = await response.json();
      expect(response.status).toBe(202);
      expect(body).toMatchObject({ outputs: expected(statusUrl, name) });

      return statusUrl;
    }

    const running = await submit("preview.jpg");
    await entered.promise;
    const queued = await submit("preview.jpg");
    await waitForStatus(queued, { status: "pending", attempts: 0 });

    await writeFile(path, "pipelines: [");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const duringEdit = await submit("preview.jpg");

    await writeFile(path, candidate.replace("output: output", "output: other"));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const afterRejectedLayout = await submit("preview.jpg");

    const temporary = join(root, "pixelflow.tmp");
    await writeFile(temporary, candidate);
    await rename(temporary, path);
    await vi.waitFor(
      async () => {
        const response = await fetch(base + "/presets");
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          presets: [{ id: "photos", outputs: ["image.webp", "updated.jpg"] }],
        });
      },
      { timeout: 4000 },
    );
    const admittedAfterReload = await submit("updated.jpg");
    await writeFile(join(root, "input", "deposited.jpg"), source);
    await waitForStatus(running, { status: "running", attempts: 1 });
    release.resolve();

    await Promise.all(
      [running, queued, duringEdit, afterRejectedLayout].map((statusUrl) =>
        waitForStatus(statusUrl, {
          status: "completed",
          outputs: expected(statusUrl, "preview.jpg"),
        }),
      ),
    );
    await waitForStatus(admittedAfterReload, {
      status: "completed",
      outputs: expected(admittedAfterReload, "updated.jpg"),
    });
    await vi.waitFor(
      async () => {
        const ids = await readdir(join(root, "archive"));
        const httpJobs = [running, queued, duringEdit, afterRejectedLayout, admittedAfterReload];
        const deposit = ids.find((id) => !httpJobs.includes(`/jobs/${id}`));

        if (!deposit) throw new Error("Waiting for the watched deposit.");
        expect(await readdir(join(root, "output", deposit))).toContain("updated.jpg");
      },
      { timeout: 4000 },
    );
  } finally {
    release.resolve();
    renderer.mockRestore();
  }
}, 15_000);

test("accepts an image, exposes its published variants and retains the job after restart", async () => {
  const source = await readFile(new URL("./fixtures/oriented.jpg", import.meta.url));
  await start();
  const accepted = await upload(new Uint8Array(source));
  const statusUrl = accepted.headers.get("location") ?? "";
  expect(accepted.status).toBe(202);
  expect(statusUrl).toMatch(/^\/jobs\/[0-9a-f-]{36}$/);
  const jobId = statusUrl.split("/").at(-1);

  if (!jobId) throw new Error("The receipt is missing its job ID.");
  const webp = { name: "image.webp", url: `${statusUrl}/outputs/image.webp` };
  const jpeg = { name: "preview.jpg", url: `${statusUrl}/outputs/preview.jpg` };
  expect(await accepted.json()).toEqual({
    jobId,
    status: "pending",
    statusUrl,
    estimatedProcessingMs: null,
    outputs: [webp, jpeg],
  });
  await waitForStatus(statusUrl, {
    status: "completed",
    jobId,
    pipelineId: "photos",
    attempts: 1,
    retryAt: null,
    outputs: [webp, jpeg],
  });
  expect(await readFile(join(root, "archive", jobId, "image.jpg"))).toEqual(source);

  shutdown.abort();
  await service;
  await start();
  await waitForStatus(statusUrl, { status: "completed" });

  for (const [variant, format] of [
    [webp, "webp"],
    [jpeg, "jpeg"],
  ] as const) {
    const download = await fetch(base + variant.url);
    expect(download.status).toBe(200);
    expect(download.headers.get("content-type")).toBe(`image/${format}`);
    const bytes = Buffer.from(await download.arrayBuffer());
    expect(await sharp(bytes).metadata()).toMatchObject({ format });
  }

  const traversal = await fetch(`${base}${statusUrl}/outputs/%2e%2e%2fimage.jpg`);
  expect(traversal.status).toBe(404);
  const next = await upload(new Uint8Array(source));
  const receipt: unknown = await next.json();
  expect(next.status).toBe(202);
  expect(receipt).toMatchObject({ estimatedProcessingMs: expect.any(Number) });
});

function batchForm(images: readonly File[], options: unknown) {
  const form = new FormData();

  for (const image of images) form.append("images", image);
  form.append("options", JSON.stringify(options));

  return form;
}

test("recovers a queued HTTP catalog and publishes its ordered manifest with partial failures", async () => {
  const source = await readFile(new URL("./fixtures/oriented.jpg", import.meta.url));

  const blank = await sharp({
    create: { width: 10, height: 10, channels: 4, background: "transparent" },
  })
    .png()
    .toBuffer();

  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = sharpPipeline.createPipelineRenderer;

  const renderer = vi
    .spyOn(sharpPipeline, "createPipelineRenderer")
    .mockImplementationOnce((...args) => {
      const render = original(...args);

      return async (...input) => {
        entered.resolve();
        await release.promise;

        return render(...input);
      };
    });

  try {
    await start();
    const blocking = await upload(new Uint8Array(source));
    expect(blocking.status).toBe(202);
    await blocking.text();
    await entered.promise;

    const form = batchForm(
      [
        new File([source], "first.jpg", { type: "image/jpeg" }),
        new File([blank], "empty.png", { type: "image/png" }),
        new File([source], "last.jpg", { type: "image/jpeg" }),
      ],
      {
        version: 1,
        mode: "align",
        canvas: { width: 100, height: 80 },
        padding: { bottom: 8 },
        contactSheet: { columns: 2, rows: 1, cellWidth: 30, cellHeight: 24, gap: 2 },
      },
    );

    const accepted = await fetch(base + "/batches", { method: "POST", body: form });
    expect(accepted.status).toBe(202);
    const path = accepted.headers.get("location") ?? "";
    expect(await accepted.json()).toMatchObject({
      status: "pending",
      imageCount: 3,
      statusUrl: path,
      outputs: expect.arrayContaining([
        { name: "contact-0001.webp", url: `${path}/outputs/contact-0001.webp` },
        { name: "contact-0002.webp", url: `${path}/outputs/contact-0002.webp` },
      ]),
    });
    const pending = await fetch(base + path + "/outputs/manifest.json");
    expect(pending.status).toBe(409);
    await pending.text();

    shutdown.abort();
    release.resolve();
    await service;
    await start();
    await waitForStatus(path, {
      status: "completed",
      outputs: [
        "0001.webp",
        "0003.webp",
        "contact-0001.webp",
        "contact-0002.webp",
        "manifest.json",
      ].map((name) => ({
        name,
        url: `${path}/outputs/${name}`,
      })),
    });
    expect(await (await fetch(base + path)).json()).toMatchObject({
      counts: { completed: 2, failed: 1 },
      progress: {
        attempt: 1,
        currentStep: null,
        steps: [
          { id: "measure", status: "completed", total: 3, processed: 3, failed: 1 },
          { id: "render", status: "completed", total: 3, processed: 3, failed: 1 },
          { id: "contact-sheet", status: "completed", total: 2, processed: 2, currentPage: null },
          { id: "publish", status: "completed", total: 1, processed: 1, failed: 0 },
        ],
      },
    });
    const manifest = await fetch(base + path + "/outputs/manifest.json");
    expect(await manifest.json()).toMatchObject({
      catalog: { alignment: "bottom" },
      contactSheets: [
        { file: "contact-0001.webp", width: 62, height: 24 },
        { file: "contact-0002.webp", width: 62, height: 24 },
      ],
      items: [
        {
          source: "0001.jpg",
          status: "completed",
          file: "0001.webp",
          contactSheet: { file: "contact-0001.webp", row: 1, column: 1 },
        },
        { source: "0002.png", status: "failed", error: "No foreground was detected." },
        {
          source: "0003.jpg",
          status: "completed",
          file: "0003.webp",
          contactSheet: { file: "contact-0002.webp", row: 1, column: 1 },
        },
      ],
    });
    const output = await fetch(base + path + "/outputs/0001.webp");
    expect(output.headers.get("content-type")).toBe("image/webp");
    const dimensions = await sharp(Buffer.from(await output.arrayBuffer())).metadata();
    expect([dimensions.width, dimensions.height]).toEqual([100, 80]);
    const sheet = await fetch(base + path + "/outputs/contact-0002.webp");
    expect(sheet.status).toBe(200);
    const page = await sharp(Buffer.from(await sheet.arrayBuffer())).metadata();
    expect([page.width, page.height]).toEqual([62, 24]);
    const privateFile = await fetch(base + path + "/outputs/status.json");
    expect(privateFile.status).toBe(404);
    await privateFile.text();
  } finally {
    release.resolve();
    renderer.mockRestore();
  }
}, 15_000);

test("reports live batch steps and starts a new attempt after interruption", async () => {
  const photo = new File(
    [await readFile(new URL("./fixtures/oriented.jpg", import.meta.url))],
    "photo.jpg",
    { type: "image/jpeg" },
  );

  const measuring = Promise.withResolvers<void>();
  const rendering = Promise.withResolvers<void>();
  const allowMeasure = Promise.withResolvers<void>();
  const allowRender = Promise.withResolvers<void>();
  const original = sharpSeries.createCatalogSource;

  const mock = vi.spyOn(sharpSeries, "createCatalogSource").mockImplementationOnce((...args) => {
    const source = original(...args);

    return {
      async measure(path) {
        measuring.resolve();
        await allowMeasure.promise;

        return source.measure(path);
      },
      async render(...input) {
        rendering.resolve();
        await allowRender.promise;

        return source.render(...input);
      },
    };
  });

  try {
    await start();

    const response = await fetch(base + "/batches", {
      method: "POST",
      body: batchForm([photo, photo], {
        version: 1,
        mode: "align",
        canvas: { width: 60, height: 70 },
      }),
    });

    expect(response.status).toBe(202);
    const path = response.headers.get("location") ?? "";
    await response.text();

    await measuring.promise;
    expect(await (await fetch(base + path)).json()).toMatchObject({
      status: "running",
      progress: {
        attempt: 1,
        currentStep: "measure",
        steps: [
          { id: "measure", status: "running", currentImage: 1, processed: 0, total: 2 },
          { id: "render", status: "pending" },
          { id: "publish", status: "pending" },
        ],
      },
    });

    allowMeasure.resolve();
    await rendering.promise;
    expect(await (await fetch(base + path)).json()).toMatchObject({
      status: "running",
      progress: {
        attempt: 1,
        currentStep: "render",
        steps: [
          { id: "measure", status: "completed", processed: 2 },
          { id: "render", status: "running", currentImage: 1, processed: 0 },
          { id: "publish", status: "pending" },
        ],
      },
    });

    shutdown.abort();
    allowRender.resolve();
    await service;

    const checkpoint: unknown = JSON.parse(
      await readFile(
        join(root, "data", "state", "batches", path.split("/").at(-1) ?? "", "progress.json"),
        "utf8",
      ),
    );

    expect(checkpoint).toMatchObject({
      attempt: 1,
      currentStep: null,
      steps: [
        { id: "measure", status: "completed" },
        { id: "render", status: "interrupted", currentImage: 1 },
        { id: "publish", status: "pending" },
      ],
    });

    await start();
    await waitForStatus(path, { status: "completed" });
    expect(await (await fetch(base + path)).json()).toMatchObject({
      progress: {
        attempt: 2,
        currentStep: null,
        steps: [
          { id: "measure", status: "completed", processed: 2 },
          { id: "render", status: "completed", processed: 2 },
          { id: "publish", status: "completed", processed: 1 },
        ],
      },
    });
  } finally {
    allowMeasure.resolve();
    allowRender.resolve();
    mock.mockRestore();
  }
}, 15_000);

test("normalizes an HTTP batch and rejects paths, unknown face models and oversized uploads", async () => {
  await start();

  const photo = new File(
    [await readFile(new URL("./fixtures/oriented.jpg", import.meta.url))],
    "photo.jpg",
    { type: "image/jpeg" },
  );

  const options = { version: 1, mode: "normalize", canvas: { width: 40, height: 50 } };

  const send = (images: readonly File[], value: unknown) =>
    fetch(base + "/batches", { method: "POST", body: batchForm(images, value) });

  for (const [images, value, status, code] of [
    [[photo], { ...options, output: "../elsewhere" }, 422, "invalid_batch_options"],
    [[photo], { ...options, alignment: "face" }, 422, "face_model_unavailable"],
    [
      [photo],
      { ...options, contactSheet: { columns: 3, cellWidth: 4096 } },
      422,
      "invalid_batch_options",
    ],
    [
      [new File([Buffer.alloc(8193)], "large.jpg", { type: "image/jpeg" })],
      options,
      413,
      "batch_too_large",
    ],
  ] as const) {
    const rejected = await send(images, value);
    expect(rejected.status).toBe(status);
    expect(await rejected.json()).toMatchObject({ code });
  }

  expect(await readdir(join(root, "data", "state", "batches"))).toEqual([]);
  const accepted = await send([photo], options);
  expect(accepted.status).toBe(202);
  const path = accepted.headers.get("location") ?? "";
  await accepted.text();
  await waitForStatus(path, { status: "completed" });
  expect(await (await fetch(base + path)).json()).toMatchObject({
    progress: {
      steps: [
        { id: "render", status: "completed", total: 1, processed: 1 },
        { id: "publish", status: "completed", total: 1, processed: 1 },
      ],
    },
  });
  const file = await fetch(base + path + "/outputs/0001.webp");
  const info = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
  expect([info.width, info.height]).toEqual([40, 50]);
});

test("rejects unsafe or oversized multipart options without retaining any original", async () => {
  await start({ responsiveBudget: 5000, maxUploadBytes: 8192 });
  const image = new Uint8Array(await readFile(new URL("./fixtures/oriented.jpg", import.meta.url)));
  const exportStep = { type: "export", variants: [{ format: "webp" }] };
  const inline = (...steps: readonly unknown[]) => ({ inline: { version: 1, steps } });

  const cases = [
    [JSON.stringify({ preset: "unknown" }), 422, "unknown_preset"],
    [JSON.stringify({ preset: "photos", ...inline(exportStep) }), 422, "invalid_recipe"],
    [JSON.stringify({ overrides: { variants: [] } }), 422, "invalid_recipe"],
    [
      JSON.stringify({ preset: "photos", overrides: { output: "somewhere" } }),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify({
        preset: "photos",
        overrides: {
          variants: [
            { name: "hero", format: "webp", quality: 55 },
            { name: "hero", format: "webp", quality: 75 },
          ],
        },
      }),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(inline({ type: "remove-background", model: "ben2" }, exportStep)),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(inline({ type: "watermark", image: "../private.png" }, exportStep)),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(
        inline(
          {
            type: "compose-background",
            background: { type: "image", image: "https://example.com/a.png" },
          },
          exportStep,
        ),
      ),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(inline({ type: "resize", width: 4097, height: 10 }, exportStep)),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(inline(...Array.from({ length: 12 }, () => ({ type: "trim" })), exportStep)),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(
        inline({
          type: "export",
          variants: Array.from({ length: 17 }, (_, i) => ({ format: "webp", name: `v${i}` })),
        }),
      ),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(inline({
        type: "export",
        variants: [{ format: "webp", lqip: true }],
      })),
      422,
      "invalid_recipe",
    ],
    [
      JSON.stringify(inline({
        type: "export",
        variants: [{ format: "webp", widths: [32, 64, 96, 128, 160, 192, 224, 256], lqip: true }],
      })),
      422,
      "invalid_recipe",
    ],
    ["[".repeat(13) + "0" + "]".repeat(13), 422, "invalid_recipe"],
    ["preset: &base photos\nother: *base", 400, "invalid_json"],
    ["preset: !custom photos", 400, "invalid_json"],
    [" ".repeat(16_385), 413, "options_too_large"],
  ] as const;

  for (const [options, status, code] of cases) {
    const response = await submitForm(multipart(image, options));
    expect(response.status, code).toBe(status);
    expect(await response.json()).toMatchObject({ code, error: expect.any(String) });
  }

  const preset = JSON.stringify({ preset: "photos" });
  const extra = multipart(image, preset);
  extra.append("options", preset);
  const wrongParts = await submitForm(extra);
  expect(wrongParts.status).toBe(400);
  expect(await wrongParts.json()).toMatchObject({ code: "invalid_multipart" });

  const oversized = await submitForm(multipart(new Uint8Array(8193), preset));
  expect(oversized.status).toBe(413);
  expect(await oversized.json()).toMatchObject({ code: "image_too_large" });

  const largeEnvelope = multipart(image, preset);
  largeEnvelope.set("image", new Blob([image], { type: "image/jpeg" }), "a".repeat(4500));
  const rejectedEnvelope = await submitForm(largeEnvelope);
  expect(rejectedEnvelope.status).toBe(413);
  expect(await rejectedEnvelope.json()).toMatchObject({ code: "multipart_too_large" });

  expect(await readdir(join(root, "data", "processing", "photos"))).toEqual([]);
  expect(await readdir(join(root, "output"))).toEqual([]);
});

test("rejects excessive inline pixels and requests whose admission deadline has elapsed", async () => {
  await start({ maxUploadBytes: 1_000_000 });

  const inline = JSON.stringify({
    inline: { version: 1, steps: [{ type: "export", variants: [{ format: "png" }] }] },
  });

  const huge = new Uint8Array(
    await sharp({ create: { width: 4097, height: 4097, channels: 3, background: "white" } })
      .jpeg()
      .toBuffer(),
  );

  const rejected = await submitForm(multipart(huge, inline));
  expect(rejected.status).toBe(422);
  expect(await rejected.json()).toMatchObject({ code: "invalid_image" });

  const image = new Uint8Array(await readFile(new URL("./fixtures/oriented.jpg", import.meta.url)));
  let elapsed = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => elapsed);

  const decode = vi.spyOn(sharpImage, "validateImageUpload").mockImplementationOnce(async () => {
    elapsed = 30_001;
  });

  try {
    const timedOut = await submitForm(multipart(image, inline));
    expect(timedOut.status).toBe(408);
    expect(await timedOut.json()).toMatchObject({ code: "admission_timeout" });
  } finally {
    decode.mockRestore();
    clock.mockRestore();
  }

  expect(await readdir(join(root, "data", "processing", "photos"))).toEqual([]);
});

test("rejects invalid, mismatched, truncated and oversized uploads without retaining a job", async () => {
  await start();
  const truncated = await readFile(new URL("./fixtures/truncated.jpg", import.meta.url));
  const png = await readFile(new URL("./fixtures/transparent.png", import.meta.url));

  for (const [bytes, type, status] of [
    ["", "image/jpeg", 400],
    ["arbitrary text", "text/plain", 415],
    ["arbitrary text", "image/jpeg", 422],
    [new Uint8Array(png), "image/jpeg", 422],
    [new Uint8Array(truncated), "image/jpeg", 422],
    [new Uint8Array(8193), "image/jpeg", 413],
  ] as const) {
    const response = await upload(bytes, type);
    expect(response.status).toBe(status);
    await response.text();
  }

  // A chunked body has no Content-Length, so the server must count the received bytes.
  const chunked = await new Promise<number | undefined>((resolve, reject) => {
    const client = request(
      base + "/pipelines/photos/jobs",
      {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );

    client.once("error", reject);
    client.write(Buffer.alloc(4096));
    client.end(Buffer.alloc(4097));
  });

  expect(chunked).toBe(413);
  expect(await readdir(join(root, "archive"))).toEqual([]);
  expect(await readdir(join(root, "failed"))).toEqual([]);
  expect(await readdir(join(root, "data", "processing", "photos"))).toEqual([]);
});

test("reports failed jobs without a downloadable output", async () => {
  await start({ responsiveBudget: 1 });
  const source = await readFile(new URL("./fixtures/oriented.jpg", import.meta.url));
  const accepted = await upload(new Uint8Array(source));
  expect(accepted.status).toBe(202);
  await accepted.text();
  const path = accepted.headers.get("location") ?? "";
  await waitForStatus(path, { status: "failed", attempts: 1, outputs: [] });
  const missing = await fetch(`${base}${path}/outputs/image.webp`);
  expect(missing.status).toBe(404);
});

test("headless keeps the job API and omits the dashboard routes", async () => {
  await start({ headless: true });

  for (const path of ["/", "/dashboard"]) {
    const response = await fetch(base + path);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    await response.json();
  }

  const jobs = await fetch(base + "/jobs");
  expect(jobs.status).toBe(200);
  expect(await jobs.json()).toMatchObject({ jobs: [] });
});

test("lists filtered jobs and exposes persisted node and retry history", async () => {
  await start({ responsiveBudget: 1, pipelineEngine: "graph" });

  const dashboard = await fetch(base + "/");
  expect(dashboard.status).toBe(200);
  expect(dashboard.headers.get("content-type")).toContain("text/html");
  expect(await dashboard.text()).toContain("Image pipeline monitor");
  const alias = await fetch(base + "/dashboard");
  expect(alias.status).toBe(200);
  expect(await alias.text()).toBe(jobDashboardHtml);

  const source = await readFile(new URL("./fixtures/oriented.jpg", import.meta.url));
  const accepted = await upload(new Uint8Array(source));
  expect(accepted.status).toBe(202);
  const path = accepted.headers.get("location") ?? "";
  const id = path.split("/").at(-1) ?? "";
  await accepted.text();
  await waitForStatus(path, { status: "failed", attempts: 1, outputs: [] });

  const listed = await fetch(base + "/jobs?status=failed&pipeline=photos&limit=1");
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({
    pipelineIds: ["photos"],
    hasMore: false,
    jobs: [{ jobId: id, name: "image.jpg", pipelineId: "photos", status: "failed" }],
  });
  const metrics = await fetch(base + "/jobs/metrics");
  expect(metrics.status).toBe(200);
  expect(await metrics.json()).toMatchObject({
    totalJobs: 1,
    activeJobs: 0,
    completedJobs: 0,
    failedJobs: 1,
    successRatePercent: 0,
    p50RenderMs: null,
    byStatus: { failed: 1 },
  });

  const failed = await (await fetch(base + path + "/details")).json();
  expect(failed).toMatchObject({
    jobId: id,
    status: "failed",
    attemptHistory: [{ number: 1, outcome: "error" }],
    nodeHistory: expect.arrayContaining([expect.objectContaining({ state: "failed" })]),
  });
  expect(failed).not.toHaveProperty("scope");
  expect(failed).not.toHaveProperty("resultPath");

  const retainedOriginal = join(root, "failed", id, "original", "image.jpg");
  await rm(retainedOriginal);
  const unavailableRetry = await fetch(base + `${path}/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(unavailableRetry.status).toBe(409);
  const unavailableRetryBody = v.parse(
    v.object({ error: v.string() }),
    await unavailableRetry.json(),
  );
  expect(unavailableRetryBody.error).toBe("The retained original is unavailable.");
  expect(unavailableRetryBody.error).not.toContain(root);
  await copyFile(new URL("./fixtures/oriented.jpg", import.meta.url), retainedOriginal);

  const invalidRetry = await fetch(base + `${path}/retry`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "{}",
  });
  expect(invalidRetry.status).toBe(415);

  const retryAccepted = await fetch(base + `${path}/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(retryAccepted.status).toBe(202);
  const retryReceipt = v.parse(
    v.object({
      jobId: v.string(),
      retryOf: v.string(),
      status: v.string(),
      queued: v.boolean(),
    }),
    await retryAccepted.json(),
  );
  expect(retryReceipt).toMatchObject({ retryOf: id, status: "pending", queued: true });

  const duplicateRetry = await fetch(base + `${path}/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(duplicateRetry.status).toBe(200);
  expect(await duplicateRetry.json()).toMatchObject({
    jobId: retryReceipt.jobId,
    queued: false,
  });

  const [sourceDetails, retryDetails] = await Promise.all([
    fetch(base + path + "/details").then(async (response) =>
      v.parse(v.object({ retryJobId: v.nullable(v.string()) }), await response.json()),
    ),
    fetch(base + `/jobs/${retryReceipt.jobId}/details`).then(async (response) =>
      v.parse(
        v.object({
          jobId: v.string(),
          retryOf: v.nullable(v.string()),
          status: v.string(),
        }),
        await response.json(),
      ),
    ),
  ]);
  expect(sourceDetails.retryJobId).toBe(retryReceipt.jobId);
  expect(retryDetails).toMatchObject({
    jobId: retryReceipt.jobId,
    retryOf: id,
    status: "pending",
  });

  const retryPendingJob = await fetch(base + `/jobs/${retryReceipt.jobId}/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(retryPendingJob.status).toBe(409);
});

test("uses an explicitly defined preset without opening a watch pipeline for it", async () => {
  await start({ extraPreset: true });

  const image = new Uint8Array(await readFile(new URL("./fixtures/oriented.jpg", import.meta.url)));
  const direct = await fetch(base + "/pipelines/cards/jobs", { method: "POST" });
  expect(direct.status).toBe(404);
  await direct.text();

  const accepted = await submitForm(multipart(image, JSON.stringify({ preset: "cards" })));
  expect(accepted.status).toBe(202);
  const path = accepted.headers.get("location") ?? "";
  const outputs = [{ name: "card.png", url: `${path}/outputs/card.png` }];
  expect(await accepted.json()).toMatchObject({ outputs });
  await waitForStatus(path, { status: "completed", pipelineId: "photos", outputs });

  const config = join(root, "pixelflow.yaml");
  const yaml = await readFile(config, "utf8");
  await writeFile(config, yaml.replace("  cards:", "  profile:"));
  await vi.waitFor(
    async () => {
      const response = await fetch(base + "/presets");
      expect(await response.json()).toEqual({
        presets: [
          { id: "photos", outputs: ["image.webp", "preview.jpg"] },
          { id: "profile", outputs: ["card.png"] },
        ],
      });
    },
    { timeout: 4000 },
  );
  await waitForStatus(path, { status: "completed", outputs });

  await writeFile(config, yaml.replace("  cards:", "  photos:"));
  await expect(loadWatchConfig(config)).rejects.toThrow("presets.photos: identifier already used");
});

test("describes recipe options and reflects the active engine and image resources", async () => {
  await start({ resourceColor: "red", maxUploadBytes: 100_000 });

  const response = await fetch(base + "/capabilities");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({
    recipeVersion: 1,
    engine: "linear",
    modes: ["preset", "preset-with-overrides", "inline"],
    presetsUrl: "/presets",
    imageResourceIds: ["logo"],
    inputMediaTypes: ["image/jpeg", "image/png", "image/webp"],
    limits: { maxUploadBytes: 100_000, maxInlineDimension: 4096, maxSteps: 12 },
    steps: expect.arrayContaining([
      { type: "normalize", inline: true, options: {} },
      {
        type: "resize",
        inline: true,
        options: expect.objectContaining({
          width: expect.objectContaining({
            type: "number",
            constraints: { integer: true, min: 1, max: 16383 },
          }),
          fit: {
            type: "enum",
            required: false,
            default: "inside",
            values: ["inside", "contain", "cover"],
          },
        }),
      },
      {
        type: "remove-background",
        inline: false,
        options: { model: { type: "literal", value: "ben2" } },
      },
      {
        type: "export",
        inline: true,
        options: expect.objectContaining({
          variants: expect.objectContaining({
            type: "array",
            items: expect.objectContaining({ type: "union", discriminator: "format" }),
          }),
        }),
      },
    ]),
    overrides: { type: "object", properties: { variants: { type: "array" } } },
    inlineRestrictions: { forbiddenVariantOptions: ["effects", "budget"] },
  });

  const config = join(root, "pixelflow.yaml");
  const yaml = await readFile(config, "utf8");
  await writeFile(
    config,
    yaml.replace("settings:", "settings:\n  pipelineEngine: graph").replace("  logo:", "  stamp:"),
  );
  await vi.waitFor(
    async () => {
      const current = await fetch(base + "/capabilities");
      expect(await current.json()).toMatchObject({ engine: "graph", imageResourceIds: ["stamp"] });
    },
    { timeout: 4000 },
  );
});

test("requires the configured bearer token for discovery, polling and uploads", async () => {
  const token = "test-secret";
  vi.stubEnv("PIXELFLOW_HTTP_TOKEN", token);
  await start({ token, extraPreset: true, manifest: true });
  const dashboard = await fetch(base + "/");
  expect(dashboard.status).toBe(200);
  expect(await dashboard.text()).toContain("Image pipeline monitor");
  const unauthorized = await fetch(base + unknownJob);
  expect(unauthorized.status).toBe(401);
  expect(unauthorized.headers.get("www-authenticate")).toBe("Bearer");
  const deniedJobs = await fetch(base + "/jobs");
  expect(deniedJobs.status).toBe(401);
  await deniedJobs.text();
  const deniedMetrics = await fetch(base + "/jobs/metrics");
  expect(deniedMetrics.status).toBe(401);
  await deniedMetrics.text();
  const deniedRetry = await fetch(base + `${unknownJob}/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(deniedRetry.status).toBe(401);
  await deniedRetry.text();
  const deniedList = await fetch(base + "/presets");
  expect(deniedList.status).toBe(401);
  await deniedList.text();
  const deniedCapabilities = await fetch(base + "/capabilities");
  expect(deniedCapabilities.status).toBe(401);
  await deniedCapabilities.text();

  const listed = await fetch(base + "/presets", {
    headers: { Authorization: `Bearer ${token}` },
  });

  expect(listed.status).toBe(200);
  expect(listed.headers.get("cache-control")).toBe("no-store");
  expect(await listed.json()).toEqual({
    presets: [
      { id: "cards", outputs: ["card.png"] },
      { id: "photos", outputs: ["image.webp", "preview.jpg", "manifest.json"] },
    ],
  });
  const authorizedJobs = await fetch(base + "/jobs", {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(authorizedJobs.status).toBe(200);
  expect(await authorizedJobs.json()).toMatchObject({
    jobs: [],
    pipelineIds: ["photos"],
    hasMore: false,
  });
  const denied = await upload("bytes", "image/jpeg", "wrong-token");
  expect(denied.status).toBe(401);
  const source = await readFile(new URL("./fixtures/oriented.jpg", import.meta.url));
  const accepted = await upload(new Uint8Array(source), "image/jpeg", token);
  expect(accepted.status).toBe(202);
  await accepted.text();
});

test("requires a complete PixelFlow S3 credential set", async () => {
  vi.stubEnv("PIXELFLOW_S3_ACCESS_KEY_ID", "partial-key");
  vi.stubEnv("PIXELFLOW_S3_SECRET_ACCESS_KEY", undefined);
  vi.stubEnv("PIXELFLOW_S3_SESSION_TOKEN", undefined);
  vi.stubEnv("AWS_ACCESS_KEY_ID", "fallback-key");
  vi.stubEnv("AWS_SECRET_ACCESS_KEY", "fallback-secret");
  const { openS3Archive } = await import("../src/infrastructure/s3-archive.ts");

  expect(() =>
    openS3Archive({
      bucket: "pixelflow-tests",
      endpoint: "http://127.0.0.1:9000",
      region: "us-east-1",
      prefix: "pixelflow",
    }),
  ).toThrow("Set both PIXELFLOW_S3_ACCESS_KEY_ID and PIXELFLOW_S3_SECRET_ACCESS_KEY");
});

test.each([false, true])(
  "resumes S3 publications and serves remote downloads with conditional writes set to %s",
  async (conditionalWrites) => {
    vi.stubEnv("AWS_ACCESS_KEY_ID", "fallback-key");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "fallback-secret");
    vi.stubEnv("AWS_SESSION_TOKEN", undefined);
    vi.stubEnv("AWS_PROFILE", undefined);
    vi.stubEnv("AWS_EC2_METADATA_DISABLED", "true");
    vi.stubEnv("PIXELFLOW_S3_ACCESS_KEY_ID", conditionalWrites ? undefined : "generic-key");
    vi.stubEnv("PIXELFLOW_S3_SECRET_ACCESS_KEY", conditionalWrites ? undefined : "generic-secret");
    vi.stubEnv("PIXELFLOW_S3_SESSION_TOKEN", conditionalWrites ? undefined : "generic-session");
    const expectedKey = conditionalWrites ? "fallback-key" : "generic-key";
    const objects = new Map<string, Buffer>();
    const failedUpload = Promise.withResolvers<void>();
    let broken = true;

    const fake = createHttpServer(async (request, response) => {
      const key = decodeURIComponent(request.url?.split("?")[0] ?? "");
      const signature = request.headers.authorization;

      if (
        !signature?.startsWith(`AWS4-HMAC-SHA256 Credential=${expectedKey}/`) ||
        !signature.includes("/us-east-1/s3/aws4_request") ||
        request.headers["x-amz-security-token"] !==
          (conditionalWrites ? undefined : "generic-session")
      ) {
        response.writeHead(403).end();

        return;
      }

      if (request.method === "PUT") {
        const chunks: Buffer[] = [];

        for await (const chunk of request) if (Buffer.isBuffer(chunk)) chunks.push(chunk);

        if (request.headers["if-none-match"] !== (conditionalWrites ? "*" : undefined)) {
          response
            .writeHead(501, { "Content-Type": "application/xml" })
            .end("<Error><Code>NotImplemented</Code></Error>");

          return;
        }

        if (broken && key.endsWith("/preview.jpg")) {
          response
            .writeHead(503, { "Content-Type": "application/xml" })
            .end("<Error><Code>SlowDown</Code></Error>");
          failedUpload.resolve();

          return;
        }

        if (objects.has(key) && request.headers["if-none-match"] === "*") {
          response
            .writeHead(412, { "Content-Type": "application/xml" })
            .end("<Error><Code>PreconditionFailed</Code></Error>");

          return;
        }

        objects.set(key, Buffer.concat(chunks));
        response.writeHead(200).end();

        return;
      }

      const data = objects.get(key);

      if (!data) {
        response
          .writeHead(404, { "Content-Type": "application/xml" })
          .end("<Error><Code>NoSuchKey</Code></Error>");

        return;
      }

      response.writeHead(200, { "Content-Length": data.length }).end(data);
    });

    await new Promise<void>((resolve, reject) => {
      fake.once("error", reject);
      fake.listen(0, "127.0.0.1", resolve);
    });
    const address = fake.address();

    if (!v.is(v.object({ port: v.number() }), address))
      throw new Error("Expected an S3 test address.");
    const s3Endpoint = `http://127.0.0.1:${address.port}`;

    try {
      await start({ s3Endpoint, manifest: true, s3ConditionalWrites: conditionalWrites });
      const photo = await readFile(new URL("./fixtures/oriented.jpg", import.meta.url));
      const accepted = await upload(new Uint8Array(photo));
      expect(accepted.status).toBe(202);
      const path = accepted.headers.get("location") ?? "";
      const id = path.split("/").at(-1) ?? "";
      await accepted.text();
      await waitForStatus(path, { status: "completed" });

      await failedUpload.promise;
      const remote = `/pixelflow-tests/pixelflow/jobs/${id}`;
      expect(objects.has(remote + "/files/image.webp")).toBe(true);
      expect(objects.has(remote + "/files/manifest.json")).toBe(false);
      expect(objects.has(remote + "/_publication.json")).toBe(false);
      const local = await fetch(base + path + "/outputs/preview.jpg");
      expect(local.status).toBe(200);
      const jpeg = Buffer.from(await local.arrayBuffer());

      shutdown.abort();
      await service;
      broken = false;
      await start({ s3Endpoint, manifest: true, s3ConditionalWrites: conditionalWrites });
      await vi.waitFor(
        () =>
          expect(objects.get(remote + "/_publication.json")?.toString("utf8")).toBe(
            '{"version":1,"files":["image.webp","manifest.json","preview.jpg"]}',
          ),
        { timeout: 5000 },
      );
      expect(objects.get(remote + "/files/preview.jpg")).toEqual(jpeg);
      const localPath = join(root, "output", id);
      await rm(join(localPath, "image.webp"));
      await rm(join(localPath, "preview.jpg"));
      await rm(join(localPath, "manifest.json"));
      await waitForStatus(path, {
        status: "completed",
        outputs: ["image.webp", "manifest.json", "preview.jpg"].map((name) => ({
          name,
          url: `${path}/outputs/${name}`,
        })),
      });
      const downloaded = await fetch(base + path + "/outputs/preview.jpg");
      expect(downloaded.status).toBe(200);
      expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(jpeg);

      const form = batchForm([new File([photo], "photo.jpg", { type: "image/jpeg" })], {
        version: 1,
        mode: "normalize",
        canvas: { width: 40, height: 50 },
      });

      const batch = await fetch(base + "/batches", { method: "POST", body: form });
      expect(batch.status).toBe(202);
      const batchPath = batch.headers.get("location") ?? "";
      const batchId = batchPath.split("/").at(-1) ?? "";
      await batch.text();
      await waitForStatus(batchPath, { status: "completed" });
      await vi.waitFor(
        () =>
          expect(
            objects.has(`/pixelflow-tests/pixelflow/batches/${batchId}/_publication.json`),
          ).toBe(true),
        { timeout: 5000 },
      );
      await rm(join(root, "data", "state", "batches", batchId, "output", "manifest.json"));
      const manifest = await fetch(base + batchPath + "/outputs/manifest.json");
      expect(manifest.status).toBe(200);
      expect(await manifest.json()).toMatchObject({ version: 1, items: [{ status: "completed" }] });
    } finally {
      shutdown?.abort();
      await service;
      await new Promise<void>((resolve) => {
        fake.closeAllConnections();
        fake.close(() => resolve());
      });
    }
  },
  15_000,
);
