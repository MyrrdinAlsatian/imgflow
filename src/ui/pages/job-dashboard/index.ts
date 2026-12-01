import type { Edge } from "edge.js";
import type { JobDashboard } from "../../../infrastructure/job-http.ts";
import { detailsView, jobsView, metricsView } from "./model/view-data.ts";

const views = "pages/job-dashboard/ui/";

export function renderJobDashboard(edge: Edge): Omit<JobDashboard, "asset"> {
  return {
    page: () => edge.render(views + "page", metricsView()),
    jobs: (page, filters) => edge.render(views + "jobs", jobsView(page, filters)),
    details: (job) => edge.render(views + "details", detailsView(job)),
    metrics: (metrics) => edge.render(views + "metrics", metricsView(metrics)),
  };
}
