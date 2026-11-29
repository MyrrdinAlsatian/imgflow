/** sRGB color adjustments expressed as multipliers. A value of one is neutral. */
export type ColorCorrection = Readonly<{
  brightness: number;
  contrast: number;
  saturation: number;
}>;

/** Inclusive range for each multiplier in the YAML step. */
export const colorCorrectionRange = { min: 0, max: 2 } as const;
