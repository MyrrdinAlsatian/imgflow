/** Progress of one image within a sequential series pass, using one-based image ranks. */
export type SeriesItemProgress = Readonly<{
  image: number;
  status: "running" | "completed" | "failed";
}>;

export type SeriesItemObserver = (event: SeriesItemProgress) => Promise<void>;

/** Stages reported by the renderer and the final publication adapter. */
export type SeriesStep = "measure" | "render" | "contact-sheet" | "publish";

export type SeriesProgressEvent = Readonly<{ step: SeriesStep }> &
  (
    | Readonly<{ type: "start" }>
    | Readonly<{ type: "finish" }>
    | Readonly<{ type: "item"; item: SeriesItemProgress }>
    | Readonly<{
        type: "page";
        step: "contact-sheet";
        page: number;
        status: "running" | "completed";
      }>
  );

export type SeriesProgressObserver = (event: SeriesProgressEvent) => Promise<void>;
