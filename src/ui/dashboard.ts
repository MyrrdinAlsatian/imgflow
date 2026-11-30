import { readFile } from "node:fs/promises";
import type { Dashboard } from "../application/service-overview.ts";
import { jobDashboardHtml } from "./job-dashboard.ts";
import { serviceSettings } from "./pages/service-settings/ui/index.ts";
import { storageSettings } from "./pages/storage/ui/index.ts";

const assets = import.meta.url.endsWith(".ts")
  ? new URL("../../dist/ui/", import.meta.url)
  : new URL("./", import.meta.url);

/** Optional UI implementation injected at the application entry point. */
export const dashboard: Dashboard = {
  html: jobDashboardHtml,
  service: serviceSettings,
  storage: storageSettings,
  asset: (name) => readFile(new URL(name, assets)),
};
