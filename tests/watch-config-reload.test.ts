import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { configRevision, reloadWatchConfig } from "../src/infrastructure/watch-config-reload.ts";

test("reports invalid revisions and discards a candidate superseded during preparation", async () => {
  const root = await mkdtemp(join(tmpdir(), "pixelflow-reload-"));
  const file = join(root, "pixelflow.yaml");
  const replacement = join(root, "pixelflow.tmp");
  const stop = new AbortController();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const logger = { info: vi.fn(), warn: vi.fn() };
  const apply = vi.fn();
  let monitor: Promise<void> | undefined;

  try {
    await writeFile(file, "initial");
    monitor = reloadWatchConfig(
      file,
      await configRevision(file),
      async () => {
        const value = await readFile(file, "utf8");

        if (value === "invalid") throw new Error("Invalid candidate");

        if (value === "slow") {
          started.resolve();
          await release.promise;
        }

        return () => apply(value);
      },
      logger,
      stop.signal,
    );

    await writeFile(file, "invalid");
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(apply).not.toHaveBeenCalled();

    await writeFile(file, "slow");
    await started.promise;
    await writeFile(replacement, "latest");
    await rename(replacement, file);
    release.resolve();

    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith("latest"), { timeout: 3000 });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  } finally {
    stop.abort();
    release.resolve();
    await monitor;
    await rm(root, { recursive: true, force: true });
  }
}, 10_000);
