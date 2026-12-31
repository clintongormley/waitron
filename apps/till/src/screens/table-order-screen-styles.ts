import { customItemTileStyles, tillMenuTileStyles } from "../widgets/menu-tiles.js";
import { sentRowStyles } from "../widgets/sent-row.js";
import { tableWarningBandStyles } from "../widgets/table-status.js";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { css, unsafeCSS } from "lit";
import { visuallyHiddenStyles, floorChipStyles, baseStyles } from "@waitron/ui";
import { flagChoiceStyles } from "../widgets/flag-choice.js";
import { dishDetailsWindowStyles } from "../widgets/dish-details-window-styles.js";
import { tableOrderLoadingStyles } from "./table-order-loading.js";
import { tableMenuSheetStyles } from "./table-menu-sheet.js";
import { allergyMarkStyles } from "../widgets/party-allergy-mark.js";
import { nutritionIconStyles } from "../widgets/nutrition-icons.js";
import { tableServicePeriodStyles } from "../widgets/service-period.js";
import { tableActionPanelStyles } from "./table-action-panel.js";
import { includedMenuLabel, ORDER_INLINE } from "../widgets/row-text.js";
import { draftTitleStyles } from "./draft-title.js";
import { draftSlotStyles } from "../widgets/draft-row-open.js";
import { draftSelectingStyles } from "./draft-selecting.js";
import { draftMoveStyles } from "./draft-move.js";
import { draftNewCourseStyles } from "./draft-lift.js";
import { priceWasStyles } from "../widgets/price-was.js";
import { orderLayoutStyles } from "./table-order-layout.js";
import { draftCourseHeadingStyles } from "./draft-course-heading.js";
import { billControlStyles } from "./table-bill-controls.js";
import { orderFootStyles, refusalLineStyles } from "../widgets/order-foot.js";
import { tablePartyMenuStyles } from "./table-party-menu.js";
import { billMoneyNoticeStyles } from "./bill-money-notice.js";
import { orderColumnStyles } from "./order-column-styles.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const tableOrderDetailStyles = css`
  .split-lines {
    display: flex;
    flex-direction: column;
  }
  .split-lines {
    gap: var(--wt-space-2);
  }
  .split-summary,
  .split-note {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .split-summary {
    font-weight: var(--wt-font-weight-bold);
  }
  .split-note {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .split-counts {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
    --wt-count-row-inset: 0;
  }
  .serve-dialog {
    --wt-count-row-inset: 0;
  }
  .allergy-heading {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    min-width: 0;
  }
  .allergy-summary {
    flex: 1;
    overflow-wrap: anywhere;
    color: var(--wt-color-danger);
  }
  .modifier-answer,
  .line-note {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

export const tableOrderScreenStyles = css`
  /* Isolated so nothing raised inside the screen, the dock included, paints over an overlay
     the shell lays over it. */
  :host {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    padding-inline: var(--wt-screen-edge, 0px);
    isolation: isolate;
  }

  .screen-head {
    display: contents;
  }

  .screen:not(.columns) .screen-head {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }
  .screen
    .screen-head:not(
      :has(
        > :not(.allergy-line, till-table-warning-band),
        > .allergy-line > *,
        > till-table-warning-band[data-warning-visible]
      )
    ) {
    display: var(--empty-order-head-display, flex);
    margin-block-end: var(--empty-order-head-margin, calc(-1 * var(--wt-space-4)));
  }
  .columns {
    --empty-order-head-display: none;
  }
  .screen:not(.columns):has(.draft-pane:not([hidden]) > .order-lead) {
    --empty-order-head-margin: calc(-2 * var(--wt-space-4));
  }

  .screen {
    --screen-inline: ${ORDER_INLINE};
    --order-row-inset: calc(var(--wt-space-3) + var(--wt-space-2));
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
    flex: 1 0 auto;
    padding: var(--wt-space-4) var(--screen-inline);
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .screen {
      --screen-inline: 0px;
    }
  }

  .order-screen-heading {
    ${visuallyHiddenStyles}
  }

  .screen.columns:has(
      till-sent-orders:not([data-empty]),
      [data-sent-fallback],
      [data-waiting-order]
    )
    :is(.draft-pane, .order-dock) {
    background: var(--wt-color-bg);
  }

  .bill-gone {
    margin: 0;
    padding: var(--wt-space-2) var(--wt-space-3);
  }
  .bill-gone [data-allergy] {
    color: var(--wt-color-danger);
  }
  .bill-gone strong {
    display: block;
    padding-block-end: var(--wt-space-2);
  }
  .bill-gone strong + strong:not([data-allergy]) {
    display: inline-block;
    padding-block-end: var(--wt-space-1);
  }
  .print-problem {
    display: flex;
    align-items: center;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    padding: var(--wt-space-2) var(--wt-space-3);
    padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    min-height: calc(var(--wt-tap-min) + 2 * var(--wt-space-2));
    border-bottom: 1px solid var(--wt-color-border);
    background: var(--wt-color-notice-warning-tint);
    color: var(--wt-color-notice-text);
  }

  .menu-sheet-notices .print-problem {
    border: none;
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
  }

  .print-problem[data-print-problem-sent] {
    background: var(--wt-color-notice-info-tint);
  }

  .print-problem svg {
    flex: none;
    width: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    height: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    color: var(--wt-color-warning);
  }

  .print-problem[data-print-problem-sent] svg {
    color: var(--wt-color-notice-info-mark);
  }

  .print-problem-text {
    flex: 1 1 0;
    min-inline-size: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .print-problem wt-button {
    flex: none;
  }

  .print-problem-title {
    display: block;
    font-size: var(--wt-text-control-font-size);
    font-weight: var(--wt-font-weight-bold);
  }

  .print-problem-line {
    color: var(--wt-color-notice-hint);
    font-size: var(--wt-font-size-sm);
  }

  .layout {
    display: flex;
    flex: 1 0 auto;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--wt-space-4);
  }

  .line-total {
    font-variant-numeric: tabular-nums;
  }

  .total-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--wt-space-3);
    padding-block-start: var(--wt-space-2);
    border-block-start: 1px solid var(--wt-color-border);
  }

  .order-dock [data-party-outstanding-row] {
    padding-block: var(--wt-space-2);
    padding-inline: var(--order-row-inset);
  }

  .draft-pane :is(.bill-order-totals:not([data-overpaid]), .total-row) {
    --amount-inset-adjustment: calc(var(--order-row-inset) - var(--order-pane-inset));
    margin-inline: min(0px, var(--amount-inset-adjustment));
    padding-inline: max(0px, var(--amount-inset-adjustment));
  }

  .draft-pane .bill-order-totals:has(> [data-first-read-failed]) {
    --order-row-inset: var(--wt-space-3);
  }

  .total-row .label {
    color: var(--wt-color-text-muted);
  }

  .total-row .amount {
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  .sent-fallback {
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    padding: var(--wt-space-3);
    margin-bottom: var(--wt-space-3);
  }

  .sent-fallback ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .sent-fallback li ul {
    padding-inline-start: var(--wt-space-3);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .sent-fallback-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-3);
    padding-block: var(--wt-space-2);
  }

  /* With a discount on the bill, prices keep the ×'s column clear, which runs over this box's own
     inset to where the foot's does. */
  .sent-fallback {
    --fallback-inset: calc(var(--wt-space-3) + var(--wt-field-line-width));
  }
  .screen:has(till-bill-discount-row) .sent-fallback-row {
    padding-inline-end: calc(var(--wt-tap-min) - var(--fallback-inset));
  }
  .sent-fallback till-bill-discount-row {
    margin-inline-end: calc(-1 * var(--fallback-inset));
  }

  .sent-fallback-name {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .sent-fallback-price {
    flex: 0 0 auto;
    font-variant-numeric: tabular-nums;
  }

  .sent-fallback-price:has([data-in-menu]) {
    ${includedMenuLabel}
  }
  .sent-fallback-price [data-in-menu] {
    color: var(--wt-color-text-muted);
  }

  .finish-refusal {
    border-block-start: 1px solid var(--wt-color-border);
    --wt-form-message-margin: var(--wt-space-4) 0 var(--wt-space-2);
    display: flex;
    flex-direction: column;
    padding-inline: var(--order-row-inset);
    padding-block-end: var(--wt-space-2);
  }

  .bill-printed,
  .invoice-fallback {
    margin: var(--wt-space-2) 0 0;
  }

  .finish-refusal-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  .action-options {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .draft-sections {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }
  .draft-sections[data-ruled] {
    padding-top: var(--wt-space-3);
    border-top: 1px solid var(--wt-color-border);
  }

  .draft-row-select {
    touch-action: none;
    user-select: none;
  }

  /* No boxes of their own; the pane's gap spaces their parts. */
  [data-round-controls],
  .round-bar {
    display: contents;
  }

  .draft-routing-warning {
    display: flex;
    align-items: baseline;
    gap: var(--wt-space-2);
  }
  .draft-routing-warning > span {
    color: var(--wt-color-warning);
  }
  .draft-routing-warning till-dead-ends-section {
    flex: 1;
    min-width: 0;
  }
  .draft-line-tools {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--wt-space-3);
    min-width: 0;
    max-width: 100%;
  }

  [data-flag-warning] {
    color: var(--wt-color-warning);
  }

  /* Nothing sent: no box, so no gap above the first course. */
  [data-sent-orders]:not(:has(> :not(till-sent-orders[data-empty], [data-spoken-totals]))) {
    display: none;
  }

  /* Keeps its hidden line inside the order's own scrolling: below a long order, it would make the
     page itself scroll. */
  [data-spoken-totals] {
    position: relative;
  }

  [data-waiting-order] {
    --sent-row-bleed: var(--order-pane-inset);
  }
  [data-waiting-order] > wt-course-heading {
    margin-inline: calc(-1 * var(--order-pane-inset));
  }
  [data-waiting-order] > wt-button {
    margin-block-start: var(--wt-space-2);
  }
  [data-waiting-order] .sent-row {
    color: var(--wt-color-text);
  }
  [data-waiting-order] .sent-row-open {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .order-dishes {
    display: contents;
  }

  .order-dishes:has(
      > [data-sent-orders]
        > :is(till-sent-orders:not([data-empty]), [data-sent-fallback], [data-waiting-order])
    )
    .round-bar
    > till-basket {
    display: none;
  }

  .order-dishes:has(.draft-title:not([data-empty]))
    > [data-sent-orders]:has(> till-sent-orders:not([data-empty])) {
    --sent-panel-padding-end: 0px;
    margin-block-end: calc(-1 * var(--order-pane-gap));

    &::after {
      content: "";
      display: block;
      box-sizing: content-box;
      block-size: 14px;
      margin-inline: calc(-1 * var(--order-pane-inset));
      border-block-end: 1px solid var(--wt-color-border);
      background: var(--wt-color-bg);
    }
  }

  .draft-title:not([data-empty]) {
    margin-inline: calc(-1 * var(--order-pane-inset));
  }

  .draft-sections > .draft-title {
    margin-block-end: calc(-1 * var(--wt-space-3));
  }

  /* The order pane still needs its accessible name and return-focus target when empty. */
  .draft-title[data-empty] {
    ${visuallyHiddenStyles}
  }

  .draft-title[data-pay-first] {
    color: var(--wt-color-text-muted);
  }

  .other-draft {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--wt-space-2);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }

  .other-draft-title {
    margin: 0;
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }

  .other-draft-lines {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-wrap: anywhere;
  }

  .other-draft-name {
    font-weight: var(--wt-font-weight-bold);
  }

  /* A draft being sent takes no edit until the answer comes back; the status line says why.
     The order's wrapper draws no box, so its parts are faded one by one. */
  [data-round-controls][inert] .round-bar > * {
    opacity: var(--wt-opacity-disabled);
  }

  .round-sending {
    margin: 0;
    padding-top: var(--wt-space-3);
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-bold);
  }

  /* A line revealed at the scroll area's foot stops above the stuck dock rather than under it.
     The dock's height depends on how its buttons lay out, so the screen measures it. */
  .draft-pane .bill-order-totals,
  .round-bar till-basket::part(entry) {
    scroll-margin-block-end: var(--order-dock-size, 0px);
  }
  /* An opened row's box keeps a space clear above the dock. */
  .round-bar till-basket::part(opened-entry) {
    scroll-margin-block-end: calc(var(--order-dock-size, 0px) + var(--wt-space-2));
  }

  till-sent-orders::part(opened-row) {
    scroll-margin-block-end: calc(var(--order-dock-size, 0px) + var(--wt-space-2));
  }
  /* Less than the box's, so on a sideways phone the box's line sits lower under the top bar. */
  till-sent-orders::part(opened-serve) {
    scroll-margin-block-end: calc(var(--order-dock-size, 0px) + var(--wt-space-1));
  }
`;

export const tableOrderStyleSheets = [
  sentRowStyles,
  orderLayoutStyles,
  orderFootStyles,
  priceWasStyles,
  billControlStyles,
  draftSlotStyles,
  tablePartyMenuStyles,
  tableActionPanelStyles,
  emptyReadMessageStyles,
  billMoneyNoticeStyles,
  ...tableOrderLoadingStyles,
  tableWarningBandStyles,
  ...refusalLineStyles,
  flagChoiceStyles,
  dishDetailsWindowStyles,
  floorChipStyles,
  draftNewCourseStyles,
  draftMoveStyles,
  draftCourseHeadingStyles,
  tableOrderDetailStyles,
  baseStyles,
  nutritionIconStyles,
  allergyMarkStyles,
  tableServicePeriodStyles,
  tableMenuSheetStyles,
  tillMenuTileStyles,
  customItemTileStyles,
  tableOrderScreenStyles,
  orderColumnStyles,
  draftTitleStyles,
  draftSelectingStyles,
];
