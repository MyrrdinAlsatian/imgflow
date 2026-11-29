import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as v from "valibot";
import { afterEach, beforeEach, expect, test } from "vitest";
import { prepareModelFile } from "../scripts/prepare-model-file.ts";

const content = Buffer.from("test model bytes");
const digest = createHash("sha256").update(content).digest("hex");
let root: string;
let requests: number;
let url: string;
let server: ReturnType<typeof createServer>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-model-"));
  requests = 0;
  server = createServer((_request, response) => {
    requests++;
    response.end(content);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();

  if (!v.is(v.object({ port: v.number() }), address)) throw new Error("Expected a local TCP port.");
  url = `http://127.0.0.1:${address.port}/model.onnx`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

test("publishes a verified download and reuses it without a second request", async () => {
  const model = join(root, "cache", "model.onnx");

  await prepareModelFile(model, url, digest);
  await prepareModelFile(model, url, digest);

  expect(await readFile(model)).toEqual(content);
  expect(await readdir(join(root, "cache"))).toEqual(["model.onnx"]);
  expect(requests).toBe(1);
});

test("rejects a bad download and preserves an existing invalid cache entry", async () => {
  const model = join(root, "model.onnx");

  await expect(prepareModelFile(model, url, "0".repeat(64))).rejects.toThrow("SHA-256 mismatch");
  expect(await readdir(root)).toEqual([]);
  await writeFile(model, "existing cache entry");
  await expect(prepareModelFile(model, url, digest)).rejects.toThrow("SHA-256 mismatch");
  expect(await readFile(model, "utf8")).toBe("existing cache entry");
  expect(requests).toBe(1);
});
