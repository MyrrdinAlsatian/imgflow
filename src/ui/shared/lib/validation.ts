/** Accepts only an absolute path on the current origin. */
export function sameOriginPath(path: string): string {
  const hasControl = [...path].some((character) => {
    const code = character.codePointAt(0);

    return code !== undefined && (code < 32 || code === 127);
  });

  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || hasControl) {
    throw new Error("Component URLs must be same-origin absolute paths.");
  }

  return path;
}

/** Accepts only an element ID that can be used as an HTMX target. */
export function targetId(id: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id)) {
    throw new Error("HTMX targets must be simple element IDs.");
  }

  return id;
}

/** Validates the percentage displayed by a progress bar. */
export function validateProgress(value: number | undefined): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 100)) {
    throw new Error("Progress must be between 0 and 100.");
  }
}
