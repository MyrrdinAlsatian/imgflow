import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm, rmdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";

/** Checks the file on disk against the expected SHA-256 digest. */
async function verify(path: string, expected: string): Promise<void> {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(path)) hash.update(chunk);

  if (hash.digest("hex") !== expected) {
    throw new Error(`SHA-256 mismatch for "${path}".`);
  }
}

/** Verifies a cached file, or downloads and verifies it before publishing it in the cache. */
export async function prepareModelFile(path: string, url: string, expected: string): Promise<void> {
  const existing = await stat(path).catch((error: Error) => {
    if ("code" in error && error.code === "ENOENT") return undefined;

    throw error;
  });

  if (existing) {
    if (!existing.isFile()) throw new Error(`Expected a file at "${path}".`);

    await verify(path, expected);

    return;
  }

  const destination = dirname(path);

  await mkdir(destination, { recursive: true });
  const staging = await mkdtemp(join(destination, ".model-"));
  const temporary = join(staging, "download");

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });

    if (!response.ok || !response.body) {
      throw new Error(`Could not download "${path}" (HTTP ${response.status}).`);
    }

    await pipeline(response.body, createWriteStream(temporary, { flags: "wx" }));
    await verify(temporary, expected);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
    await rmdir(staging);
  }
}
