import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { InferenceSession, Tensor } from "onnxruntime-node";
import type { FaceDetector } from "../application/face-detector.ts";
import { faceDetectionSize } from "../domain/face-crop.ts";
import type { NormalizedFaceBounds } from "../domain/face-crop.ts";
import { ultraFaceModel } from "./ultraface-model.ts";

const candidateCount = 4420;

function outputData(tensor: Tensor | undefined, columns: number): Float32Array {
  if (
    !tensor ||
    tensor.dims.length !== 3 ||
    tensor.dims[0] !== 1 ||
    tensor.dims[1] !== candidateCount ||
    tensor.dims[2] !== columns ||
    !(tensor.data instanceof Float32Array)
  ) {
    throw new Error("UltraFace returned an unexpected tensor.");
  }

  return tensor.data;
}

function strongestFace(scores: Float32Array, boxes: Float32Array, threshold: number) {
  let best: NormalizedFaceBounds | undefined;
  let bestScore = -1;
  const clip = (value: number) => Math.min(1, Math.max(0, value));

  for (let index = 0; index < candidateCount; index++) {
    const score = scores[index * 2 + 1] ?? Number.NaN;

    if (!Number.isFinite(score) || score < threshold || score <= bestScore) continue;

    const offset = index * 4;
    const left = clip(boxes[offset] ?? Number.NaN);
    const top = clip(boxes[offset + 1] ?? Number.NaN);
    const right = clip(boxes[offset + 2] ?? Number.NaN);
    const bottom = clip(boxes[offset + 3] ?? Number.NaN);

    if (!(left < right && top < bottom)) continue;

    best = { left, top, right, bottom };
    bestScore = score;
  }

  return best;
}

/** Opens the pinned UltraFace RFB-320 model locally on ONNX Runtime's CPU backend. */
export async function openUltraFace(cache: string) {
  const path = join(cache, ultraFaceModel.path);

  const model = await readFile(path).catch((cause: Error) => {
    throw new Error(
      `UltraFace model file is unavailable: "${path}". Run pnpm model:prepare:ultraface with the configured cache path.`,
      { cause },
    );
  });

  if (createHash("sha256").update(model).digest("hex") !== ultraFaceModel.sha256) {
    throw new Error(`UltraFace model checksum does not match for "${path}".`);
  }

  const session = await InferenceSession.create(model, {
    executionProviders: ["cpu"],
    intraOpNumThreads: Math.min(4, availableParallelism()),
    interOpNumThreads: 1,
    logSeverityLevel: 3,
  });

  const [inputName] = session.inputNames;

  if (
    !inputName ||
    !session.outputNames.includes("scores") ||
    !session.outputNames.includes("boxes")
  ) {
    await session.release();
    throw new Error("UltraFace model inputs or outputs do not match the expected contract.");
  }

  const detect: FaceDetector = async ({ width, height, pixels }, threshold) => {
    const area = width * height;

    if (
      width !== faceDetectionSize.width ||
      height !== faceDetectionSize.height ||
      pixels.length !== 3 * area
    ) {
      throw new Error("UltraFace requires a 320 by 240 RGB frame.");
    }

    const rgb = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    const planar = new Float32Array(3 * area);

    for (let index = 0; index < area; index++) {
      planar[index] = (rgb.getUint8(3 * index) - 127) / 128;
      planar[area + index] = (rgb.getUint8(3 * index + 1) - 127) / 128;
      planar[2 * area + index] = (rgb.getUint8(3 * index + 2) - 127) / 128;
    }

    const input = new Tensor("float32", planar, [1, 3, height, width]);

    try {
      const { scores, boxes } = await session.run({ [inputName]: input });

      try {
        return strongestFace(outputData(scores, 2), outputData(boxes, 4), threshold);
      } finally {
        scores?.dispose();
        boxes?.dispose();
      }
    } finally {
      input.dispose();
    }
  };

  return { detect, close: () => session.release() };
}
