import {
  type Decimal,
  MONEY_SCALE,
  compareDecimal,
  decimal,
  divideDecimal,
  multiplyDecimal,
  negateDecimal,
  subtractDecimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import { type TemplateResult, css, html, nothing } from "lit";
import type { SentSlice } from "../state/sent-panel.js";
import { type SentRow, sentPortionId, toRow } from "../state/sent-sections.js";
import { draftSplitChevron } from "./draft-row.js";
import { sentRowStateWords } from "./sent-row.js";
import { sentServes } from "./sent-row-open.js";
import { OPEN_BORDER, OPEN_MARGIN } from "./row-text.js";

/** A row of more than one whole portion, none weighed or cancelled but charged, unfolds into rows
 * of one. */
export function unfolds(row: SentRow): boolean {
  return (
    row.state !== "cancelled_charged" &&
    Number(row.quantity) > 1 &&
    row.slices.every(
      (slice) =>
        slice.row.unitPrecision === 0 &&
        slice.row.countsWholePortions !== false &&
        /^\d+$/.test(slice.quantity),
    )
  );
}

const ZERO = decimal("0");
const CENT = decimal("0.01");

/** `total`, in whole cents, over `count` to the cent, rounded toward zero. */
function share(total: Decimal, count: Decimal): Decimal {
  if (compareDecimal(total, ZERO) < 0) return negateDecimal(share(negateDecimal(total), count));
  const each = divideDecimal(total, count, MONEY_SCALE);
  return compareDecimal(multiplyDecimal(each, count), total) > 0
    ? subtractDecimal(each, CENT)
    : each;
}

/** `total` shared between `count` dishes to the cent, rounded toward zero, the last taking what
 * is left, so no dish's sign differs from the total's. */
export function shareAmong(total: Decimal, count: number): Decimal[] {
  const each = share(total, decimal(String(count)));
  const last = subtractDecimal(total, multiplyDecimal(each, decimal(String(count - 1))));
  return Array.from({ length: count }, (_, index) => (index === count - 1 ? last : each));
}

/** An unfolded row's portions, each a row of one: a line's served portions before its unserved
 * ones, and its price shared between them by `shareAmong`. */
export function sentPortions(row: SentRow): SentRow[] {
  const lines = new Map<string, SentSlice[]>();
  for (const slice of row.slices) {
    const id = sentPortionId(slice);
    lines.set(id, [...(lines.get(id) ?? []), slice]);
  }
  return [...lines].flatMap(([id, slices]) => {
    const count = slices.reduce((total, slice) => total + Number(slice.quantity), 0);
    const amounts = shareAmong(sumDecimals(slices.map((slice) => decimal(slice.amount))), count);
    const kinds = slices.flatMap((slice) => Array<SentSlice>(Number(slice.quantity)).fill(slice));
    return kinds.map((slice, index) => ({
      ...toRow([
        {
          ...slice,
          quantity: "1",
          amount: toScale(amounts[index]!, MONEY_SCALE),
        },
      ]),
      id: `${id}#${index}`,
    }));
  });
}

/** The arrow after a sent row that unfolds, or nothing for a row that does not: a mark, not a
 * control of its own, so a tap on it is the row's tap and the row's button says whether it is
 * expanded. */
export function unfoldArrow(
  row: SentRow,
  unfolded: boolean,
  tap: (event: MouseEvent) => void,
): TemplateResult | typeof nothing {
  if (!unfolds(row)) return nothing;
  return html`<span
    class="sent-row-unfold"
    data-sent-unfold=${row.lead.row.lineId}
    ?data-unfolded=${unfolded}
    aria-hidden="true"
    @click=${tap}
    ><span class="sent-row-unfold-line">${draftSplitChevron()}</span></span
  >`;
}

/** What an opened row of several dishes with nothing to serve says beside More, on its box's own
 * line, the arrow keeping the end of the dish's line; otherwise nothing. */
export const boxState = (row: SentRow, now: number, heldNow: number | undefined) =>
  unfolds(row) && sentServes(row).length === 0 ? sentRowStateWords(row, now, heldNow) : undefined;

/** The last of the rows of one drawn under an opened row's `box`, if any. */
export function portionsBelow(box: Element): Element | undefined {
  let last: Element | undefined;
  if (box.matches("[data-sent-portion]")) return undefined;
  for (let next = box.nextElementSibling; next?.matches("[data-sent-portion]");)
    [last, next] = [next, next.nextElementSibling];
  return last;
}

export const sentUnfoldStyles = css`
  /* The row's line takes its content's height and is centred in the row; the arrow spans the
     dish's line, at least 44 px tall. */
  .sent-row:has(> .sent-row-unfold) {
    align-content: center;
  }
  .sent-row:has(> .sent-row-unfold) > .sent-row-open {
    align-self: baseline;
  }
  .sent-row-unfold {
    grid-row: 1;
    grid-column: 3;
    justify-self: end;
    align-self: stretch;
    display: grid;
    grid-template-rows: subgrid;
    justify-items: center;
    width: var(--wt-tap-min);
    min-height: var(--wt-tap-min);
    margin: 0;
    padding: 0;
    cursor: pointer;
  }
  /* The icon centres on an empty line of the name's size, whose baseline the dish line's first
     line sets, as the price's is, so it stays level with the price however many lines follow. */
  .sent-row-unfold-line {
    align-self: baseline;
    display: grid;
    place-items: center;
    font-size: var(--wt-font-size-lg);
  }
  .sent-row-unfold-line::before {
    content: "\\200b";
  }
  .sent-row-unfold-line::before,
  .sent-row-unfold-line > wt-icon {
    grid-area: 1 / 1;
  }
  .sent-row-unfold wt-icon {
    color: var(--wt-color-text-muted);
  }
  .sent-row-unfold[data-unfolded] wt-icon {
    color: var(--wt-color-primary);
    transform: rotate(180deg);
  }
  /* Inside an opened box the arrow keeps the closed rows' place, over the box's margin and edge. */
  .sent-row[data-open] .sent-row-unfold {
    margin-inline-end: calc(-1 * (${OPEN_MARGIN} + ${OPEN_BORDER}));
  }
  .sent-portion {
    padding-inline-start: var(--wt-space-5);
    background: var(--wt-color-bg);
  }
  .sent-portion[data-open] {
    margin-inline-start: calc(var(--wt-space-5) + ${OPEN_MARGIN});
    padding-inline-start: 0;
    background: var(--wt-color-surface);
  }
`;
