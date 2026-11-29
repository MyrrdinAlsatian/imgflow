import { JobOptionsError, maxJobOptionsBytes, parseJobRecipe } from "./http-job-recipe.ts";

export const maxMultipartEnvelopeBytes = 4096;

/** Room for the recipe, two part headers and delimiters, in addition to the image. */
export const multipartOverhead = maxMultipartEnvelopeBytes + maxJobOptionsBytes;

const multipartType =
  /^multipart\/form-data\s*;\s*boundary\s*=\s*(?:"([0-9a-z'()+_,./:=?-]{1,70})"|([0-9a-z'+_.-]{1,70}))\s*$/i;

const lineBreak = Buffer.from("\r\n");
const headerEnd = Buffer.from("\r\n\r\n");
const close = Buffer.from("--");

function malformed(): never {
  throw new JobOptionsError(
    400,
    "invalid_multipart",
    "Send a valid multipart request with the expected parts.",
  );
}

/** Counts parts and bounds headers before invoking Node's FormData parser. */
export async function readMultipartForm(
  body: Buffer<ArrayBuffer>,
  contentType: string,
  maxParts: number,
  maxEnvelopeBytes = maxMultipartEnvelopeBytes,
): Promise<FormData> {
  const match = multipartType.exec(contentType);
  const boundary = match?.[1] ?? match?.[2];

  if (!boundary) malformed();

  const opening = Buffer.from(`--${boundary}\r\n`);

  if (!body.subarray(0, opening.length).equals(opening)) malformed();

  // Bound the number of entries before FormData allocates files or strings for each part.
  const delimiter = Buffer.from(`\r\n--${boundary}`);
  let partStart = opening.length;
  let cursor = opening.length;
  let parts = 0;
  let payloadBytes = 0;

  for (;;) {
    const next = body.indexOf(delimiter, cursor);

    if (next === -1) malformed();
    cursor = next + delimiter.length;

    const suffix = body.subarray(cursor, cursor + 2);
    const last = suffix.equals(close);

    if (!last && !suffix.equals(lineBreak)) continue;

    const headers = body.indexOf(headerEnd, partStart);

    if (headers === -1 || headers + headerEnd.length > next) malformed();
    payloadBytes += next - headers - headerEnd.length;
    parts++;

    if (parts > maxParts) malformed();
    partStart = cursor + 2;

    if (last) {
      const tail = body.subarray(cursor + 2);

      if (tail.length !== 0 && !tail.equals(lineBreak)) malformed();
      break;
    }
  }

  if (body.length - payloadBytes > maxEnvelopeBytes) {
    throw new JobOptionsError(
      413,
      "multipart_too_large",
      "The multipart envelope exceeds its size limit.",
    );
  }

  let form: FormData;

  try {
    form = await new Response(body, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    malformed();
  }

  return form;
}

/** Reads a text or JSON file part within the options byte limit. */
export async function readMultipartOptions(options: File | string): Promise<string> {
  if (options instanceof File && options.type !== "application/json") {
    throw new JobOptionsError(
      415,
      "options_media_type",
      "The options file must use application/json.",
    );
  }

  const size = options instanceof File ? options.size : Buffer.byteLength(options);

  if (size > maxJobOptionsBytes) {
    throw new JobOptionsError(413, "options_too_large", "Recipe JSON exceeds 16 KiB.");
  }

  return options instanceof File ? options.text() : options;
}

/** Reads the image and options for a single job. */
export async function readJobMultipart(
  body: Buffer<ArrayBuffer>,
  contentType: string,
  imageLimit: number,
) {
  const form = await readMultipartForm(body, contentType, 2);
  const image = form.get("image");
  const options = form.get("options");

  if (!(image instanceof File) || options === null || [...form.keys()].length !== 2) malformed();

  if (image.size > imageLimit) {
    throw new JobOptionsError(413, "image_too_large", "The image exceeds the upload size limit.");
  }

  if (!image.size) malformed();

  const recipe = parseJobRecipe(await readMultipartOptions(options));

  return { image, recipe };
}
