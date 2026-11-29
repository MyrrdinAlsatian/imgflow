import type { ImageVariant, PipelineStep } from "./image-pipeline.ts";

type FramePort = Readonly<{ nodeId: string; port: "frame" }>;

type FilesPort = Readonly<{ nodeId: string; port: "files" }>;

export type FrameStep = Exclude<PipelineStep, { type: "export" }>;

export type ExportStep = Extract<PipelineStep, { type: "export" }>;

type NodeLocation = Readonly<{ id: string; stepIndex: number }>;

/** A typed node with dependencies on earlier nodes in a compiled v1 recipe. */
export type PipelineNode =
  | (NodeLocation & Readonly<{ type: "frame"; input: FramePort; step: FrameStep }>)
  | (NodeLocation & Readonly<{ type: "variant"; input: FramePort; variant: ImageVariant }>)
  | (NodeLocation & Readonly<{ type: "output"; inputs: readonly FilesPort[]; step: ExportStep }>);

/** Reserved node ID for the image opened by the renderer. */
export const sourceNodeId = "source";

/** Compiles a validated recipe to a topological order with a shared trunk and one branch per variant. */
export function compilePipelineGraph(steps: readonly PipelineStep[]): readonly PipelineNode[] {
  const nodes: PipelineNode[] = [];
  let input: FramePort = { nodeId: sourceNodeId, port: "frame" };

  for (const [index, step] of steps.entries()) {
    const stepIndex = index + 1;

    if (step.type !== "export") {
      const id = `step-${stepIndex}`;
      nodes.push({ type: "frame", id, stepIndex, input, step });
      input = { nodeId: id, port: "frame" };
      continue;
    }

    if (stepIndex !== steps.length || step.variants.length === 0) {
      throw new Error("Pipeline requires a single terminal export with at least one variant.");
    }

    const inputs: FilesPort[] = [];

    for (const [variantIndex, variant] of step.variants.entries()) {
      const id = `variant-${variantIndex + 1}`;
      nodes.push({ type: "variant", id, stepIndex, input, variant });
      inputs.push({ nodeId: id, port: "files" });
    }

    nodes.push({ type: "output", id: "output", stepIndex, inputs, step });

    return nodes;
  }

  throw new Error("Pipeline did not export any variants.");
}
