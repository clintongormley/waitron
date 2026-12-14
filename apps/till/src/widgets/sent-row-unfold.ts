import { preventTouchContextMenu } from "@waitron/ui";
import { type TemplateResult, css, html, nothing } from "lit";
import { t } from "../i18n/t.js";
import { unfolds } from "../state/sent-portions.js";
import type { SentRow } from "../state/sent-sections.js";
import { draftSplitChevron } from "./draft-row.js";
import { OPEN_BORDER, OPEN_MARGIN, openPortionRowStyles, portionRowStyles } from "./row-text.js";

/** The arrow changes which portions the list shows. The dish's row opens its sheet. */
export function unfoldArrow(
  row: SentRow,
  unfolded: boolean,
  tap: (event: MouseEvent) => void,
): TemplateResult | typeof nothing {
  if (!unfolds(row)) return nothing;
  return html`<button
    type="button"
    class="sent-row-unfold"
    data-sent-unfold=${row.lead.row.lineId}
    ?data-unfolded=${unfolded}
    aria-expanded=${unfolded}
    aria-label=${`${t("table.split_group_line")} · ${row.lead.row.name}`}
    @contextmenu=${preventTouchContextMenu}
    @click=${tap}
  >
    <span class="sent-row-unfold-line">${draftSplitChevron()}</span>
  </button>`;
}

export const sentUnfoldStyles = css`
  /* The row's line takes its content's height and is centred in the row; the arrow spans the
     dish's line, at least 44 px tall. */
  .sent-row:has(> .sent-row-unfold) {
    align-content: center;
  }
  .sent-row:has(> .sent-row-unfold) > [data-sent-dish-sheet] {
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
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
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
    ${portionRowStyles}
  }
  .sent-portion[data-open] {
    ${openPortionRowStyles}
  }
`;
