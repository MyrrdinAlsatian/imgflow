import { addAbortSignal, Readable } from "node:stream";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import type { S3ClientConfig } from "@aws-sdk/client-s3";
import { createArtifactMirror } from "./artifact-mirror.ts";
import type { ArtifactArchive, ArtifactTarget } from "./artifact-mirror.ts";

/** Builds the S3-compatible adapter using the AWS SDK's standard credential chain. */
export function openS3Archive(target: ArtifactTarget) {
  const config: S3ClientConfig = {
    region: target.region,
    forcePathStyle: target.forcePathStyle,
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 5000, socketTimeout: 30_000 },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  };

  if (target.endpoint !== undefined) config.endpoint = target.endpoint;
  const client = new S3Client(config);
  const abort = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(30_000)]);

  const archive: ArtifactArchive = {
    async put(key, body, length, type, signal) {
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: target.bucket,
            Key: key,
            Body: body,
            ContentLength: length,
            ContentType: type,
            IfNoneMatch: "*",
          }),
          { abortSignal: abort(signal) },
        );
      } catch (error) {
        if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 412) return;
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
