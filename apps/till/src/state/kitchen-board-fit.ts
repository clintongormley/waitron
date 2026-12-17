import type { ColumnKey } from "./kitchen-columns.js";

/** A board's width and the sizes its columns are measured in, all in px. */
export interface BoardMeasure {
  width: number;
  textPx: number;
  remPx: number;
  textScale?: number;
  tapMinPx: number;
  gapPx: number;
}

/** Open card columns are sized against the board’s body text so larger, wrapping dish names do not change the layout choice. */
export const CARD_COLUMN_TEXT_WIDTHS = 16.5;

/** Budget the minimum. Overview shares spare space with the cards up to its cap. */
export const OVERVIEW_MIN_REMS = 11;
export const OVERVIEW_COLUMN_REMS = 250 / 16;

/** Whether the shown columns, in order, fit side by side; `collapsed` among them take a strip. */
export function columnsFit(
  board: BoardMeasure,
  shown: readonly ColumnKey[],
  collapsed: readonly ColumnKey[],
): boolean {
  if (shown.length === 0) return true;
  let need = board.gapPx * (shown.length - 1);
  for (const key of shown) {
    if (collapsed.includes(key)) need += board.tapMinPx;
    else if (key === "overview") need += OVERVIEW_MIN_REMS * board.remPx * (board.textScale ?? 1);
    else need += CARD_COLUMN_TEXT_WIDTHS * board.textPx;
  }
  return board.width >= need;
}
