export type SeriesInput = Readonly<{ source: string; path: string }>;

export type SeriesItem = Readonly<{ source: string }> &
  (Readonly<{ status: "completed"; file: string }> | Readonly<{ status: "failed"; error: string }>);

/** Encodes one source. Errors here affect only that item in the series. */
export type SeriesEncoder = (path: string) => Promise<Uint8Array>;

/**
 * Processes images in the declared order with one encoder active at a time.
 * A storage failure or interruption aborts publication of the whole series.
 */
export async function normalizeSeries(
  inputs: readonly SeriesInput[],
  encode: SeriesEncoder,
  store: (file: string, data: Uint8Array) => Promise<void>,
  signal: AbortSignal,
  reportError: (error: Error) => string = (error) => error.message,
): Promise<readonly SeriesItem[]> {
  const items: SeriesItem[] = [];
  const digits = Math.max(4, String(inputs.length).length);

  for (const [index, { source, path }] of inputs.entries()) {
    signal.throwIfAborted();
    let data: Uint8Array;

    try {
      data = await encode(path);
    } catch (error) {
      signal.throwIfAborted();
      items.push({
        source,
        status: "failed",
        error: reportError(error instanceof Error ? error : new Error(String(error))),
      });
      continue;
    }

    signal.throwIfAborted();
    const file = `${String(index + 1).padStart(digits, "0")}.webp`;
    await store(file, data);
    items.push({ source, status: "completed", file });
  }

  return items;
}
