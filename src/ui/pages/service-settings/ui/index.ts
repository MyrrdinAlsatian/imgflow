import type { ServiceOverview } from "../../../../application/service-overview.ts";
import { render } from "../../../shared/lib/render.ts";

/** Renders the current read-only service settings. */
export function serviceSettings(overview: ServiceOverview): string {
  return render("pages/service-settings/ui/service", { overview });
}
