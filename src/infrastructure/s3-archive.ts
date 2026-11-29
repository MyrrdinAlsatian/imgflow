import { addAbortSignal, Readable } from "node:stream";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import type { PutObjectCommandInput, S3ClientConfig } from "@aws-sdk/client-s3";
import { createArtifactMirror } from "./artifact-mirror.ts";
import type { ArtifactArchive, ArtifactTarget } from "./artifact-mirror.ts";

/** Reads a complete PixelFlow credential set or leaves resolution to the SDK. */
function readS3Credentials(environment: NodeJS.ProcessEnv) {
  const accessKeyId = environment.PIXELFLOW_S3_ACCESS_KEY_ID;
  const secretAccessKey = environment.PIXELFLOW_S3_SECRET_ACCESS_KEY;
  const sessionToken = environment.PIXELFLOW_S3_SESSION_TOKEN;

  if (accessKeyId === undefined && secretAccessKey === undefined && sessionToken === undefined) {
    return undefined;
  }

  if (!accessKeyId?.trim() || !secretAccessKey?.trim() || sessionToken?.trim() === "") {
    throw new Error(
      "Set both PIXELFLOW_S3_ACCESS_KEY_ID and PIXELFLOW_S3_SECRET_ACCESS_KEY. If set, PIXELFLOW_S3_SESSION_TOKEN must be non-empty.",
    );
  }

  if (sessionToken === undefined) return { accessKeyId, secretAccessKey };
  return { accessKeyId, secretAccessKey, sessionToken };
}

/** Builds a SigV4 S3 adapter with defaults suited to either a custom or standard endpoint. */
export function openS3Archive(target: ArtifactTarget) {
  const customEndpoint = target.endpoint !== undefined;
  const conditionalWrites = target.conditionalWrites ?? !customEndpoint;
  const config: S3ClientConfig = {
    region: target.region,
    forcePathStyle: target.forcePathStyle ?? customEndpoint,
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 5000, socketTimeout: 30_000 },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  };

  if (target.endpoint !== undefined) config.endpoint = target.endpoint;
  const credentials = readS3Credentials(process.env);
  if (credentials) config.credentials = credentials;
  const client = new S3Client(config);
  const abort = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(30_000)]);

  const archive: ArtifactArchive = {
    async put(key, body, length, type, signal) {
      const request: PutObjectCommandInput = {
        Bucket: target.bucket,
        Key: key,
        Body: body,
        ContentLength: length,
        ContentType: type,
      };
      if (conditionalWrites) request.IfNoneMatch = "*";

      try {
        await client.send(new PutObjectCommand(request), { abortSignal: abort(signal) });
      } catch (error) {
        if (
          conditionalWrites &&
          error instanceof S3ServiceException &&
          error.$metadata.httpStatusCode === 412
        )
          return;
        throw error;
      }
    },
    async get(key, signal) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: target.bucket, Key: key }),
          {
            abortSignal: abort(signal),
          },
        );

        if (!(result.Body instanceof Readable))
          throw new Error("Expected a readable S3 object body.");

        return { body: addAbortSignal(signal, result.Body), length: result.ContentLength };
      } catch (error) {
        if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404)
          return undefined;
        throw error;
      }
    },
  };

  return { mirror: createArtifactMirror(archive, target), close: () => client.destroy() };
}
