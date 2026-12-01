import { readFile } from "node:fs/promises";
import { Edge } from "edge.js";
import type { JobDashboard } from "../../infrastructure/job-http.ts";
import { renderJobDashboard } from "../pages/job-dashboard/index.ts";

const contentTypes = new Map([
  ["/dashboard/assets/dashboard.css", "text/css; charset=utf-8"],
  ["/dashboard/assets/dashboard.js", "text/javascript; charset=utf-8"],
  ["/dashboard/assets/htmx.min.js", "text/javascript; charset=utf-8"],
]);

export function createJobDashboard(views: URL, assets: URL): JobDashboard {
  const edge = Edge.create({ cache: process.env.NODE_ENV === "production" });

  edge.mount(views);

  return {
    ...renderJobDashboard(edge),
    async asset(path) {
      const contentType = contentTypes.get(path);

      if (contentType === undefined) return undefined;

      const body = await readFile(new URL(path.slice("/dashboard/assets/".length), assets));

      return { contentType, body };
    },
  };
}
