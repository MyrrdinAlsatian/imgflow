/** @file Downloads and verifies the pinned UltraFace model for offline use. */
import { resolve } from "node:path";
import { ultraFaceModel } from "../src/infrastructure/ultraface-model.ts";
import { prepareModelFile } from "./prepare-model-file.ts";

try {
  if (process.argv.length > 3 || process.argv[2] === "") {
    throw new Error("Usage: pnpm model:prepare:ultraface [model-cache]");
  }

  const path = resolve(process.argv[2] ?? "models", ultraFaceModel.path);

  await prepareModelFile(path, ultraFaceModel.url, ultraFaceModel.sha256);
  console.log(`Verified ${path}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
