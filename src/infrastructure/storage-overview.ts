import { stat } from "node:fs/promises";
import type { Logger } from "pino";
import type { LocalStorageStatus, StorageProbe } from "../application/service-overview.ts";
import type { S3Input, S3InputTarget } from "./s3-input.ts";

/** Checks directory presence without claiming that read or write operations will succeed. */
export async function localStorageStatus(
  path: string,
  logger: Logger,
): Promise<LocalStorageStatus> {
  try {
    return (await stat(path)).isDirectory() ? "present" : "missing";
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return "missing";
    logger.warn({ err: error, path }, "Local storage inspection failed");

    return "unknown";
  }
}

/** Counts each object only once when configured prefixes overlap. */
export function distinctPrefixes(prefixes: readonly string[]): string[] {
  const result: string[] = [];

  for (const prefix of [...new Set(prefixes)].sort()) {
    if (!result.some((parent) => prefix.startsWith(parent))) result.push(prefix);
  }

  return result;
}

/** Measures readable S3 objects beneath the configured prefixes on explicit request. */
export async function probeS3(
  target: S3InputTarget,
  prefixes: readonly string[],
  shutdown: AbortSignal,
  logger: Logger,
  open?: (target: S3InputTarget) => S3Input,
): Promise<StorageProbe> {
  const selected = distinctPrefixes(prefixes);

  if (!selected.length) return { status: "unused", bytes: null };

  const signal = AbortSignal.any([shutdown, AbortSignal.timeout(60_000)]);
  let reader: S3Input | undefined;

  try {
    reader = open ? open(target) : (await import("./s3-input.ts")).openS3Input(target);
    let bytes = 0;

    for (const prefix of selected) {
      for await (const object of reader.list(prefix, signal)) {
        signal.throwIfAborted();
        bytes += object.size;

        if (!Number.isSafeInteger(bytes))
          throw new Error("S3 volume exceeds the safe integer range.");
      }

      signal.throwIfAborted();
    }

    return { status: "readable", bytes };
  } catch (error) {
    shutdown.throwIfAborted();
    logger.warn({ err: error, bucket: target.bucket }, "S3 storage inspection failed");

    return { status: "failed", bytes: null };
  } finally {
    reader?.close();
  }
}
