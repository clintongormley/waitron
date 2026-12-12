import type { ColumnKey } from "./kitchen-columns.js";

/** A board's width and the sizes its columns are measured in, all in px. */
export interface BoardMeasure {
  width: number;
  textPx: number;
  remPx: number;
  tapMinPx: number;
  gapPx: number;
}

/** Open card columns are sized against the board’s body text so larger, wrapping dish names do not change the layout choice. */
export const CARD_COLUMN_TEXT_WIDTHS = 16.5;

/** A column's flex basis in `kitchenBoardStyles`, which Overview keeps and does not grow past. */
export const OVERVIEW_COLUMN_REMS = 11;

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
    else if (key === "overview") need += OVERVIEW_COLUMN_REMS * board.remPx;
    else need += CARD_COLUMN_TEXT_WIDTHS * board.textPx;
  }
  return board.width >= need;
}
