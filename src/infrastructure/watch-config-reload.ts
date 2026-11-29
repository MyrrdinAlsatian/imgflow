import { stat } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { setTimeout } from "node:timers/promises";
import type { Logger } from "pino";
import { fileSignature } from "./watch-files.ts";

const pollMs = 250;
const settleMs = 500;

/** Tracks replacements and in-place writes, including writes that preserve the file size. */
export async function configRevision(path: string): Promise<string> {
  return fileSignature(await stat(path, { bigint: true }));
}

/**
 * Waits for a stable revision before preparing a candidate. Serializes preparations and applies
 * a candidate only while the file still names the same revision.
 */
export async function reloadWatchConfig(
  path: string,
  initialRevision: string | undefined,
  prepare: () => Promise<() => void>,
  logger: Pick<Logger, "info" | "warn">,
  signal: AbortSignal,
): Promise<void> {
  let attempted = initialRevision;
  let observed: Readonly<{ revision: string; since: number }> | undefined;
  let readFailed = false;

  async function readRevision() {
    try {
      const revision = await configRevision(path);
      readFailed = false;

      return revision;
    } catch (err) {
      if (!readFailed && !signal.aborted) {
        logger.warn(
          { path, err },
          "Could not read watch configuration; keeping the active recipes",
        );
      }

      readFailed = true;

      return undefined;
    }
  }

  while (!signal.aborted) {
    try {
      await setTimeout(pollMs, undefined, { signal });
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }

    const revision = await readRevision();

    if (!revision || revision === attempted) {
      observed = undefined;
      continue;
    }

    const now = performance.now();

    if (observed?.revision !== revision) {
      observed = { revision, since: now };
      continue;
    }

    if (now - observed.since < settleMs) continue;

    try {
      const apply = await prepare();

      if (signal.aborted) return;

      if ((await readRevision()) !== revision || signal.aborted) continue;

      apply();
      attempted = revision;
      logger.info({ path }, "Watch configuration reloaded");
    } catch (err) {
      if (signal.aborted) return;

      if ((await readRevision()) !== revision || signal.aborted) continue;

      attempted = revision;
      logger.warn({ path, err }, "Watch configuration rejected; keeping the active recipes");
    }
  }
}
