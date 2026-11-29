import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, rename, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Readable } from "node:stream";
import { setTimeout } from "node:timers/promises";
import type { Logger } from "pino";
import * as v from "valibot";
import { readFileStamp } from "./watch-files.ts";

export type ArtifactRef = Readonly<{ kind: "jobs" | "batches"; id: string }>;

export type ArtifactRoot = Readonly<{ kind: ArtifactRef["kind"]; directory: string }>;

export type ArchivedObject = Readonly<{ body: Readable; length: number | undefined }>;

/** Object operations used by the durable local outbox and the remote download adapter. */
export type ArtifactArchive = Readonly<{
  put(
    key: string,
    body: string | Readable,
    length: number,
    type: string,
    signal: AbortSignal,
  ): Promise<void>;
  get(key: string, signal: AbortSignal): Promise<ArchivedObject | undefined>;
}>;

export type ArtifactTarget = Readonly<{
  bucket: string;
  region: string;
  prefix: string;
  endpoint?: string | undefined;
  forcePathStyle?: boolean | undefined;
  conditionalWrites?: boolean | undefined;
}>;

const pending = ".pixelflow-s3-pending.json";
const published = ".pixelflow-s3-complete.json";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const filename = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_@.-]{0,127}$/i));
const files = v.pipe(v.array(filename), v.minLength(1));
const committedSchema = v.strictObject({ version: v.literal(1), files });
const pendingSchema = v.strictObject({ destination: v.string(), files });
const scanMs = 2000;
const remoteIndexLimit = 1024 * 1024;

const contentTypes = new Map([
  [".jpg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".avif", "image/avif"],
  [".srcset", "text/plain; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
]);

/** Media type of an exported artifact, shared by HTTP and object storage. */
export function artifactContentType(name: string): string {
  return contentTypes.get(extname(name)) ?? "application/octet-stream";
}

function missing(error: Error): boolean {
  return "code" in error && error.code === "ENOENT";
}

async function directories(root: string) {
  try {
    return (await readdir(root, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory() && uuid.test(entry.name),
    );
  } catch (error) {
    if (error instanceof Error && missing(error)) return [];
    throw error;
  }
}

/** Persists upload intent inside the locally staged lot and retries pending work independently of rendering. */
export function createArtifactMirror(archive: ArtifactArchive, target: ArtifactTarget) {
  // Keep the destination of publications queued before custom endpoints defaulted to path style.
  const destination = createHash("sha256")
    .update(
      JSON.stringify([
        target.bucket,
        target.region,
        target.prefix,
        target.endpoint,
        target.forcePathStyle ?? false,
      ]),
    )
    .digest("hex");

  const base = ({ kind, id }: ArtifactRef) => [target.prefix, kind, id].filter(Boolean).join("/");
  const index = (ref: ArtifactRef) => `${base(ref)}/_publication.json`;
  const asset = (ref: ArtifactRef, name: string) => `${base(ref)}/files/${name}`;

  async function list(ref: ArtifactRef, signal: AbortSignal): Promise<string[]> {
    const result = await archive.get(index(ref), signal);

    if (!result) return [];

    const chunks: Buffer[] = [];
    let bytes = 0;

    for await (const chunk of result.body) {
      if (!Buffer.isBuffer(chunk)) throw new Error("Expected a binary publication index.");
      bytes += chunk.length;

      if (bytes > remoteIndexLimit) throw new Error("The remote publication index is too large.");
      chunks.push(chunk);
    }

    const value: unknown = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));

    return v.parse(committedSchema, value).files;
  }

  async function replicate(ref: ArtifactRef, directory: string, signal: AbortSignal) {
    const marker = join(directory, pending);

    if (!(await readFileStamp(marker))) return;
    const value: unknown = JSON.parse(await readFile(marker, "utf8"));
    const plan = v.parse(pendingSchema, value);

    if (plan.destination !== destination) {
      throw new Error("The queued lot belongs to a different S3 destination.");
    }

    const committed = await list(ref, signal);

    if (committed.length && JSON.stringify(committed) !== JSON.stringify(plan.files)) {
      throw new Error("The remote publication index disagrees with the queued lot.");
    }

    if (!committed.length) {
      const ordered = plan.files.toSorted(
        (left, right) => Number(left === "manifest.json") - Number(right === "manifest.json"),
      );

      for (const name of ordered) {
        signal.throwIfAborted();
        const path = join(directory, name);
        const stamp = await readFileStamp(path);

        if (!stamp) throw new Error(`The local artifact "${name}" is unavailable.`);
        const body = createReadStream(path);

        try {
          await archive.put(
            asset(ref, name),
            body,
            Number(stamp.size),
            artifactContentType(name),
            signal,
          );
        } finally {
          body.destroy();
        }
      }

      const manifest = JSON.stringify({ version: 1, files: plan.files });
      await archive.put(
        index(ref),
        manifest,
        Buffer.byteLength(manifest),
        "application/json",
        signal,
      );
    }

    await rename(marker, join(directory, published));
  }

  return {
    /** Writes the marker before the local atomically published directory becomes visible. */
    async stage(directory: string, names: readonly string[]) {
      const plan = v.parse(pendingSchema, { destination, files: [...new Set(names)].sort() });
      const data = JSON.stringify(plan);

      if (Buffer.byteLength(data) > remoteIndexLimit)
        throw new Error("The S3 publication index exceeds its size limit.");
      await writeFile(join(directory, pending), data, { flag: "wx", flush: true });
    },
    list,
    /** Reads only files named by a committed remote publication. */
    async open(ref: ArtifactRef, name: string, signal: AbortSignal) {
      if (!(await list(ref, signal)).includes(name)) return undefined;

      return archive.get(asset(ref, name), signal);
    },
    /** Takes a single pass over local lots, including those published before this process started. */
    async scan(roots: readonly ArtifactRoot[], logger: Logger, signal: AbortSignal) {
      for (const root of roots) {
        for (const entry of await directories(root.directory)) {
          if (signal.aborted) return;
          const path = join(root.directory, entry.name);
          const directory = root.kind === "batches" ? join(path, "output") : path;
          const ref = { kind: root.kind, id: entry.name };

          try {
            await replicate(ref, directory, signal);
          } catch (err) {
            if (!signal.aborted) logger.warn({ ref, err }, "S3 publication remains pending");
          }
        }
      }
    },
  };
}

export type ArtifactMirror = ReturnType<typeof createArtifactMirror>;

/** Schedules serial replication passes until the watch service stops. */
export async function runArtifactMirror(
  mirror: ArtifactMirror,
  roots: readonly ArtifactRoot[],
  logger: Logger,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    try {
      await mirror.scan(roots, logger, signal);
    } catch (err) {
      if (!signal.aborted) logger.warn({ err }, "Could not scan pending S3 publications");
    }

    try {
      await setTimeout(scanMs, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
