import { css, unsafeCSS } from "lit";
import { baseStyles } from "@waitron/ui";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { draftTitleStyles } from "../screens/draft-title.js";
import { orderBillSheetStyles } from "../screens/order-bill-sheet.js";
import { tablePartyActionStyles } from "./table-party-actions.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { allergenChipStyles, dietBadgeStyles } from "./diet-badges.js";
import { draftRowStyles, notOfferedBadgeStyles } from "./draft-row.js";
import { lineExtrasEditorStyles } from "./line-extras-editor.js";
import { nutritionIconStyles } from "./nutrition-icons.js";
import { priceWasStyles } from "./price-was.js";
import { dishSheetStyles } from "./sent-dish-sheet.js";
import { GRIP_WIDTH, OPEN_BORDER, OPEN_INSET, openRowBox } from "./row-text.js";
import { setMenuTagStyles } from "./set-menu-presentation.js";

/** How far a boxed row's content moves in from the row's end: past the box's margin and border,
 * with room for a control's focus ring. */
const BOXED_END = css`calc(${OPEN_INSET} + var(--wt-space-1))`;

export const basketStyles = [
  baseStyles,
  emptyReadMessageStyles,
  nutritionIconStyles,
  setMenuTagStyles,
  dietBadgeStyles,
  lineExtrasEditorStyles,
  priceWasStyles,
  notOfferedBadgeStyles,
  orderBillSheetStyles,
  tablePartyActionStyles,
  draftTitleStyles,
  css`
    :host {
      display: block;
      container-type: inline-size;
    }

    :host([line-details]) wt-button::part(button) {
      min-height: var(--wt-tap-min);
    }

    wt-top-bar {
      position: sticky;
      inset-block-start: 0;
      z-index: 1;
    }

    /* The bar's own padding is part of how far the Counter screen asks the ⋮ to end. */
    :host([counter-ticket]) wt-top-bar > [slot="action"] {
      margin-inline-end: calc(var(--till-counter-bar-end, var(--wt-space-1)) - var(--wt-space-1));
    }

    /* The shared bar caps Back at a third of its width; here the order's title gives way instead. */
    wt-top-bar::part(back) {
      max-inline-size: none;
    }

    @media ${unsafeCSS(LANDSCAPE_PHONE)} {
      wt-top-bar::part(back-label) {
        font-size: var(--wt-font-size-sm);
      }
    }

    .counter-sent-heading {
      grid-column: 1 / -1;
      margin: 0;
      padding: var(--wt-space-2) var(--wt-space-3);
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
      font-weight: var(--wt-font-weight-bold);
    }

    .line-tools:not([hidden]) {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-3);
    }

    .entry {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .entry-body {
      min-width: 0;
    }

    /* How far in a Counter row's text starts: a full row's name where a compact row's quantity
       does. The Counter screen sets --till-counter-row-start. A menu-ended row's
       amber edge is part of it. */
    :host([counter-ticket]) {
      --till-row-start: var(--till-counter-row-start, var(--wt-space-3));
    }
    :host([counter-round]) {
      --till-row-start: var(--till-counter-row-start, var(--wt-space-4));
    }
    :host([counter-ticket]) .order-lines > .entry {
      padding-inline-start: var(--till-row-start);
    }
    :host([counter-ticket]) .order-lines > .entry.period-ended-entry:not([data-open]) {
      padding-inline-start: calc(var(--till-row-start) - var(--wt-space-1));
    }

    /* The row the Cancel sheet is open for, boxed as an opened row is so two identical dishes are
       told apart. The box is drawn behind the row, not as its margin and border, and the row's
       content is moved in from its end by position rather than padding: either would widen the
       basket's end columns for every row. */
    :host .order-lines > .entry[data-cancelling] {
      position: relative;
      isolation: isolate;
      padding-block: calc(var(--wt-space-1) + ${OPEN_BORDER});
    }
    :host .order-lines > .entry[data-cancelling] > * {
      position: relative;
      inset-inline-end: ${BOXED_END};
    }
    /* The name stays where the closed row has it, or --wt-space-3 inside the box's border where
       that is further in. Plus the shift above, which moves the name back toward the start too. */
    :host([counter-ticket]) .order-lines > .entry[data-cancelling],
    :host([counter-ticket]) .order-lines > .entry.draft-row[data-cancelling],
    :host([counter-ticket]) .order-lines > .entry.period-ended-entry[data-cancelling] {
      padding-inline-start: calc(
        max(var(--till-row-start), ${OPEN_INSET} + var(--wt-space-3)) + ${BOXED_END}
      );
    }
    :host .order-lines > .entry[data-cancelling]::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      ${openRowBox}
    }
    /* A menu-ended row's amber edge is drawn inside the box, as an opened row's is. */
    :host .order-lines > .entry.period-ended-entry[data-cancelling] {
      border-inline-start-width: 0;
    }
    :host .order-lines > .entry.period-ended-entry[data-cancelling]::before {
      box-shadow: inset var(--wt-space-1) 0 0 var(--wt-color-warning);
    }

    .entry-end {
      display: flex;
    }

    .line-actions,
    .bill-adjust {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--wt-space-2);
      padding: var(--wt-space-1) 0 var(--wt-space-2);
    }
    :host([counter-ticket]) :is(.entry-body > .line-actions, .bill-adjust) {
      padding-inline-end: var(--wt-space-4);
    }

    .edits-paused {
      margin: 0;
      padding: var(--wt-space-2) var(--wt-space-4);
      color: var(--wt-color-text-muted);
      text-align: center;
    }

    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--wt-space-3);
      padding: var(--wt-space-2) 0;
      border-bottom: 1px solid var(--wt-color-border);
    }

    .line .name {
      flex: 1;
      min-width: min(100%, calc(var(--wt-tap-min) * 3));
      overflow-wrap: anywhere;
    }

    .product-name {
      hyphens: auto;
      /* No hyphen in a word under 8 letters (conventions-ui.md, "A name's language"). */
      hyphenate-limit-chars: 8 auto auto;
    }

    /* The name, or what is slotted in its place, on a row of its own above the line's controls,
       which wrap rather than run past the basket's edge when they do not fit on one row. */
    :host([stacked]) .line {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    :host([stacked]) .line .name {
      flex-basis: 100%;
    }

    :host([stacked]) .line .qty {
      margin-inline-end: auto;
    }

    :host([line-details]) .order-lines {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto max-content auto auto auto;
      column-gap: var(--wt-space-2);
    }
    :host([line-details]) .order-lines > :is(slot, wt-course-heading, .draft-title) {
      grid-column: 1 / -1;
    }
    :host([counter-round]) wt-course-heading::part(mark) {
      color: var(--wt-color-badge-success-text);
      font-size: var(--wt-font-size-md);
    }
    :host([counter-round]) wt-top-bar::part(back-label) {
      font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    }
    :host([line-details]) .entry,
    :host([line-details]) .entry-body,
    :host([line-details]) .line,
    :host([line-details]) .option {
      display: grid;
      grid-template-columns: subgrid;
      column-gap: var(--wt-space-2);
    }
    :host([line-details]) .entry {
      grid-column: 1 / -1;
    }
    :host([line-details]) .entry-body {
      grid-column: 1 / 6;
    }
    :host([line-details]) .entry-end {
      grid-column: 6;
      grid-row: 1;
    }
    :host([line-details]) .entry-body > * {
      grid-column: 1 / -1;
    }
    :host([line-details]) .line .name {
      -webkit-user-select: none;
      user-select: none;
      grid-column: 1;
      min-width: 0;
    }
    :host([line-details]) .line .qty {
      grid-column: 2;
      margin-inline-end: 0;
    }
    /* The name column is too narrow for the mark, so a marked name takes the row and its controls
       drop to the next row, in their own columns. */
    :host([line-details]) .period-ended-entry .line .name {
      grid-column: 1 / -1;
    }
    :host([line-details]) .line-total,
    :host([line-details]) .option-total {
      grid-column: 3;
      text-align: end;
    }
    :host([line-details]) [data-line-detail] {
      grid-column: 4;
    }
    :host([line-details]) .remove,
    :host([line-details]) .remove-gap,
    :host([line-details]) [data-remove-extra] {
      grid-column: 5;
    }
    :host([line-details]) .order-lines > [data-bill-discounts] {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
    }
    :host([line-details]) [data-bill-discounts] > * {
      grid-column: 1 / -1;
    }
    /* A full row's price and × have columns of their own. The foot follows them where every row is
       full, else the compact rows. */
    :host([line-details])
      :is(
        .entry-body,
        .order-lines:has(.entry-body):not(:has(> .draft-row)) > [data-bill-discounts]
      )
      > till-bill-discount-row {
      grid-template-columns: subgrid;
      --till-discount-amount-column: 3;
      --till-discount-x-column: 5;
    }
    :host([line-details]) .option .name,
    :host([line-details]) .line:not(:has(.qty)) .name {
      grid-column: 1 / 3;
      min-width: 0;
    }
    :host([line-details][stacked]) .line .name {
      grid-column: 1 / -1;
    }
    :host([line-details][stacked]) .line .qty {
      grid-column: 1 / 3;
      justify-self: start;
    }
    @container (width < 360px) {
      :host([line-details]) .order-lines {
        grid-template-columns: minmax(0, 1fr) auto max-content;
      }
      :host([line-details]) .entry-body {
        grid-column: 1 / -1;
      }
      :host([line-details]) .entry-end {
        grid-column: 1 / -1;
        grid-row: auto;
      }
      :host([line-details]) .line .name {
        grid-column: 1 / -1;
      }
      :host([line-details]) .option:has([data-cancel-extra]) .name {
        grid-column: 1;
      }
      :host([line-details]) .option [data-cancel-extra] {
        grid-column: 2;
        grid-row: 1;
      }
      :host([line-details]) .line .qty {
        grid-column: 1 / 3;
      }
      :host([line-details]) [data-line-detail] {
        grid-column: 2;
      }
      :host([line-details])
        :is(
          .entry-body,
          .order-lines:has(.entry-body):not(:has(> .draft-row)) > [data-bill-discounts]
        )
        > till-bill-discount-row {
        --till-discount-x-column: 3;
      }
      :host([line-details]) .remove,
      :host([line-details]) .remove-gap,
      :host([line-details]) [data-remove-extra] {
        grid-column: 3;
      }
    }

    .line-after {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--wt-space-2);
    }

    /* The per-line note editor — an inline expander opened by the line's
       Note button, indented under the dish like its option/allergen/diet sub-rows. */
    .line-extras-editor {
      padding: var(--wt-space-2) 0 var(--wt-space-3);
      padding-left: var(--wt-space-4);
    }

    /* The at-a-glance read-out of a line's SET note — indented under the
       dish like the allergen/diet rows, a label plus the value. */
    .line-extras {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--wt-space-1) var(--wt-space-2);
      padding: var(--wt-space-1) 0 var(--wt-space-2);
      padding-left: var(--wt-space-4);
      font-size: var(--wt-font-size-sm);
      color: var(--wt-color-text-muted);
    }

    .line-extras-label {
      font-weight: var(--wt-font-weight-bold);
    }

    .qty {
      color: var(--wt-color-text-muted);
    }

    /* The stepper fits a whole-portion count in the quantity column. */
    .stepper {
      display: inline-flex;
      align-items: center;
      gap: var(--wt-space-2);
    }

    .count {
      min-width: 1.5ch;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }

    .line-total {
      font-variant-numeric: tabular-nums;
    }

    /* Unseen copies of the − and × a dish the kitchen has does not offer, so its count, total and
       Note line up with the rows that keep them whatever width the font gives those buttons. */
    .step-gap,
    .remove-gap {
      visibility: hidden;
    }

    /* The price before an adjustment stands above the price now, so the column stays narrow. */
    .line-total .list-total,
    .option-total .list-total {
      display: block;
    }

    .option {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: center;
      gap: var(--wt-space-3);
      padding: var(--wt-space-1) 0;
      padding-left: var(--wt-space-4);
      color: var(--wt-color-text-muted);
    }

    .option .name {
      overflow-wrap: anywhere;
    }

    /* A discount's words start where its row's name does; an extra's discounts follow its .option,
       so the later rule wins for them. */
    .line ~ till-bill-discount-row {
      --till-discount-inset: 0px;
    }
    .option ~ till-bill-discount-row {
      --till-discount-inset: var(--wt-space-4);
    }

    .option-total {
      font-variant-numeric: tabular-nums;
    }

    .period-ended {
      display: inline-block;
      overflow-wrap: normal;
      color: var(--wt-color-warning);
      font-size: var(--wt-font-size-sm);
      font-weight: var(--wt-font-weight-bold);
    }

    .period-ended-entry {
      padding-inline-start: var(--wt-space-2);
      border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
    }

    ${allergenChipStyles}

    /* A selected extra's OWN allergens/diet, indented under its option
       row, its own list beside the dish's own rows below. The chip/badge look comes from
       the shared .allergen-chip and dietBadgeStyles; only the indent + spacing is basket-specific. */
    .extra-nutrition {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--wt-space-1) var(--wt-space-2);
      padding: 0 0 var(--wt-space-1);
      padding-left: var(--wt-space-4);
      font-size: var(--wt-font-size-sm);
      color: var(--wt-color-text-muted);
    }

    .extra-allergens,
    .extra-diet {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--wt-space-1) var(--wt-space-2);
    }
  `,
  // After orderBillSheetStyles, which brings actionChoiceStyles.
  dishSheetStyles,
  css`
    :host([counter-ticket]) .order-lines > .entry.draft-row[data-grip-box]:not([data-plain]) {
      --grip-inset: calc(var(--till-row-start) - ${GRIP_WIDTH});
      padding-inline-start: var(--grip-inset);
      --till-discount-inset: ${GRIP_WIDTH};
    }
    :host([counter-ticket]) .order-lines > .entry.draft-row[data-grip-box][data-draft-portion] {
      padding-inline-start: calc(var(--till-row-start) - ${GRIP_WIDTH} + var(--wt-space-5));
    }
    [data-draft-dish-sheet] {
      display: contents;
    }
  `,
  draftRowStyles,
];
