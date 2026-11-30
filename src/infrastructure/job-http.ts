import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import PQueue from "p-queue";
import type { Logger } from "pino";
import { artifactContentType } from "./artifact-mirror.ts";
import type { ArchivedObject, ArtifactMirror, ArtifactRef } from "./artifact-mirror.ts";
import {
  contactSheetFileName,
  contactSheetLimits,
  contactSheetPageCount,
} from "../domain/contact-sheet.ts";
import { exportManifestName } from "../domain/image-pipeline.ts";
import { jobStatuses } from "../domain/job.ts";
import type { JobRecord } from "../domain/job.ts";
import type { JobStatus } from "../domain/job.ts";
import type {
  JobMonitor,
  JobMonitorDetails,
  JobMonitorMetrics,
  JobMonitorSummary,
} from "../application/job-monitor.ts";
import { JobRetryError } from "../application/job-control.ts";
import type { JobControl } from "../application/job-control.ts";
import type {
  Dashboard,
  ServiceOverview,
  StorageOverview,
} from "../application/service-overview.ts";
import {
  isBatchOutput,
  maxBatchEnvelopeBytes,
  maxBatchImages,
  parseBatchOptions,
} from "./batch-jobs.ts";
import type { openBatchJobs } from "./batch-jobs.ts";
import type { BatchProgress } from "./batch-progress.ts";
import {
  httpRecipeCapabilities,
  JobOptionsError,
  maxInlinePixels,
  maxJobOptionsBytes,
} from "./http-job-recipe.ts";
import type { JobRecipeSelection } from "./http-job-recipe.ts";
import {
  maxMultipartEnvelopeBytes,
  multipartOverhead,
  readJobMultipart,
  readMultipartForm,
  readMultipartOptions,
} from "./job-multipart.ts";
import { validateImageUpload } from "./sharp-image.ts";
import { readFileStamp } from "./watch-files.ts";
import * as v from "valibot";

/** Listener settings for the optional job API. */
export type HttpSettings = Readonly<{ host: string; port: number; maxUploadBytes: number }>;

type SelectedRecipe = Readonly<{ key: string; outputNames: readonly string[] }>;

type HttpPipeline = Readonly<{
  id: string;
  scope: string;
  output: string;
  active(): SelectedRecipe;
  select(selection: JobRecipeSelection): Promise<SelectedRecipe>;
  submit(name: string, data: Buffer, recipeKey: string): Promise<JobRecord>;
}>;

type JobRetryResponse = Readonly<{
  jobId: string;
  retryOf: string;
  status: JobStatus;
  queued: boolean;
  statusUrl: string;
}>;

type JobResponse = Readonly<{
  jobId: string;
  status: JobStatus;
  outputs: readonly { name: string; url: string }[];
}> &
  (
    | Readonly<{ statusUrl: string; estimatedProcessingMs: number | null }>
    | Readonly<{ pipelineId: string; attempts: number; retryAt: number | null }>
  );

type JobMonitorListItem = Readonly<{
  jobId: string;
  name: string;
  pipelineId: string | null;
  status: JobStatus;
  attempts: number;
  retryAt: number | null;
  createdAt: number;
  updatedAt: number;
  retryOf: string | null;
}>;

type JobMonitorListResponse = Readonly<{
  jobs: readonly JobMonitorListItem[];
  pipelineIds: readonly string[];
  limit: number;
  offset: number;
  hasMore: boolean;
}>;

type JobMonitorDetailResponse = JobMonitorListItem &
  Readonly<{
    retryJobId: string | null;
    attemptHistory: JobMonitorDetails["attemptHistory"];
    nodeHistory: JobMonitorDetails["nodeHistory"];
    outputs: readonly { name: string; url: string }[];
  }>;

/** Public description of one recipe in the active preset catalog. */
export type PresetSummary = Readonly<{ id: string; outputs: readonly string[] }>;

type PresetsResponse = Readonly<{ presets: readonly PresetSummary[] }>;

type BatchResponse = Readonly<{
  batchId: string;
  status: "pending" | "running" | "completed" | "failed";
  statusUrl?: string;
  imageCount?: number;
  estimatedProcessingMs?: null;
  counts?: Readonly<{ completed: number; failed: number }> | undefined;
  error?: string | undefined;
  progress?: BatchProgress | undefined;
  outputs: readonly { name: string; url: string }[];
}>;

/** Active configuration fields that are safe for authenticated clients to discover. */
export type HttpRecipeCatalog = Readonly<{
  engine: "linear" | "graph";
  imageResourceIds: readonly string[];
  presets: readonly PresetSummary[];
}>;

type CapabilitiesResponse = typeof httpRecipeCapabilities &
  Readonly<{
    engine: HttpRecipeCatalog["engine"];
    imageResourceIds: readonly string[];
    inputMediaTypes: readonly string[];
    presetsUrl: string;
    batchUpload: Readonly<{
      url: string;
      maxImages: number;
      maxBytes: number;
      maxImagePixels: number;
      maxCanvasDimension: number;
      modes: readonly string[];
      contactSheet: typeof contactSheetLimits;
    }>;
    limits: typeof httpRecipeCapabilities.limits &
      Readonly<{
        maxUploadBytes: number;
        maxMultipartEnvelopeBytes: number;
        admissionTimeoutMs: number;
      }>;
  }>;

const inputs = new Map([
  ["image/jpeg", { format: "jpeg", name: "image.jpg" }],
  ["image/png", { format: "png", name: "image.png" }],
  ["image/webp", { format: "webp", name: "image.webp" }],
]);

const variantName =
  /^[a-z0-9][a-z0-9_-]{0,63}(?:\.(?:jpg|png|webp|avif)(?:\.srcset)?|@[1-9][0-9]{0,7}w\.(?:jpg|png|webp|avif))$/i;

const uploadRoute = /^\/pipelines\/([a-z0-9][a-z0-9_-]{0,63})\/jobs$/i;
const jobRoute = /^\/jobs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/outputs\/([^/]+))?$/;
const jobDetailsRoute = /^\/jobs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/details$/;
const retryRoute = /^\/jobs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/retry$/;

const batchRoute =
  /^\/batches\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/outputs\/([^/]+))?$/;

const uploadTimeoutMs = 30_000;

const multipartErrorCodes = new Map([
  [400, "invalid_request"],
  [401, "unauthorized"],
  [404, "not_found"],
  [408, "admission_timeout"],
  [413, "upload_too_large"],
  [415, "unsupported_media_type"],
  [503, "unavailable"],
]);

const pageIntegerSchema = (minimum: number, maximum: number) =>
  v.pipe(
    v.string(),
    v.regex(/^(?:0|[1-9][0-9]*)$/),
    v.transform((value) => Number(value)),
    v.safeInteger(),
    v.minValue(minimum),
    v.maxValue(maximum),
  );

function readPageInteger(
  value: string | null,
  parameter: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === null) return fallback;

  const parsed = v.safeParse(pageIntegerSchema(minimum, maximum), value);

  if (!parsed.success) {
    throw new HttpError(
      400,
      `Query parameter "${parameter}" must be an integer from ${minimum} to ${maximum}.`,
    );
  }

  return parsed.output;
}

function monitorListItem(
  job: JobMonitorSummary,
  byScope: ReadonlyMap<string, HttpPipeline>,
): JobMonitorListItem {
  return {
    jobId: job.id,
    name: job.name,
    pipelineId: byScope.get(job.scope)?.id ?? null,
    status: job.status,
    attempts: job.attempts,
    retryAt: job.retryAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    retryOf: job.retryOf,
  };
}

function monitorDetailsResponse(
  job: JobMonitorDetails,
  byScope: ReadonlyMap<string, HttpPipeline>,
  outputs: readonly { name: string; url: string }[],
): JobMonitorDetailResponse {
  return {
    ...monitorListItem(job, byScope),
    retryJobId: job.retryJobId,
    attemptHistory: job.attemptHistory,
    nodeHistory: job.nodeHistory,
    outputs,
  };
}

function isOutputName(name: string): boolean {
  return name === exportManifestName || variantName.test(name);
}

class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function json(
  response: ServerResponse,
  status: number,
  value:
    | JobResponse
    | JobMonitorListResponse
    | JobMonitorDetailResponse
    | JobMonitorMetrics
    | JobRetryResponse
    | BatchResponse
    | PresetsResponse
    | CapabilitiesResponse
    | { error: string; code?: string },
): void {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function links(jobId: string, names: readonly string[]) {
  return names.map((name) => ({ name, url: `/jobs/${jobId}/outputs/${name}` }));
}

async function sendOutput(
  response: ServerResponse,
  file: string,
  getRemote?: () => Promise<ArchivedObject | undefined>,
  local = true,
) {
  const stamp = local ? await readFileStamp(file) : undefined;

  const output = stamp
    ? { body: createReadStream(file), length: Number(stamp.size) }
    : await getRemote?.();

  if (!output) throw new HttpError(404, "Output not found.");

  if (output.length !== undefined) response.setHeader("Content-Length", output.length);
  response.writeHead(200, {
    "Content-Type": artifactContentType(file),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  await pipeline(output.body, response);
}

function hash(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Reads the encoded body up to the configured limit, including for chunked uploads. */
async function readUpload(request: IncomingMessage, limit: number): Promise<Buffer<ArrayBuffer>> {
  if (Number(request.headers["content-length"] ?? 0) > limit) {
    throw new HttpError(413, "The image exceeds the upload size limit.");
  }

  const chunks: Buffer[] = [];
  let bytes = 0;

  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(chunk)) throw new Error("Expected a binary request body.");
    bytes += chunk.length;

    if (bytes > limit) throw new HttpError(413, "The image exceeds the upload size limit.");
    chunks.push(chunk);
  }

  if (!bytes) throw new HttpError(400, "The request body is empty.");

  return Buffer.concat(chunks, bytes);
}

/** Lists published images and their recognized sidecars, including after a config change. */
async function publishedNames(directory: string): Promise<string[]> {
  try {
    if (!(await lstat(directory)).isDirectory()) return [];

    return (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && isOutputName(entry.name))
      .map(({ name }) => name)
      .sort();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
}

/**
 * Lists active presets, accepts validated uploads and serves job status and published exports.
 * The caller keeps storage and journal adapters open until close resolves.
 */
export async function startJobHttp(
  settings: HttpSettings,
  pipelines: readonly HttpPipeline[],
  readCatalog: () => HttpRecipeCatalog,
  findJob: (id: string) => JobRecord | undefined,
  monitor: JobMonitor,
  control: JobControl,
  estimateProcessingMs: (scope: string) => number | null,
  batches: Awaited<ReturnType<typeof openBatchJobs>>,
  logger: Logger,
  shutdown: AbortSignal,
  mirror?: Pick<ArtifactMirror, "list" | "open">,
  dashboard?: Dashboard,
  management?: Readonly<{
    service(): ServiceOverview;
    storage(): Promise<StorageOverview>;
    probeStorage(): Promise<StorageOverview>;
  }>,
): Promise<{ close(): Promise<void> }> {
  const token = process.env.PIXELFLOW_HTTP_TOKEN;

  if (!token && settings.host !== "127.0.0.1" && settings.host !== "::1") {
    throw new Error("PIXELFLOW_HTTP_TOKEN is required when HTTP listens outside loopback.");
  }

  const authorization = token ? hash(`Bearer ${token}`) : undefined;
  const byId = new Map(pipelines.map((entry) => [entry.id, entry]));
  const byScope = new Map(pipelines.map((entry) => [entry.scope, entry]));
  const admissions = new PQueue({ concurrency: 1 });

  async function listOutputs(
    ref: ArtifactRef,
    local: readonly string[],
    valid: (name: string) => boolean,
  ) {
    if (local.length || !mirror) return local;

    return (await mirror.list(ref, shutdown)).filter(valid);
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = request.url?.split("?", 1)[0] ?? "";

    if (
      dashboard !== undefined &&
      request.method === "GET" &&
      (path === "/" || path === "/dashboard")
    ) {
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(dashboard.html);

      return;
    }

    if (
      dashboard &&
      request.method === "GET" &&
      (path === "/ui/components.css" || path === "/ui/htmx.min.js")
    ) {
      const name = path === "/ui/components.css" ? "components.css" : "htmx.min.js";
      const asset = await dashboard.asset(name);
      response.writeHead(200, {
        "Content-Type":
          name === "components.css" ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(asset);

      return;
    }

    if (
      authorization &&
      !timingSafeEqual(authorization, hash(request.headers.authorization ?? ""))
    ) {
      response.setHeader("WWW-Authenticate", "Bearer");
      throw new HttpError(401, "A valid bearer token is required.");
    }

    if (
      dashboard &&
      management &&
      request.method === "GET" &&
      (path === "/ui/service" || path === "/ui/storage")
    ) {
      const html =
        path === "/ui/service"
          ? dashboard.service(management.service())
          : dashboard.storage(await management.storage());

      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(html);

      return;
    }

    if (dashboard && management && request.method === "POST" && path === "/ui/storage/probe") {
      if (
        request.headers["hx-request"] !== "true" ||
        request.headers["x-pixelflow-probe"] !== "1"
      ) {
        throw new HttpError(403, "Storage inspection requires an explicit HTMX request.");
      }

      const html = dashboard.storage(await management.probeStorage());
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(html);

      return;
    }

    if (request.method === "GET" && path === "/jobs/metrics") {
      json(response, 200, await monitor.metrics());

      return;
    }

    const retry = retryRoute.exec(path);

    if (request.method === "POST" && retry) {
      const contentType = request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();

      if (
        contentType !== "application/json" ||
        (request.headers["content-encoding"] ?? "identity") !== "identity"
      ) {
        throw new HttpError(415, "Send an uncompressed JSON retry request.");
      }

      const body = await readUpload(request, 1024);
      let payload: unknown;

      try {
        payload = JSON.parse(body.toString("utf8"));
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new HttpError(400, "The retry request must be an empty JSON object.");
        }

        throw error;
      }

      if (!v.safeParse(v.strictObject({}), payload).success) {
        throw new HttpError(400, "The retry request must be an empty JSON object.");
      }

      const id = retry[1];

      if (!id) throw new HttpError(404, "Job not found.");

      const source = await monitor.inspect(id);

      if (!source) throw new HttpError(404, "Job not found.");

      if (source.status !== "failed") throw new HttpError(409, "Only failed jobs can be retried.");

      let queued: Awaited<ReturnType<JobControl["retry"]>>;

      try {
        queued = await control.retry(id);
      } catch (error) {
        if (error instanceof JobRetryError) {
          switch (error.code) {
            case "not_found":
              throw new HttpError(404, "Job not found.");
            case "not_failed":
              throw new HttpError(409, "Only failed jobs can be retried.");
            case "layout_changed":
              throw new HttpError(409, "The job uses a different pipeline layout.");
            case "missing_original":
              throw new HttpError(409, "The retained original is unavailable.");
            case "invalid_record":
              throw error;
          }
        }

        throw error;
      }

      const retryJob = await monitor.inspect(queued.id);

      if (!retryJob) throw new Error(`Retry job "${queued.id}" was not found in the journal.`);

      response.setHeader("Location", `/jobs/${retryJob.id}`);
      json(response, queued.queued ? 202 : 200, {
        jobId: retryJob.id,
        retryOf: queued.retryOf,
        status: retryJob.status,
        queued: queued.queued,
        statusUrl: `/jobs/${retryJob.id}`,
      });

      return;
    }

    if (request.method === "GET" && path === "/jobs") {
      const url = new URL(request.url ?? "/", "http://localhost");
      const statusValue = url.searchParams.get("status");
      let status: JobStatus | null = null;

      if (statusValue !== null) {
        const parsed = v.safeParse(v.picklist(jobStatuses), statusValue);

        if (!parsed.success) throw new HttpError(400, "Invalid job status filter.");

        status = parsed.output;
      }

      const pipelineId = url.searchParams.get("pipeline");
      let scope: string | null = null;

      if (pipelineId !== null) {
        const pipeline = byId.get(pipelineId);

        if (!pipeline) throw new HttpError(400, "Unknown pipeline filter.");

        scope = pipeline.scope;
      }

      const limit = readPageInteger(url.searchParams.get("limit"), "limit", 50, 1, 100);
      const offset = readPageInteger(url.searchParams.get("offset"), "offset", 0, 0, 1_000_000);
      const found = await monitor.list({ limit: limit + 1, offset, status, scope });
      const hasMore = found.length > limit;

      json(response, 200, {
        jobs: found.slice(0, limit).map((job) => monitorListItem(job, byScope)),
        pipelineIds: [...byId.keys()].toSorted(),
        limit,
        offset,
        hasMore,
      });

      return;
    }

    if (request.method === "GET" && path === "/presets") {
      const presets = readCatalog().presets.toSorted((left, right) =>
        left.id.localeCompare(right.id),
      );

      json(response, 200, { presets });

      return;
    }

    if (request.method === "GET" && path === "/capabilities") {
      const { engine, imageResourceIds } = readCatalog();
      json(response, 200, {
        ...httpRecipeCapabilities,
        engine,
        imageResourceIds: imageResourceIds.toSorted(),
        inputMediaTypes: Array.from(inputs.keys()),
        presetsUrl: "/presets",
        batchUpload: {
          url: "/batches",
          maxImages: maxBatchImages,
          maxBytes: settings.maxUploadBytes,
          maxImagePixels: maxInlinePixels,
          maxCanvasDimension: httpRecipeCapabilities.limits.maxInlineDimension,
          modes: ["normalize", "align"],
          contactSheet: contactSheetLimits,
        },
        limits: {
          ...httpRecipeCapabilities.limits,
          maxUploadBytes: settings.maxUploadBytes,
          maxMultipartEnvelopeBytes,
          admissionTimeoutMs: uploadTimeoutMs,
        },
      });

      return;
    }

    if (request.method === "POST" && path === "/batches") {
      const contentType = request.headers["content-type"] ?? "";

      if (
        contentType.split(";", 1)[0]?.trim().toLowerCase() !== "multipart/form-data" ||
        (request.headers["content-encoding"] ?? "identity") !== "identity"
      ) {
        throw new HttpError(415, "Send an uncompressed multipart batch.");
      }

      if (admissions.pending + admissions.size >= 2) {
        response.setHeader("Retry-After", "1");
        throw new HttpError(503, "Another image upload is being validated.");
      }

      const deadline = performance.now() + uploadTimeoutMs;

      const check = () => {
        if (shutdown.aborted) throw new HttpError(503, "The service is stopping.");

        if (performance.now() >= deadline) throw new HttpError(408, "Batch admission timed out.");
      };

      await admissions.add(async () => {
        if (response.destroyed) return;
        check();
        const limit = settings.maxUploadBytes;
        const body = await readUpload(request, limit + maxBatchEnvelopeBytes + maxJobOptionsBytes);

        const form = await readMultipartForm(
          body,
          contentType,
          maxBatchImages + 1,
          maxBatchEnvelopeBytes,
        );

        const fields = form.getAll("images");
        const [options] = form.getAll("options");

        if (
          !fields.length ||
          options === undefined ||
          [...form.keys()].length !== fields.length + 1
        ) {
          throw new JobOptionsError(
            400,
            "invalid_multipart",
            "Send one options part and one to sixteen images parts.",
          );
        }

        const config = parseBatchOptions(await readMultipartOptions(options));
        const images = [];
        let bytes = 0;

        for (const field of fields) {
          check();

          if (!(field instanceof File) || !field.size) {
            throw new JobOptionsError(
              400,
              "invalid_multipart",
              "Each images part must contain a file.",
            );
          }

          const input = inputs.get(field.type);

          if (!input) throw new JobOptionsError(415, "image_media_type", "Use JPEG, PNG or WebP.");
          bytes += field.size;

          if (bytes > limit)
            throw new JobOptionsError(
              413,
              "batch_too_large",
              "The images exceed the upload size limit.",
            );
          images.push({ file: field, ...input });
        }

        for (const [index, image] of images.entries()) {
          check();

          try {
            await validateImageUpload(
              Buffer.from(await image.file.arrayBuffer()),
              image.format,
              maxInlinePixels,
            );
          } catch {
            throw new JobOptionsError(
              422,
              "invalid_image",
              `Image ${index + 1} must decode as a supported single-frame image within the pixel limit.`,
            );
          }
        }

        if (response.destroyed) return;
        check();
        const id = await batches.submit(config, images);
        const statusUrl = `/batches/${id}`;
        const names = images.map((_, index) => `${String(index + 1).padStart(4, "0")}.webp`);
        const pages = contactSheetPageCount(images.length, config.contactSheet);

        for (let page = 1; page <= pages; page++) names.push(contactSheetFileName(page));
        names.push("manifest.json");
        response.setHeader("Location", statusUrl);
        json(response, 202, {
          batchId: id,
          status: "pending",
          statusUrl,
          imageCount: images.length,
          estimatedProcessingMs: null,
          outputs: names.map((name) => ({ name, url: `${statusUrl}/outputs/${name}` })),
        });
      });

      return;
    }

    const batch = batchRoute.exec(path);

    if (request.method === "GET" && batch?.[1]) {
      const id = batch[1];
      const result = await batches.find(id);

      if (!result) throw new HttpError(404, "Batch not found.");
      const requested = batch[2];
      const ref = { kind: "batches", id } as const;

      if (!requested) {
        const names = result.outputDirectory
          ? await listOutputs(ref, result.outputs, isBatchOutput)
          : result.outputs;

        json(response, 200, {
          batchId: id,
          status: result.status,
          counts: "counts" in result ? result.counts : undefined,
          error: "error" in result ? result.error : undefined,
          progress: result.progress,
          outputs: names.map((name) => ({ name, url: `/batches/${id}/outputs/${name}` })),
        });

        return;
      }

      if (!isBatchOutput(requested)) throw new HttpError(404, "Output not found.");

      if (result.status === "pending" || result.status === "running") {
        throw new HttpError(409, "The batch outputs are not ready.");
      }

      if (!result.outputDirectory) {
        throw new HttpError(404, "Output not found.");
      }

      await sendOutput(
        response,
        join(result.outputDirectory, requested),
        mirror && (() => mirror.open(ref, requested, shutdown)),
        result.outputs.includes(requested),
      );

      return;
    }

    const upload = uploadRoute.exec(path);

    if (request.method === "POST" && upload) {
      if (shutdown.aborted) throw new HttpError(503, "The service is stopping.");
      const target = byId.get(upload[1] ?? "");

      if (!target) throw new HttpError(404, "Pipeline not found.");
      const contentType = request.headers["content-type"] ?? "";
      const mediaType = contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      const multipart = mediaType === "multipart/form-data";
      const declared = inputs.get(mediaType);

      if (
        (!declared && !multipart) ||
        (request.headers["content-encoding"] ?? "identity") !== "identity"
      ) {
        throw new HttpError(
          415,
          "Send an uncompressed JPEG, PNG, WebP or multipart image request.",
        );
      }

      if (admissions.pending + admissions.size >= (multipart ? 2 : 1)) {
        response.setHeader("Retry-After", "1");
        throw new HttpError(503, "Another image upload is being validated.");
      }

      const deadline = performance.now() + uploadTimeoutMs;

      const checkAdmission = () => {
        if (shutdown.aborted) throw new HttpError(503, "The service is stopping.");

        if (performance.now() >= deadline) throw new HttpError(408, "Image admission timed out.");
      };

      await admissions.add(async () => {
        if (response.destroyed) return;
        checkAdmission();
        const limit = settings.maxUploadBytes;
        const body = await readUpload(request, limit + (multipart ? multipartOverhead : 0));
        const form = multipart ? await readJobMultipart(body, contentType, limit) : undefined;
        const input = form ? inputs.get(form.image.type) : declared;

        if (!input) {
          throw new JobOptionsError(
            415,
            "image_media_type",
            "The image must use JPEG, PNG or WebP.",
          );
        }

        const data = form ? Buffer.from(await form.image.arrayBuffer()) : body;

        try {
          await validateImageUpload(
            data,
            input.format,
            form && "inline" in form.recipe ? maxInlinePixels : undefined,
          );
        } catch {
          const message =
            "The image must decode as a supported single-frame image within the pixel limit.";

          if (form) throw new JobOptionsError(422, "invalid_image", message);
          throw new HttpError(422, message);
        }

        if (response.destroyed) return;
        checkAdmission();
        const { key, outputNames } = form ? await target.select(form.recipe) : target.active();

        if (response.destroyed) return;
        checkAdmission();
        const estimate = estimateProcessingMs(target.scope);
        const job = await target.submit(input.name, data, key);
        const statusUrl = `/jobs/${job.id}`;
        response.setHeader("Location", statusUrl);
        json(response, 202, {
          jobId: job.id,
          status: job.status,
          statusUrl,
          estimatedProcessingMs: estimate,
          outputs: links(job.id, outputNames),
        });
      });

      return;
    }

    const detailsMatch = jobDetailsRoute.exec(path);

    if (request.method === "GET" && detailsMatch) {
      const id = detailsMatch[1];

      if (!id) throw new HttpError(404, "Job not found.");

      const details = await monitor.inspect(id);

      if (!details) throw new HttpError(404, "Job not found.");

      const target = byScope.get(details.scope);
      const ready = details.status === "published" || details.status === "completed";
      const ref = { kind: "jobs", id } as const;

      const names =
        target && ready
          ? await listOutputs(ref, await publishedNames(join(target.output, id)), isOutputName)
          : [];

      json(response, 200, monitorDetailsResponse(details, byScope, links(id, names)));

      return;
    }

    const match = jobRoute.exec(path);

    if (request.method !== "GET" || !match) throw new HttpError(404, "Route not found.");
    const id = match[1];

    const requested = match[2];

    if (!id) throw new HttpError(404, "Job not found.");

    const job = findJob(id);
    const target = job && byScope.get(job.scope);

    if (!job || !target) throw new HttpError(404, "Job not found.");
    const directory = join(target.output, job.id);
    const ready = job.status === "published" || job.status === "completed";
    const ref = { kind: "jobs", id: job.id } as const;

    if (!requested) {
      const names = ready
        ? await listOutputs(ref, await publishedNames(directory), isOutputName)
        : [];

      json(response, 200, {
        jobId: job.id,
        pipelineId: target.id,
        status: job.status,
        attempts: job.attempts,
        retryAt: job.retryAt,
        outputs: links(job.id, names),
      });

      return;
    }

    if (!isOutputName(requested)) throw new HttpError(404, "Output not found.");

    if (!ready && ["claiming", "pending", "running", "retry"].includes(job.status)) {
      throw new HttpError(409, "The job outputs are not ready.");
    }

    if (!ready) {
      throw new HttpError(404, "Output not found.");
    }

    await sendOutput(
      response,
      join(directory, requested),
      mirror && (() => mirror.open(ref, requested, shutdown)),
      (await publishedNames(directory)).includes(requested),
    );
  }

  async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      await handle(request, response);
    } catch (error) {
      if (response.destroyed) return;

      if (response.headersSent) {
        response.destroy();

        return;
      }

      if (!request.complete || !request.readableEnded) response.setHeader("Connection", "close");

      if (error instanceof JobOptionsError) {
        json(response, error.statusCode, { error: error.message, code: error.code });
      } else if (error instanceof HttpError) {
        const multipart =
          request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() ===
          "multipart/form-data";

        const code = multipart ? multipartErrorCodes.get(error.statusCode) : undefined;
        json(
          response,
          error.statusCode,
          code ? { error: error.message, code } : { error: error.message },
        );
      } else {
        logger.error({ err: error }, "Job API request failed");
        json(response, 500, { error: "The request could not be completed." });
      }
    }
  }

  const active = new Set<Promise<void>>();

  const server = createServer(
    { headersTimeout: 10_000, requestTimeout: uploadTimeoutMs, connectionsCheckingInterval: 1000 },
    (request, response) => {
      const task = respond(request, response).finally(() => active.delete(task));
      active.add(task);
    },
  );

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(settings.port, settings.host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  logger.info({ host: settings.host, port: settings.port }, "Job API listening");

  let stopped: Promise<void> | undefined;

  const stop = () => {
    stopped ??= new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });

    return stopped;
  };

  shutdown.addEventListener("abort", stop, { once: true });

  if (shutdown.aborted) stop();

  return {
    async close() {
      shutdown.removeEventListener("abort", stop);
      await stop();
      await Promise.all(active);
    },
  };
}
