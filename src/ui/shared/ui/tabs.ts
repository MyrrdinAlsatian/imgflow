import { render } from "../lib/render.ts";
import type { ComponentHtml } from "../lib/render.ts";
import { sameOriginPath, targetId } from "../lib/validation.ts";

/** Renders navigation links, optionally enhanced with HTMX. */
export function tabs(
  options: Readonly<{
    label: string;
    items: readonly Readonly<{ label: string; href: string; current: boolean }>[];
    target?: string;
  }>,
): ComponentHtml {
  if (options.items.filter((item) => item.current).length !== 1) {
    throw new Error("Navigation must have exactly one current item.");
  }

  const target = options.target === undefined ? undefined : targetId(options.target);

  const items = options.items.map((item) => ({
    ...item,
    href: sameOriginPath(item.href),
    style: item.current
      ? "border-primary bg-surface-lowest text-on-surface"
      : "border-outline-variant bg-surface-low text-on-surface-variant hover:text-on-surface",
  }));

  return render("shared/ui/tabs", { label: options.label, target, items });
}
