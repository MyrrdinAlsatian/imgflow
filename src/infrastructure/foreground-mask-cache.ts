import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import PQueue from "p-queue";
import type { Logger } from "pino";
import type { BackgroundRemover, RgbImage } from "../application/background-remover.ts";

/** Limits for persisted, reusable masks. */
export type MaskCacheLimits = Readonly<{ maxBytes: number; maxAgeSeconds: number }>;

const digestBytes = 32;
const maxEntries = 4096;
const maskName = /^[a-f0-9]{64}\.mask$/;
const stagingName = /^\.mask-[a-f0-9-]{36}\.tmp$/;

function keyFor(image: RgbImage, identity: string): string {
  return createHash("sha256")
    .update(JSON.stringify(["ben2-mask-v1", identity, image.width, image.height]))
    .update(image.pixels)
    .digest("hex");
}

function checksum(key: string, mask: Uint8Array): Buffer {
  return createHash("sha256").update(key).update(mask).digest();
}

async function entryStat(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;

    throw error;
  }
}

/**
 * Reuses persisted masks and coalesces simultaneous misses for the same inference input.
 * The cache directory is private to the watcher holding the state-directory lock.
 */
export function cacheBackgroundRemover(
  remove: BackgroundRemover,
  directory: string,
  identity: string,
  limits: MaskCacheLimits,
  logger: Pick<Logger, "warn">,
): BackgroundRemover {
  const disk = new PQueue({ concurrency: 1 });
  const pending = new Map<string, Promise<Uint8Array>>();
  const ageMs = limits.maxAgeSeconds * 1000;
  let prepared = false;

  async function load(key: string, length: number): Promise<Uint8Array | undefined> {
    const path = join(directory, `${key}.mask`);
    const stamp = await entryStat(path);

    if (!stamp?.isFile()) return undefined;

    if (stamp.size === length + digestBytes && stamp.mtimeMs > Date.now() - ageMs) {
      const record = await readFile(path);
      const mask = record.subarray(digestBytes);

      if (mask.length === length && record.subarray(0, digestBytes).equals(checksum(key, mask))) {
        return mask;
      }
    }

    await rm(path, { force: true });

    return undefined;
  }

  async function makeRoom(bytes: number, extraEntries: number): Promise<void> {
    const expiry = Date.now() - ageMs;
    const entries: { path: string; bytes: number; created: number }[] = [];
    let total = 0;

    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;

      const path = join(directory, entry.name);

      if (stagingName.test(entry.name)) {
        await rm(path, { force: true });
        continue;
      }

      if (!maskName.test(entry.name)) continue;

      const stamp = await entryStat(path);

      if (!stamp?.isFile()) continue;

      if (stamp.mtimeMs <= expiry) {
        await rm(path, { force: true });
        continue;
      }

      entries.push({ path, bytes: stamp.size, created: stamp.mtimeMs });
      total += stamp.size;
    }

    entries.sort((left, right) => left.created - right.created);
    let count = entries.length;

    for (const entry of entries) {
      if (total + bytes <= limits.maxBytes && count + extraEntries <= maxEntries) break;

      await rm(entry.path, { force: true });
      total -= entry.bytes;
      count--;
    }
  }

  async function prepareDirectory(): Promise<void> {
    if (prepared) return;

    await mkdir(directory, { recursive: true, mode: 0o700 });
    await makeRoom(0, 0);
    prepared = true;
  }

  async function store(key: string, mask: Uint8Array): Promise<void> {
    const record = Buffer.concat([checksum(key, mask), mask]);

    await prepareDirectory();
    await makeRoom(record.length, 1);
    const staged = join(directory, `.mask-${randomUUID()}.tmp`);

    try {
      await writeFile(staged, record, { flag: "wx", mode: 0o600 });
      await rename(staged, join(directory, `${key}.mask`));
    } finally {
      await rm(staged, { force: true });
    }
  }

  async function resolveMask(image: RgbImage, key: string, length: number): Promise<Uint8Array> {
    try {
      const cached = await disk.add(async () => {
        await prepareDirectory();

        return load(key, length);
      });

      if (cached) return cached;
    } catch (err) {
      logger.warn({ err }, "Could not read the BEN2 mask cache");
    }

    const mask = await remove(image);

    if (mask.length !== length)
      throw new Error("Background remover returned an invalid foreground mask.");

    try {
      await disk.add(() => store(key, mask));
    } catch (err) {
      logger.warn({ err }, "Could not write the BEN2 mask cache");
    }

    return mask;
  }

  return async (image) => {
    const length = image.width * image.height;

    if (length + digestBytes > limits.maxBytes) return remove(image);

    const key = keyFor(image, identity);
    let task = pending.get(key);

    if (!task) {
      task = resolveMask(image, key, length).finally(() => pending.delete(key));
      pending.set(key, task);
    }

    return Uint8Array.from(await task);
  };
}
