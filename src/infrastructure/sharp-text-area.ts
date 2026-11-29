import sharp from "sharp";
import type { Sharp } from "sharp";
import { visibleAlphaBounds } from "../domain/foreground-bounds.ts";
import { planTextArea } from "../domain/text-area.ts";
import type { TextAreaOptions } from "../domain/text-area.ts";
import { materialize, readRgba } from "./sharp-image.ts";

/** Moves the visible subject outside the reserved strip without resizing its pixels. */
export async function reserveTextArea(image: Sharp, options: TextAreaOptions): Promise<Sharp> {
  const { data, raw } = await readRgba(image);

  const { left, top, right, bottom } = visibleAlphaBounds(data, raw) ?? {
    left: 0,
    top: 0,
    right: raw.width,
    bottom: raw.height,
  };

  const subject = { width: right - left, height: bottom - top };
  const margins = planTextArea(subject, options);
  const cropped = sharp(data, { raw }).extract({ left, top, ...subject });

  if (options.background !== "transparent") {
    cropped.flatten({ background: options.background });
  }

  return materialize(cropped.extend({ ...margins, background: options.background }));
}
