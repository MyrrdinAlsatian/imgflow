import { createServer } from "node:http";
import type { Server } from "node:http";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runConfiguredWatch } from "../src/infrastructure/configured-watch.ts";

type TestObject = Readonly<{ body: Buffer; etag: string; lastModified: string }>;

type FakeS3 = Readonly<{
  endpoint: string;
  getCount(): number;
  getKeys(): readonly string[];
  listCount(): number;
  listPrefixes(): readonly string[];
  putCount(): number;
  close(): Promise<void>;
}>;

const fixture = fileURLToPath(new URL("./fixtures/oriented.jpg", import.meta.url));
let root: string;
let config: string;
let shutdown: AbortController;
let service: Promise<void> | undefined;
let fakeS3: FakeS3 | undefined;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function startFakeS3(
  objects: Map<string, TestObject>,
  failFirstGetFor: ReadonlySet<string> = new Set(),
): Promise<FakeS3> {
  let downloads = 0;
  let listings = 0;
  let uploads = 0;
  const failedGets = new Set<string>();
  const downloadedKeys: string[] = [];
  const prefixes: string[] = [];
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const parts = url.pathname
      .split("/")
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
    const bucket = parts.shift();

    if (bucket !== "pixelflow-input") {
      response.writeHead(404).end();

      return;
    }

    if (request.method === "GET" && url.searchParams.get("list-type") === "2") {
      listings += 1;
      const prefix = url.searchParams.get("prefix") ?? "";
      const matching = [...objects.entries()].filter(([key]) => key.startsWith(prefix));
      const token = Number(url.searchParams.get("continuation-token") ?? "0");
      const page = matching.slice(token, token + 1);
      const truncated = token + page.length < matching.length;
      const contents = page
        .map(
          ([key, object]) => `
            <Contents>
              <Key>${escapeXml(key)}</Key>
              <LastModified>${object.lastModified}</LastModified>
              <ETag>${escapeXml(object.etag)}</ETag>
              <Size>${object.body.length}</Size>
              <StorageClass>STANDARD</StorageClass>
            </Contents>`,
        )
        .join("");

      prefixes.push(prefix);
      response
        .writeHead(200, { "Content-Type": "application/xml" })
        .end(
          `<?xml version="1.0" encoding="UTF-8"?>
            <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
              <Name>pixelflow-input</Name>
              <Prefix>${escapeXml(prefix)}</Prefix>
              <KeyCount>${page.length}</KeyCount>
              <MaxKeys>1</MaxKeys>
              <IsTruncated>${truncated}</IsTruncated>
              ${truncated ? `<NextContinuationToken>${token + 1}</NextContinuationToken>` : ""}
              ${contents}
            </ListBucketResult>`,
        );

      return;
    }

    if (request.method === "PUT") {
      uploads += 1;
      response.writeHead(501).end();

      return;
    }

    if (request.method !== "GET") {
      response.writeHead(405).end();

      return;
    }

    const key = parts.join("/");
    const object = objects.get(key);

    if (!object) {
      response
        .writeHead(404, { "Content-Type": "application/xml" })
        .end("<Error><Code>NoSuchKey</Code></Error>");

      return;
    }

    downloads += 1;
    downloadedKeys.push(key);

    if (failFirstGetFor.has(key) && !failedGets.has(key)) {
      failedGets.add(key);
      response
        .writeHead(503, { "Content-Type": "application/xml" })
        .end("<Error><Code>SlowDown</Code></Error>");

      return;
    }

    const ifMatch = request.headers["if-match"];

    if (typeof ifMatch !== "string" || ifMatch !== object.etag) {
      response
        .writeHead(412, { "Content-Type": "application/xml" })
        .end("<Error><Code>PreconditionFailed</Code></Error>");

      return;
    }

    response
      .writeHead(200, {
        "Content-Length": object.body.length,
        ETag: object.etag,
      })
      .end(object.body);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();

  if (!address || typeof address === "string") throw new Error("Expected an S3 test address.");

  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    getCount: () => downloads,
    getKeys: () => downloadedKeys,
    listCount: () => listings,
    listPrefixes: () => prefixes,
    putCount: () => uploads,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function stubS3Credentials(): void {
  vi.stubEnv("AWS_ACCESS_KEY_ID", "input-key");
  vi.stubEnv("AWS_SECRET_ACCESS_KEY", "input-secret");
  vi.stubEnv("AWS_SESSION_TOKEN", undefined);
  vi.stubEnv("AWS_PROFILE", undefined);
  vi.stubEnv("AWS_EC2_METADATA_DISABLED", "true");
  vi.stubEnv("PIXELFLOW_S3_ACCESS_KEY_ID", undefined);
  vi.stubEnv("PIXELFLOW_S3_SECRET_ACCESS_KEY", undefined);
  vi.stubEnv("PIXELFLOW_S3_SESSION_TOKEN", undefined);
}

async function writeWatchConfig(endpoint: string): Promise<void> {
  await writeFile(
    config,
    `version: 1
settings:
  stateDirectory: state
  scanIntervalSeconds: 1
  stabilityMs: 30
  logLevel: silent
  s3Input:
    bucket: pixelflow-input
    endpoint: ${endpoint}
pipelines:
  gallery:
    watch: input
    processing: processing
    output: output
    archive: archive
    failed: failed
    s3Input:
      prefix: incoming/photos
    steps:
      - type: export
        variants: [{ format: webp }]
`,
  );
}

async function waitForArchived(count: number): Promise<void> {
  await vi.waitFor(async () => {
    expect(await readdir(join(root, "archive"))).toHaveLength(count);
  }, { timeout: 8000 });
}

function startService(): void {
  shutdown = new AbortController();
  service = runConfiguredWatch(config, shutdown.signal);
}

async function stopService(): Promise<void> {
  shutdown.abort();
  const running = service;
  service = undefined;
  await running;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-s3-input-"));
  config = join(root, "pipelines.yaml");
  shutdown = new AbortController();
  service = undefined;
  fakeS3 = undefined;
});

afterEach(async () => {
  shutdown.abort();

  try {
    await service;
  } finally {
    await fakeS3?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
    vi.unstubAllEnvs();
  }
});

test("imports each S3 object generation once without mutating its source", async () => {
  stubS3Credentials();
  const image = await readFile(fixture);
  const objects = new Map<string, TestObject>([
    [
      "incoming/photos/first.jpg",
      {
        body: image,
        etag: '"first-v1"',
        lastModified: "2026-11-30T12:00:00.000Z",
      },
    ],
    [
      "outside/photos/ignored.jpg",
      {
        body: image,
        etag: '"ignored"',
        lastModified: "2026-11-30T12:00:00.000Z",
      },
    ],
  ]);
  fakeS3 = await startFakeS3(objects);
  await writeWatchConfig(fakeS3.endpoint);

  startService();
  await vi.waitFor(() => expect(fakeS3?.listCount()).toBeGreaterThan(0), { timeout: 5000 });
  await waitForArchived(1);
  expect(fakeS3.getKeys()).toEqual(["incoming/photos/first.jpg"]);
  expect(fakeS3.listPrefixes()).toContain("incoming/photos/");
  expect(fakeS3.putCount()).toBe(0);

  objects.set("incoming/photos/second.jpg", {
    body: image,
    etag: '"second-v1"',
    lastModified: "2026-11-30T12:01:00.000Z",
  });
  await waitForArchived(2);

  objects.set("incoming/photos/first.jpg", {
    body: image,
    etag: '"first-v2"',
    lastModified: "2026-11-30T12:02:00.000Z",
  });
  await waitForArchived(3);

  const downloadsBeforeRestart = fakeS3.getCount();
  const listingsBeforeRestart = fakeS3.listCount();

  await stopService();
  startService();
  await vi.waitFor(
    () => expect(fakeS3?.listCount()).toBeGreaterThan(listingsBeforeRestart),
    { timeout: 5000 },
  );

  expect(fakeS3.getCount()).toBe(downloadsBeforeRestart);
  expect(fakeS3.getKeys()).toEqual([
    "incoming/photos/first.jpg",
    "incoming/photos/second.jpg",
    "incoming/photos/first.jpg",
  ]);
  expect(objects.has("incoming/photos/first.jpg")).toBe(true);
  expect(objects.has("incoming/photos/second.jpg")).toBe(true);
  expect(fakeS3.putCount()).toBe(0);
  await waitForArchived(3);
});

test("retries a transient S3 download failure on the next scan", async () => {
  stubS3Credentials();
  const key = "incoming/photos/retry.jpg";
  const objects = new Map<string, TestObject>([
    [
      key,
      {
        body: await readFile(fixture),
        etag: '"retry-v1"',
        lastModified: "2026-11-30T12:00:00.000Z",
      },
    ],
  ]);
  fakeS3 = await startFakeS3(objects, new Set([key]));
  await writeWatchConfig(fakeS3.endpoint);
  startService();

  await vi.waitFor(() => expect(fakeS3?.getCount()).toBe(2), { timeout: 8000 });
  await waitForArchived(1);

  expect(fakeS3.getKeys()).toEqual([key, key]);
  expect(objects.has(key)).toBe(true);
  expect(fakeS3.putCount()).toBe(0);
});
