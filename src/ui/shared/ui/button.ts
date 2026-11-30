import { render } from "../lib/render.ts";
import type { ComponentHtml } from "../lib/render.ts";
import { sameOriginPath, targetId } from "../lib/validation.ts";

type Icon = "refresh" | "play" | "add" | "back";

type HtmxRequest = Readonly<{
  method: "get" | "post";
  path: string;
  target: string;
  swap: "innerHTML" | "outerHTML";
}>;

type ButtonOptions = Readonly<{
  label: string;
  disabled?: boolean;
  request?: HtmxRequest;
}> &
  (
    | Readonly<{ variant: "primary" | "secondary"; icon?: Icon }>
    | Readonly<{ variant: "icon"; icon: Icon }>
  );

/** Renders a button with an optional same-origin HTMX request. */
export function button(options: ButtonOptions): ComponentHtml {
  const styles = {
    primary: "border-primary bg-primary text-on-primary hover:bg-primary-container",
    secondary: "border-outline-variant bg-surface-lowest text-on-surface hover:bg-surface-low",
    icon: "h-9 w-9 border-outline-variant bg-surface-lowest text-on-surface-variant hover:bg-surface-low",
  } as const;

  const request =
    options.request === undefined
      ? undefined
      : {
          ...options.request,
          path: sameOriginPath(options.request.path),
          target: targetId(options.request.target),
        };

  return render("shared/ui/button", {
    ...options,
    disabled: options.disabled ?? false,
    icon: options.icon,
    request,
    style: styles[options.variant],
    spacing: options.variant === "icon" ? "" : "px-3.5 py-2",
  });
}
