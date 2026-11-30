import type { JobOutcome, JobStatus } from "../domain/job.ts";

export type JobMonitorFilter = Readonly<{
  limit: number;
  offset: number;
  status: JobStatus | null;
  scope: string | null;
}>;

export type JobMonitorSummary = Readonly<{
  id: string;
  name: string;
  scope: string;
  status: JobStatus;
  attempts: number;
  retryAt: number | null;
  createdAt: number;
  updatedAt: number;
  retryOf: string | null;
}>;

export type JobMonitorAttempt = Readonly<{
  number: number;
  startedAt: number;
  finishedAt: number | null;
  outcome: JobOutcome | null;
}>;

export type JobMonitorNode = Readonly<{
  attempt: number;
  nodeId: string;
  stepIndex: number;
  operation: string;
  variant: string | null;
  state: "running" | "succeeded" | "failed" | "interrupted";
  startedAt: number;
  finishedAt: number | null;
  durationMs: number | null;
}>;

export type JobMonitorDetails = JobMonitorSummary &
  Readonly<{
    retryJobId: string | null;
    attemptHistory: readonly JobMonitorAttempt[];
    nodeHistory: readonly JobMonitorNode[];
  }>;

export type JobMonitorMetrics = Readonly<{
  totalJobs: number;
  activeJobs: number;
  completedJobs: number;
  failedJobs: number;
  successRatePercent: number | null;
  p50RenderMs: number | null;
  byStatus: Readonly<Record<JobStatus, number>>;
}>;

export type JobMonitor = Readonly<{
  list(filter: JobMonitorFilter): Promise<readonly JobMonitorSummary[]>;
  inspect(id: string): Promise<JobMonitorDetails | undefined>;
  metrics(): Promise<JobMonitorMetrics>;
}>;
