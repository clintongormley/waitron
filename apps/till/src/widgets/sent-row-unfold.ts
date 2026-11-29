import { preventTouchContextMenu } from "@waitron/ui";
import { type TemplateResult, css, html, nothing } from "lit";
import { unfolds } from "../state/sent-portions.js";
import type { SentRow } from "../state/sent-sections.js";
import { draftSplitChevron } from "./draft-row.js";
import { sentRowStateWords } from "./sent-row.js";
import { sentServes } from "./sent-row-open.js";
import { OPEN_BORDER, OPEN_MARGIN } from "./row-text.js";

/** The arrow after a sent row that unfolds, or nothing for a row that does not: a mark, not a
 * control of its own, taking the row's press and tap so it does what the row does, the row's
 * button saying whether it is expanded. */
export function unfoldArrow(
  row: SentRow,
  unfolded: boolean,
  press: (event: PointerEvent) => void,
  tap: (event: MouseEvent) => void,
): TemplateResult | typeof nothing {
  if (!unfolds(row)) return nothing;
  return html`<span
    class="sent-row-unfold"
    data-sent-unfold=${row.lead.row.lineId}
    ?data-unfolded=${unfolded}
    aria-hidden="true"
    @pointerdown=${press}
    @contextmenu=${preventTouchContextMenu}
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
  let next = box.nextElementSibling;
  while (next?.matches("[data-sent-portion]")) {
    last = next;
    next = next.nextElementSibling;
  }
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
    -webkit-user-select: none;
    user-select: none;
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
