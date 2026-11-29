import { sourceNodeId } from "../domain/pipeline-graph.ts";
import type { ExportStep, FrameStep, PipelineNode } from "../domain/pipeline-graph.ts";
import { variantOutputName } from "../domain/image-pipeline.ts";
import type { ImageVariant } from "../domain/image-pipeline.ts";
import type { PipelineNodeObserver } from "./pipeline-node-event.ts";
import type { RenderedVariant } from "./process-watch-job.ts";

/** Operations the sequential executor delegates to the image adapter. */
export type GraphOperations<Frame> = Readonly<{
  transform(frame: Frame, step: FrameStep): Promise<Frame>;
  encode(frame: Frame, variant: ImageVariant): Promise<readonly RenderedVariant[]>;
  finish(files: readonly RenderedVariant[], step: ExportStep): Promise<readonly RenderedVariant[]>;
}>;

/** Runs a compiled graph in dependency order and releases frames after their last consumer. */
export async function executePipelineGraph<Frame extends object>(
  nodes: readonly PipelineNode[],
  source: Frame,
  operations: GraphOperations<Frame>,
  observeNode?: PipelineNodeObserver,
): Promise<readonly RenderedVariant[]> {
  const consumers = new Map<string, number>();
  const frames = new Map([[sourceNodeId, source]]);
  const outputs = new Map<string, readonly RenderedVariant[]>();

  for (const node of nodes) {

    if (node.type === "output") continue;

    const id = node.input.nodeId;
    consumers.set(id, (consumers.get(id) ?? 0) + 1);
  }

  try {
    
    for (const [position, node] of nodes.entries()) {
      const type = node.type === "frame" ? node.step.type : "export";

      const location = {
        nodeId: node.id,
        position,
        stepIndex: node.stepIndex,
        operation: node.type === "variant" ? "encode" : type,
      };


      const details =
        node.type === "variant"
          ? { ...location, variant: variantOutputName(node.variant) }
          : location;

      observeNode?.({ ...details, state: "running" });

      try {

        if (node.type === "output") {
          const rendered = node.inputs.flatMap(({ nodeId }) => {
            const files = outputs.get(nodeId);

            if (!files) throw new Error(`Missing files from node "${nodeId}".`);

            return files;
          });

          const files = await operations.finish(rendered, node.step);
          observeNode?.({ ...details, state: "succeeded" });

          return files;
        }

        const id = node.input.nodeId;
        const frame = frames.get(id);

        if (!frame) throw new Error(`Missing frame from node "${id}".`);

        if (node.type === "frame") {
          frames.set(node.id, await operations.transform(frame, node.step));
        } else {
          outputs.set(node.id, await operations.encode(frame, node.variant));
        }

        const remaining = (consumers.get(id) ?? 0) - 1;

        if (remaining === 0) frames.delete(id);
        else consumers.set(id, remaining);

        observeNode?.({ ...details, state: "succeeded" });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        observeNode?.({ ...details, state: "failed", error: message });

        throw new Error(`Step ${node.stepIndex} (${type}) failed: ${message}`, { cause: error });
      }
    }
  } finally {
    frames.clear();
    outputs.clear();
  }

  throw new Error("Pipeline did not export any variants.");
}
