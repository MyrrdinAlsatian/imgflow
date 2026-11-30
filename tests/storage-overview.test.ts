import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pino from "pino";
import { afterEach, expect, test, vi } from "vitest";
import { distinctPrefixes, localStorageStatus, probeS3 } from "../src/infrastructure/storage-overview.ts";

afterEach(() => vi.unstubAllEnvs());

test("reports whether a local storage directory exists", async () => {
  const logger = pino({ level: "silent" });
  expect(await localStorageStatus(process.cwd(), logger)).toBe("present");
  expect(await localStorageStatus(join(tmpdir(), randomUUID()), logger)).toBe("missing");
  expect(await localStorageStatus(fileURLToPath(import.meta.url), logger)).toBe("missing");
});

test("deduplicates overlapping prefixes without merging unrelated paths", () => {
  expect(distinctPrefixes(["photos/2025/", "photos/", "other/", "photos/"])).toEqual([
    "other/",
    "photos/",
  ]);
  expect(distinctPrefixes(["photos/", ""])).toEqual([""]);
});

test("counts all pages of each distinct prefix and reports access failures", async () => {
  vi.stubEnv("AWS_ACCESS_KEY_ID", "test");
  vi.stubEnv("AWS_SECRET_ACCESS_KEY", "test");
  const requests: string[] = [];
  let deny = false;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const prefix = url.searchParams.get("prefix") ?? "";
    const continuation = url.searchParams.get("continuation-token");
    requests.push(`${prefix}:${continuation ?? ""}`);

    if (deny) {
      response.writeHead(403, { "Content-Type": "application/xml" });
      response.end("<Error><Code>AccessDenied</Code><Message>Private details</Message></Error>");

      return;
    }

    const isFirstPage = prefix === "photos/" && !continuation;
    const size = isFirstPage ? 7 : prefix === "photos/" ? 11 : 3;
    response.writeHead(200, { "Content-Type": "application/xml" });
    response.end(`<?xml version="1.0"?>
      <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <IsTruncated>${isFirstPage}</IsTruncated>
        ${isFirstPage ? "<NextContinuationToken>next</NextContinuationToken>" : ""}
        <Contents><Key>${prefix}file</Key><LastModified>2025-01-01T00:00:00.000Z</LastModified><Size>${size}</Size></Contents>
      </ListBucketResult>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP address.");
  const target = {
    bucket: "test-bucket",
    region: "us-east-1",
    endpoint: `http://127.0.0.1:${address.port}`,
    forcePathStyle: true,
  };
  const logger = pino({ level: "silent" });
  const signal = new AbortController().signal;

  try {
    expect(await probeS3(target, ["photos/2025/", "photos/", "other/"], signal, logger)).toEqual({
      status: "readable",
      bytes: 21,
    });
    expect(requests).toEqual(["other/:", "photos/:", "photos/:next"]);

    deny = true;
    expect(await probeS3(target, ["photos/"], signal, logger)).toEqual({
      status: "failed",
      bytes: null,
    });
    const count = requests.length;
    expect(await probeS3(target, [], signal, logger)).toEqual({ status: "unused", bytes: null });
    expect(requests).toHaveLength(count);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("never reports a partial volume after cancellation", async () => {
  const shutdown = new AbortController();
  const logger = pino({ level: "silent" });
  const close = vi.fn();
  const open = () => ({
    async *list() {
      shutdown.abort();
      yield { key: "photos/file", size: 7, lastModified: new Date() };
    },
    get: async () => undefined,
    close,
  });

  await expect(probeS3({ bucket: "test", region: "us-east-1" }, ["photos/"], shutdown.signal, logger, open)).rejects.toThrow();
  expect(close).toHaveBeenCalledOnce();
});
