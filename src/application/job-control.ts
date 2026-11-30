export type JobRetryResult = Readonly<{
  id: string;
  retryOf: string;
  queued: boolean;
}>;

export type JobControl = Readonly<{
  retry(id: string): Promise<JobRetryResult>;
}>;

export type JobRetryErrorCode =
  | "not_found"
  | "not_failed"
  | "layout_changed"
  | "missing_original"
  | "invalid_record";

export class JobRetryError extends Error {
  readonly code: JobRetryErrorCode;

  constructor(code: JobRetryErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
