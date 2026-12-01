import type { JobMonitorMetrics } from "../../../../application/job-monitor.ts";
import { jobStatuses } from "../../../../domain/job.ts";
import type {
  DashboardFilters,
  DashboardJob,
  DashboardJobs,
  JobMonitorListItem,
} from "../../../../infrastructure/job-http.ts";

const numbers = new Intl.NumberFormat("en");

const dates = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

const date = (value: number | null) => (value === null ? "—" : dates.format(value) + " UTC");

const duration = (value: number | null) => (value === null ? "—" : numbers.format(value) + " ms");

const statusLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function listUrl(filters: DashboardFilters, limit: number, offset: number): string {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });

  if (filters.status !== null) query.set("status", filters.status);

  if (filters.pipelineId !== null) query.set("pipeline", filters.pipelineId);

  return "/dashboard/jobs?" + query.toString();
}

function detailUrl(id: string): string {
  return "/dashboard/jobs/" + encodeURIComponent(id) + "/details";
}

function jobView(job: JobMonitorListItem) {
  return {
    ...job,
    detailsUrl: detailUrl(job.jobId),
    pipelineLabel: job.pipelineId ?? "Unconfigured pipeline",
    statusLabel: statusLabel(job.status),
    updated: date(job.updatedAt),
    retryAt: job.retryAt === null ? null : date(job.retryAt),
    source: job.retryOf ? { id: job.retryOf, url: detailUrl(job.retryOf) } : null,
  };
}

function options(
  first: string,
  values: readonly string[],
  active: string | null,
  label: (value: string) => string,
) {
  return [
    { value: "", label: first },
    ...values.map((value) => ({ value, label: label(value) })),
  ].map((option) => ({ ...option, selected: option.value === (active ?? "") }));
}

export function jobsView(page: DashboardJobs, filters: DashboardFilters) {
  const { offset, limit, hasMore } = page;

  return {
    limit,
    jobs: page.jobs.map(jobView),
    statuses: options("All statuses", jobStatuses, filters.status, statusLabel),
    pipelines: options("All pipelines", page.pipelineIds, filters.pipelineId, (id) => id),
    refreshUrl: listUrl(filters, limit, offset),
    previous: { url: listUrl(filters, limit, Math.max(0, offset - limit)), disabled: offset === 0 },
    next: {
      url: listUrl(filters, limit, Math.min(1_000_000, offset + limit)),
      disabled: !hasMore || offset >= 1_000_000,
    },
    label: page.jobs.length === 0 ? "No jobs" : `${offset + 1}–${offset + page.jobs.length} jobs`,
  };
}

export function metricsView(metrics?: JobMonitorMetrics) {
  return {
    cards: [
      {
        icon: "images",
        label: "Jobs tracked",
        value: metrics ? numbers.format(metrics.totalJobs) : "—",
      },
      {
        icon: "activity",
        label: "Active jobs",
        value: metrics ? numbers.format(metrics.activeJobs) : "—",
      },
      {
        icon: "success",
        label: "Success rate",
        value: metrics?.successRatePercent == null ? "—" : metrics.successRatePercent + " %",
      },
      { icon: "timer", label: "Median render time", value: duration(metrics?.p50RenderMs ?? null) },
    ],
    counts: metrics
      ? jobStatuses.map((status) => ({
          status,
          label: statusLabel(status),
          total: numbers.format(metrics.byStatus[status]),
        }))
      : [],
  };
}

export function detailsView(job: DashboardJob) {
  return {
    job: jobView(job),
    retry: job.retryJobId ? { id: job.retryJobId, url: detailUrl(job.retryJobId) } : null,
    attempts: job.attemptHistory.map((attempt) => ({
      number: attempt.number,
      started: date(attempt.startedAt),
      finished: date(attempt.finishedAt),
      status: attempt.outcome ?? "running",
      statusLabel: statusLabel(attempt.outcome ?? "running"),
    })),
    nodes: job.nodeHistory.map((node) => ({
      ...node,
      step: node.stepIndex + 1,
      stateLabel: statusLabel(node.state),
      duration: duration(node.durationMs),
    })),
    outputs: job.outputs,
  };
}
