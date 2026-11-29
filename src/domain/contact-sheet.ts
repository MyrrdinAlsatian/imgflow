/** Grid geometry for each page of a contact sheet. */
export type ContactSheetOptions = Readonly<{
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  gap: number;
  background: string;
}>;

export const contactSheetLimits = Object.freeze({
  maxPageDimension: 4096,
  maxColumns: 12,
  maxRows: 12,
});

/** Computes the exact page dimensions from its cells and interior gutters. */
export function contactSheetDimensions({
  columns,
  rows,
  cellWidth,
  cellHeight,
  gap,
}: ContactSheetOptions) {
  return {
    width: columns * cellWidth + (columns - 1) * gap,
    height: rows * cellHeight + (rows - 1) * gap,
  };
}

/** Computes page count from the original order, including slots for failed images. */
export function contactSheetPageCount(count: number, options?: ContactSheetOptions): number {
  return options ? Math.ceil(count / (options.columns * options.rows)) : 0;
}

/** Returns the stable output filename for a one-based page number. */
export function contactSheetFileName(page: number): string {
  return `contact-${String(page).padStart(4, "0")}.webp`;
}

/** Maps a zero-based item index to its one-based row and column and its pixel placement. */
export function contactSheetPlacement(index: number, options: ContactSheetOptions) {
  const cell = index % (options.columns * options.rows);
  const row = Math.floor(cell / options.columns);
  const column = cell % options.columns;

  return {
    row: row + 1,
    column: column + 1,
    left: column * (options.cellWidth + options.gap),
    top: row * (options.cellHeight + options.gap),
  };
}
