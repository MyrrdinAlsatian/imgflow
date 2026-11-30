import { render } from "../../../shared/lib/render.ts";
import type { ComponentHtml } from "../../../shared/lib/render.ts";
import { sameOriginPath, validateProgress } from "../../../shared/lib/validation.ts";
import { badge } from "../../../shared/ui/index.ts";
import type { Status } from "../../../shared/ui/index.ts";

/** Renders a Kanban card with an explicit state and optional progress. */
export function kanbanCard(
  options: Readonly<{
    name: string;
    pipeline: string;
    details: string;
    state: Status;
    stateLabel: string;
    imagePath?: string;
    progress?: number;
  }>,
): ComponentHtml {
  validateProgress(options.progress);

  return render("entities/job/ui/kanban-card", {
    name: options.name,
    pipeline: options.pipeline,
    details: options.details,
    imagePath: options.imagePath === undefined ? undefined : sameOriginPath(options.imagePath),
    progress: options.progress,
    statusBadge: badge(options.state, options.stateLabel),
  });
}
