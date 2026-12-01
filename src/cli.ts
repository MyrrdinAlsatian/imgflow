/** @file CLI entry point for one-shot conversion and watch folder lifecycle management. */

import { extname } from "node:path";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { processImage } from "./application/process-image.ts";
import { validateWebpSettings } from "./domain/image.ts";
import type { JobDashboard } from "./infrastructure/job-http.ts";

const webpOptions =
  "[--width 1600] [--height 1600] [--quality 85] [--remove-background [--model-cache models]]";

const usage = [
  "Usage:",
  `  pixelflow process <input> <output.webp> ${webpOptions}`,
  `  pixelflow watch [data-directory] ${webpOptions} [--stability-ms 2000]`,
  "  pixelflow watch --config <pipelines.yaml>",
  "  pixelflow batch normalize <series.yaml>",
  "  pixelflow batch align <catalog.yaml>",
  "  pixelflow admin --help",
].join("\n");

/**
 * Composes the WebP converter for one CLI invocation.
 *
 * @param cache - Model cache directory, or undefined to use the original alpha.
 * @returns The converter and, when BEN2 is loaded, a disposal callback to await after the final job.
 * @throws If a native adapter or the requested local model cannot be loaded.
 */
async function openConverter(cache: string | undefined) {
  const { convertWithSharp, createSharpWebpConverter } =
    await import("./infrastructure/sharp-webp.ts");

  if (cache === undefined) return { convert: convertWithSharp };

  const { openBen2 } = await import("./infrastructure/ben2.ts");
  const ben2 = await openBen2(cache);

  return { convert: createSharpWebpConverter(ben2.remove), close: ben2.close };
}

/** Parses the optional model-cache CLI value into a non-empty directory path. */
function parseModelCache(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;

  if (value.length === 0) {
    throw new Error("--model-cache requires a directory and --remove-background.");
  }

  return value;
}

/** Parses the optional configured-watch path from CLI input. */
function parseConfigFile(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;

  if (value.length === 0) {
    throw new Error("Usage: pixelflow watch --config <pipelines.yaml>");
  }

  return value;
}

/** Sends SIGINT and SIGTERM to the command's shared shutdown signal. */
async function withShutdown(run: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  try {
    await run(controller.signal);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

/** Runs one command with the optional built-in HTTP dashboard. */
export async function runCli(dashboard?: JobDashboard): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  try {
    if (command === undefined) {
      console.log("PixelFlow foundation is ready.");
    } else if (command === "--help") {
      console.log(usage);
    } else if (command === "admin") {
      const { runAdmin } = await import("./admin.ts");
      await runAdmin(args);
    } else if (command === "batch") {
      const batchUsage = [
        "Usage:",
        "  pixelflow batch normalize <series.yaml>",
        "  pixelflow batch align <catalog.yaml>",
      ].join("\n");

      const [action, file] = args;

      if (action === "--help" && args.length === 1) {
        console.log(batchUsage);
      } else {
        if ((action !== "normalize" && action !== "align") || !file || args.length !== 2) {
          throw new Error(batchUsage);
        }

        const { runSeriesCommand } = await import("./infrastructure/series-command.ts");
        await withShutdown(async (signal) => {
          const result = await runSeriesCommand(file, signal, action);
          console.log(JSON.stringify(result));

          if (result.failed) process.exitCode = 1;
        });
      }
    } else if (command === "process" || command === "watch") {
      const options: ParseArgsOptionsConfig = {
        width: { type: "string", default: "1600" },
        height: { type: "string", default: "1600" },
        quality: { type: "string", default: "85" },
        "remove-background": { type: "boolean" },
        "model-cache": { type: "string" },
      };

      if (command === "watch") {
        Object.assign(options, {
          "stability-ms": { type: "string", default: "2000" },
          config: { type: "string" },
        });
      }

      const { values, positionals, tokens } = parseArgs({
        args,
        allowPositionals: true,
        tokens: true,
        options,
      });

      // SAFETY: The "config" option is declared with type "string", so parseArgs only supplies a string or undefined for this value.
      const file = parseConfigFile(values.config as string | undefined);

      if (file !== undefined) {
        if (
          positionals.length ||
          tokens.some((token) => token.kind === "option" && token.name !== "config")
        ) {
          throw new Error("Usage: pixelflow watch --config <pipelines.yaml>");
        }

        const { runConfiguredWatch } = await import("./infrastructure/configured-watch.ts");
        await withShutdown((signal) => runConfiguredWatch(file, signal, dashboard));
      } else {
        const settings = {
          width: Number(values.width),
          height: Number(values.height),
          quality: Number(values.quality),
        };

        // SAFETY: The "model-cache" option is declared with type "string", so parseArgs only supplies a string or undefined for this value.
        const cache = parseModelCache(values["model-cache"] as string | undefined);

        if (cache !== undefined && !values["remove-background"]) {
          throw new Error("--model-cache requires a directory and --remove-background.");
        }

        const ben2Cache = values["remove-background"] ? (cache ?? "models") : undefined;

        if (command === "process") {
          const [inputPath, outputPath] = positionals;

          if (!inputPath || !outputPath || positionals.length !== 2) throw new Error(usage);

          if (extname(outputPath).toLowerCase() !== ".webp") {
            throw new Error("Output path must end in .webp.");
          }

          validateWebpSettings(settings);
          const { convert, close } = await openConverter(ben2Cache);

          try {
            const { width, height } = await processImage(
              { ...settings, inputPath, outputPath },
              convert,
            );

            console.log(`Wrote "${outputPath}" (${width}x${height}).`);
          } finally {
            await close?.();
          }
        } else {
          if (positionals.length > 1 || positionals[0] === "") throw new Error(usage);
          const stabilityMs = Number(values["stability-ms"]);

          if (!Number.isInteger(stabilityMs) || stabilityMs < 1 || stabilityMs > 2_147_483_647) {
            throw new Error("stability-ms must be an integer from 1 to 2147483647.");
          }

          validateWebpSettings(settings);

          await withShutdown(async (signal) => {
            const [{ default: pino }, { runWatchFolder }] = await Promise.all([
              import("pino"),
              import("./infrastructure/watch-folder.ts"),
            ]);

            const logger = pino();
            const { convert, close } = await openConverter(ben2Cache);

            try {
              await runWatchFolder(
                { ...settings, root: positionals[0] ?? "data", stabilityMs },
                convert,
                logger,
                signal,
              );
            } finally {
              await close?.();
            }
          });
        }
      }
    } else {
      throw new Error(`Unknown command "${command}". ${usage}`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
