import { S3Client } from "@aws-sdk/client-s3";
import type { S3ClientConfig } from "@aws-sdk/client-s3";

export type S3ConnectionSettings = Readonly<{
  region: string;
  endpoint?: string | undefined;
  forcePathStyle?: boolean | undefined;
}>;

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

/** Creates the shared S3 client with credential and endpoint defaults used by PixelFlow. */
export function openS3Client(settings: S3ConnectionSettings): S3Client {
  const customEndpoint = settings.endpoint !== undefined;

  const config: S3ClientConfig = {
    region: settings.region,
    forcePathStyle: settings.forcePathStyle ?? customEndpoint,
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 5000, socketTimeout: 30_000 },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  };

  if (settings.endpoint !== undefined) config.endpoint = settings.endpoint;
  const credentials = readS3Credentials(process.env);

  if (credentials) config.credentials = credentials;

  return new S3Client(config);
}

/** Bounds one S3 request and lets service shutdown cancel it. */
export function s3RequestSignal(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
}
