import { render } from "../../../shared/lib/render.ts";
import type { ComponentHtml } from "../../../shared/lib/render.ts";
import { validateProgress } from "../../../shared/lib/validation.ts";
import { badge } from "../../../shared/ui/index.ts";
import type { Status } from "../../../shared/ui/index.ts";

/** Renders a job summary with an explicit state and optional actions. */
export function jobRow(
  options: Readonly<{
    name: string;
    id: string;
    details: string;
    state: Status;
    stateLabel: string;
    progress?: number;
    actions?: readonly ComponentHtml[];
  }>,
): ComponentHtml {
  validateProgress(options.progress);

  return render("entities/job/ui/job-row", {
    name: options.name,
    id: options.id,
    details: options.details,
    progress: options.progress,
    actions: options.actions ?? [],
    statusBadge: badge(options.state, options.stateLabel),
  });
}
