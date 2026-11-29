import type { AutoCropOptions } from "./auto-crop.ts";
import type { PaletteOptions } from "./color-palette.ts";
import type { ImageDimensions } from "./image.ts";

/** Output-specific maximum dimensions. Resizing preserves aspect ratio and never enlarges. */
export type VariantResize = Readonly<{ width: number; height: number }>;

/** Effects applied in order: Gaussian blur, then pixelation. */
export type VariantEffects = Readonly<{
  blurSigma?: number | undefined;
  pixelBlockSize?: number | undefined;
}>;

type VariantOptions = Readonly<{
  resize?: VariantResize | undefined;
  widths?: readonly number[] | undefined;
  effects?: VariantEffects | undefined;
}>;

/** Encoded byte ceiling and the lowest permitted WebP quality. */
export type WebpBudget = Readonly<{ maxBytes: number; minQuality: number }>;

/**
 * Encoder settings for a variant of the transformed image.
 * The name is a portable filename stem. JPEG uses its background color to flatten transparency.
 */
export type ImageVariant =
  | (Readonly<{ format: "webp"; name: string; quality: number; budget?: WebpBudget | undefined }> &
      VariantOptions)
  | (Readonly<{ format: "avif"; name: string; quality: number }> & VariantOptions)
  | (Readonly<{ format: "png"; name: string; compressionLevel: number }> & VariantOptions)
  | (Readonly<{ format: "jpeg"; name: string; quality: number; background: string }> &
      VariantOptions);

/**
 * A validated step in a pipeline's execution order, discriminated by `type`.
 * Normalization, when present, comes first. The final export encodes every variant from the
 * same transformed image, with optional per-variant resize and effects. Trim padding is a
 * fraction of the foreground bounds on each axis.
 */
export type PipelineStep =
  | Readonly<{ type: "normalize" }>
  | Readonly<{ type: "remove-background"; model: "ben2" }>
  | (Readonly<{ type: "auto-crop" }> & AutoCropOptions)
  | Readonly<{ type: "trim"; padding: number }>
  | Readonly<{ type: "copyright"; text: string }>
  | Readonly<{
      type: "watermark";
      image: string;
      position: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center";
      widthRatio: number;
      opacity: number;
      margin: number;
    }>
  | Readonly<{
      type: "resize";
      width: number;
      height: number;
      fit: "inside" | "contain" | "cover";
      background: string;
    }>
  | Readonly<{
      type: "export";
      variants: readonly ImageVariant[];
      manifest?: boolean | undefined;
      preview?: ExportPreviewAlgorithm | undefined;
      palette?: PaletteOptions | undefined;
    }>;

/** Reserved filename for the optional, versioned export manifest. */
export const exportManifestName = "manifest.json";

/** Algorithm selected for an image placeholder in the export manifest. */
export type ExportPreviewAlgorithm = "thumbhash";

/** Base64 representation of the placeholder bytes, tagged with its algorithm. */
export type ExportPreview = Readonly<{ algorithm: ExportPreviewAlgorithm; value: string }>;

/** Optional pixel analysis attached to an encoded image in the manifest. */
export type ExportImageAnalysis = Readonly<{
  preview?: ExportPreview;
  palette?: readonly string[];
}>;

/** A file in the version 1 manifest, measured after encoding. */
export type ExportManifestFile = Readonly<{ name: string; bytes: number }> &
  (
    | (Readonly<{ kind: "image" }> & ImageDimensions & ExportImageAnalysis)
    | Readonly<{ kind: "srcset" }>
  );

/** Inventory published beside the files it describes. */
export type ExportManifest = Readonly<{ version: 1; files: readonly ExportManifestFile[] }>;

/** Returns the filename used for both collision detection and encoding, including `.jpg` for JPEG. */
export function variantFileName(variant: ImageVariant, width?: number): string {
  const suffix = width === undefined ? "" : `@${width}w`;

  return `${variant.name}${suffix}.${variant.format === "jpeg" ? "jpg" : variant.format}`;
}

/** Returns the predictable output, including the srcset file for a responsive group. */
export function variantOutputName(variant: ImageVariant): string {
  const name = variantFileName(variant);

  return variant.widths ? `${name}.srcset` : name;
}
