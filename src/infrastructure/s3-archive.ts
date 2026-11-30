import { addAbortSignal, Readable } from "node:stream";
import { GetObjectCommand, PutObjectCommand, S3ServiceException } from "@aws-sdk/client-s3";
import type { PutObjectCommandInput } from "@aws-sdk/client-s3";
import { createArtifactMirror } from "./artifact-mirror.ts";
import type { ArtifactArchive, ArtifactTarget } from "./artifact-mirror.ts";
import { openS3Client, s3RequestSignal } from "./s3-client.ts";

/** Builds a SigV4 S3 adapter with defaults suited to either a custom or standard endpoint. */
export function openS3Archive(target: ArtifactTarget) {
  const customEndpoint = target.endpoint !== undefined;
  const conditionalWrites = target.conditionalWrites ?? !customEndpoint;
  const client = openS3Client(target);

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
        await client.send(new PutObjectCommand(request), {
          abortSignal: s3RequestSignal(signal),
        });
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
            abortSignal: s3RequestSignal(signal),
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
