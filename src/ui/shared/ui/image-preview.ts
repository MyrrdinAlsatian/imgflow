import { render } from "../lib/render.ts";
import type { ComponentHtml } from "../lib/render.ts";
import { sameOriginPath } from "../lib/validation.ts";

/** Renders one side of an image comparison. */
export function imagePreview(
  options: Readonly<{
    state: "before" | "after";
    title: string;
    details: string;
    imagePath: string;
    alt: string;
  }>,
): ComponentHtml {
  return render("shared/ui/image-preview", {
    title: options.title,
    details: options.details,
    alt: options.alt,
    imagePath: sameOriginPath(options.imagePath),
    border: options.state === "after" ? "border-primary" : "border-outline-variant",
  });
}
