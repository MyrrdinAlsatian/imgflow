import { GetObjectCommand, ListObjectsV2Command, S3ServiceException } from "@aws-sdk/client-s3";
import type { GetObjectCommandInput, ListObjectsV2CommandInput } from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import * as v from "valibot";
import { openS3Client } from "./s3-client.ts";
import type { S3ConnectionSettings } from "./s3-client.ts";
import { s3RequestSignal } from "./s3-client.ts";

export type S3InputTarget = S3ConnectionSettings &
  Readonly<{
    bucket: string;
  }>;

export type S3InputObject = Readonly<{
  key: string;
  size: number;
  lastModified: Date;
  etag?: string | undefined;
}>;

export type S3Input = Readonly<{
  list(prefix: string, signal: AbortSignal): AsyncIterable<S3InputObject>;
  get(object: S3InputObject, signal: AbortSignal): Promise<Readable | undefined>;
  close(): void;
}>;

const listedObjectSchema = v.object({
  Key: v.pipe(v.string(), v.minLength(1)),
  ETag: v.optional(v.string()),
  LastModified: v.date(),
  Size: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
});

type ListedObject = v.InferOutput<typeof listedObjectSchema>;

function listedObject(object: ListedObject): S3InputObject {
  if (object.ETag !== undefined && !object.ETag.trim()) {
    throw new Error("S3 returned an empty ETag for an input object.");
  }

  return object.ETag === undefined
    ? {
        key: object.Key,
        size: object.Size,
        lastModified: object.LastModified,
      }
    : {
        key: object.Key,
        size: object.Size,
        lastModified: object.LastModified,
        etag: object.ETag,
      };
}

const listedObjectsSchema = v.optional(v.array(v.unknown()), []);
const continuationTokenSchema = v.pipe(v.string(), v.minLength(1));
const contentLengthSchema = v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0)));

/** Lists and streams objects from one configured S3 input bucket. */
export function openS3Input(target: S3InputTarget): S3Input {
  const client = openS3Client(target);

  async function* list(prefix: string, signal: AbortSignal): AsyncGenerator<S3InputObject> {
    let continuationToken: string | undefined;
    const seenTokens = new Set<string>();

    while (!signal.aborted) {
      const request: ListObjectsV2CommandInput = {
        Bucket: target.bucket,
        Prefix: prefix,
      };

      if (continuationToken !== undefined) request.ContinuationToken = continuationToken;

      const response = await client.send(new ListObjectsV2Command(request), {
        abortSignal: s3RequestSignal(signal),
      });

      const entries = v.parse(listedObjectsSchema, response.Contents);

      for (const entry of entries) {
        if (signal.aborted) return;

        const object = listedObject(v.parse(listedObjectSchema, entry));

        if (!object.key.startsWith(prefix)) {
          throw new Error("S3 returned an input object outside the requested prefix.");
        }

        if (object.size === 0 && object.key.endsWith("/")) continue;
        yield object;
      }

      const truncated = v.parse(v.optional(v.boolean()), response.IsTruncated);

      if (!truncated) return;

      const nextToken = v.parse(continuationTokenSchema, response.NextContinuationToken);

      if (seenTokens.has(nextToken)) {
        throw new Error("S3 returned an invalid continuation token.");
      }

      seenTokens.add(nextToken);
      continuationToken = nextToken;
    }
  }

  return {
    list,
    async get(object, signal) {
      const request: GetObjectCommandInput = { Bucket: target.bucket, Key: object.key };

      if (object.etag !== undefined) request.IfMatch = object.etag;

      try {
        const response = await client.send(new GetObjectCommand(request), {
          abortSignal: s3RequestSignal(signal),
        });

        const body: unknown = response.Body;

        if (!(body instanceof Readable)) {
          throw new Error("Expected a readable S3 input object body.");
        }

        const length = v.parse(contentLengthSchema, response.ContentLength);

        if (length !== undefined && length !== object.size) {
          body.destroy();

          return undefined;
        }

        return body;
      } catch (error) {
        if (
          error instanceof S3ServiceException &&
          [404, 412].includes(error.$metadata.httpStatusCode ?? 0)
        ) {
          return undefined;
        }

        throw error;
      }
    },
    close: () => client.destroy(),
  };
}
