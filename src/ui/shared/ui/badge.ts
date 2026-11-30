import { render } from "../lib/render.ts";
import type { ComponentHtml } from "../lib/render.ts";

export type Status = "success" | "running" | "error";

/** Renders an accessible status badge. */
export function badge(variant: Status, label: string): ComponentHtml {
  const styles = {
    success: "border border-outline-variant bg-surface-variant text-primary",
    running: "border border-outline-variant bg-surface-container text-secondary",
    error: "border border-transparent bg-error-container text-on-error-container",
  } as const;

  const dots = { success: "bg-primary", running: "bg-secondary", error: "bg-error" } as const;

  return render("shared/ui/badge", { label, style: styles[variant], dot: dots[variant] });
}
