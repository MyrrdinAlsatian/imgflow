import { render } from "../lib/render.ts";
import type { ComponentHtml } from "../lib/render.ts";

/** Renders a card from escaped text and component-renderer output. */
export function card(
  options: Readonly<{
    title: string;
    content: readonly ComponentHtml[];
  }>,
): ComponentHtml {
  return render("shared/ui/card", options);
}
