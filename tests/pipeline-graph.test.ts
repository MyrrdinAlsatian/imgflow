import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BackgroundRemover } from "../src/application/background-remover.ts";
import type { PipelineStep } from "../src/domain/image-pipeline.ts";
import { compilePipelineGraph } from "../src/domain/pipeline-graph.ts";
import {
  createGraphPipelineRenderer,
  createPipelineRenderer,
} from "../src/infrastructure/sharp-pipeline.ts";
import { loadWatchConfig } from "../src/infrastructure/watch-config.ts";

const docker = fileURLToPath(new URL("../docker/", import.meta.url));
const portrait = fileURLToPath(new URL("./fixtures/oriented.jpg", import.meta.url));
const transparent = fileURLToPath(new URL("./fixtures/transparent.png", import.meta.url));
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-pipeline-graph-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function compareRenderers(steps: readonly PipelineStep[], fixture: string, prefix: string) {
  const linear = join(root, `${prefix}-linear`);
  const graph = join(root, `${prefix}-graph`);
  await mkdir(linear);
  await mkdir(graph);

  const remove = vi
    .fn<BackgroundRemover>()
    .mockImplementation(async ({ width, height }) => new Uint8Array(width * height).fill(128));

  const expected = await createPipelineRenderer(steps, remove)(fixture, linear);
  const expectedCalls = steps.filter(({ type }) => type === "remove-background").length;
  expect(remove).toHaveBeenCalledTimes(expectedCalls);
  remove.mockClear();
  const actual = await createGraphPipelineRenderer(steps, remove)(fixture, graph);
  expect(remove).toHaveBeenCalledTimes(expectedCalls);
  expect(actual).toEqual(expected);
  expect((await readdir(graph)).sort()).toEqual((await readdir(linear)).sort());

  for (const { name } of actual) {
    expect(await readFile(join(graph, name))).toEqual(await readFile(join(linear, name)));
  }
}

test.each([
  "pixelflow.yaml",
  "examples/catalog.yaml",
  "examples/gallery.yaml",
  "examples/parallel.yaml",
  "examples/recipes.yaml",
  "examples/social.yaml",
  "examples/training.yaml",
  "examples/video-thumbnails.yaml",
])(
  "matches the linear reference for %s",
  async (file) => {
    const { pipelines } = await loadWatchConfig(join(docker, file));

    for (const { id, steps } of pipelines) {
      await compareRenderers(steps, portrait, id);
    }
  },
  20_000,
);

test("shares the trunk once across budgeted, responsive and fixed variants", async () => {
  const steps: readonly PipelineStep[] = [
    { type: "normalize" },
    { type: "remove-background", model: "ben2" },
    { type: "copyright", text: "Graph equivalence" },
    {
      type: "export",
      manifest: true,
      preview: "thumbhash",
      palette: { colors: 3 },
      variants: [
        {
          format: "webp",
          name: "hero",
          widths: [4, 8, 128],
          quality: 85,
          budget: { maxBytes: 20_000, minQuality: 1 },
        },
        { format: "png", name: "detail", compressionLevel: 6, effects: { blurSigma: 1 } },
        { format: "jpeg", name: "preview", quality: 85, background: "#ffffff", metadata: "strip" },
      ],
    },
  ];

  const nodes = compilePipelineGraph(steps);
  expect(nodes.filter(({ type }) => type === "variant")).toMatchObject([
    { input: { nodeId: "step-3", port: "frame" } },
    { input: { nodeId: "step-3", port: "frame" } },
    { input: { nodeId: "step-3", port: "frame" } },
  ]);
  await compareRenderers(steps, transparent, "all-variants");
});
