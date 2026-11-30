/** Current model and processing settings exposed to the optional administration UI. */
export type ServiceOverview = Readonly<{
  models: readonly Readonly<{ name: string; loaded: boolean }>[];
  concurrency: number;
  queued: number;
  running: number;
  inferenceConcurrency: number;
  maxRetries: number;
  modelCache: string;
  maskCache: Readonly<{ path: string; maxBytes: number; maxAgeSeconds: number }> | null;
}>;

/** Storage locations and folder routes configured at service startup. */
export type StorageOverview = Readonly<{
  routes: readonly Readonly<{
    pipeline: string;
    input: string;
    output: string;
    inputStatus: LocalStorageStatus;
    outputStatus: LocalStorageStatus;
    s3InputPrefix: string | null;
  }>[];
  source: S3Location | null;
  destination: S3Location | null;
}>;

export type LocalStorageStatus = "present" | "missing" | "unknown";

export type S3Location = Readonly<{
  bucket: string;
  region: string;
  endpoint: string | null;
  prefixes: readonly string[];
  result: StorageProbe;
}>;

export type StorageProbe =
  | Readonly<{ status: "unverified" | "unused" | "failed"; bytes: null }>
  | Readonly<{ status: "readable"; bytes: number }>;

/** Presentation port supplied by the UI entry point, absent in headless mode. */
export type Dashboard = Readonly<{
  html: string;
  service(overview: ServiceOverview): string;
  storage(overview: StorageOverview): string;
  asset(name: "components.css" | "htmx.min.js"): Promise<Uint8Array>;
}>;
