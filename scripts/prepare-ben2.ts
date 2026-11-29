/** @file Downloads and verifies the pinned BEN2 files for an offline model cache. */
import { resolve } from "node:path";
import { prepareModelFile } from "./prepare-model-file.ts";

const revision = "c552aa82688edce09f0ac9d2e31ad53d9d629010";
const repository = `https://huggingface.co/onnx-community/BEN2-ONNX/resolve/${revision}`;

const files = {
  "config.json": "a1955f3bbdd628a0ea0339ec14bc98ba7b09e1a35d267e4ab01e902d2489dfa5",
  "preprocessor_config.json": "447d9ccb2c4129ab0ca045fc293e7d79dbc45e293ac1e94818d865db77f65a54",
  "onnx/model_fp16.onnx": "dfdc25f421f32a0d1268e0f2ff2153d340e8f1d52d3dd16f5dc33c1ce85cedf1",
};

try {
  if (process.argv.length > 3 || process.argv[2] === "") {
    throw new Error("Usage: pnpm model:prepare [model-cache]");
  }

  const cache = resolve(process.argv[2] ?? "models");

  for (const [name, expected] of Object.entries(files)) {
    const path = resolve(cache, "ben2", name);

    await prepareModelFile(path, `${repository}/${name}`, expected);
    console.log(`Verified ${path}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
