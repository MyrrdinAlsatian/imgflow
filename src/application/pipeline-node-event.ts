type NodeLocation = Readonly<{
  nodeId: string;
  position: number;
  stepIndex: number;
  operation: string;
  variant?: string;
}>;

/** Lifecycle notification for a node within one render attempt. */
export type PipelineNodeEvent = NodeLocation &
  (Readonly<{ state: "running" | "succeeded" }> | Readonly<{ state: "failed"; error: string }>);

/** Observer supplied by the caller that owns the render attempt. */
export type PipelineNodeObserver = (event: PipelineNodeEvent) => void;
