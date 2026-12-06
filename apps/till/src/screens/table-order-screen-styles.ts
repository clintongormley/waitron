import { css, unsafeCSS } from "lit";
import { visuallyHiddenStyles, floorChipStyles, formMessageStyles, baseStyles } from "@waitron/ui";
import { flagChoiceStyles } from "../widgets/flag-choice.js";
import { dishDetailsWindowStyles } from "../widgets/dish-details-window-styles.js";
import { tableOrderLoadingStyles } from "./table-order-loading.js";
import { tableSetMenuViewStyles } from "./table-set-menu-views.js";
import { tableMenuSheetStyles } from "./table-menu-sheet.js";
import { allergyMarkStyles } from "../widgets/party-allergy-mark.js";
import { nutritionIconStyles } from "../widgets/nutrition-icons.js";
import { tableServicePeriodStyles } from "../widgets/service-period.js";
import { tableActionPanelStyles } from "./table-action-panel.js";
import { draftSlotStyles } from "../widgets/draft-row-open.js";
import { draftSelectingStyles } from "./draft-selecting.js";
import { draftMoveStyles } from "./draft-move.js";
import { draftNewCourseStyles } from "./draft-lift.js";
import { tableTargetStyles } from "../widgets/table-targets.js";
import { priceWasStyles } from "../widgets/price-was.js";
import { orderLayoutStyles } from "./table-order-layout.js";
import { undoBarStyles } from "./draft-undo.js";
import { draftCourseHeadingStyles } from "./draft-course-heading.js";
import { guestsStepperStyles } from "../widgets/guest-count.js";
import { billControlStyles } from "./table-bill-controls.js";
import { orderFootStyles } from "../widgets/order-foot.js";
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
  .error-part {
    display: block;
  }
  .error-action {
    display: block;
    margin-top: var(--wt-space-2);
  }
  .split-counts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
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

  .width-probe {
    height: 0;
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
  .screen .screen-head:not(:has(> :not(.allergy-line), > .allergy-line > *)) {
    display: none;
  }

  .screen {
    --screen-inline: var(--wt-space-4);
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

  .head-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .head-bill-controls {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    /* A basis free of the bill's amount, so its arrival never wraps the dining choice. */
    flex: 1 1 calc(var(--wt-row-menu-min-width) + var(--wt-space-2) + var(--wt-tap-min));
    min-width: 0;
  }
  .head-bill-controls .bill-switcher {
    flex: 1;
    min-width: 0;
  }

  .bill-gone {
    margin: 0;
    padding: var(--wt-space-2) var(--wt-space-3);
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
    font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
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

  /* Three buttons do not fit on one line of the dialog at phone width, so they wrap rather than
     squeeze their labels onto two lines each. */
  .cancel-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
  }

  .line-total {
    font-variant-numeric: tabular-nums;
  }

  .pay-unsent {
    margin: var(--wt-space-2) 0 0;
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-danger);
    border-radius: var(--wt-radius-md);
  }

  .empty {
    margin: 0;
    color: var(--wt-color-text-muted);
  }

  .total-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--wt-space-3);
    padding-top: var(--wt-space-2);
    border-top: 1px solid var(--wt-color-border);
  }

  .total-row .label {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-bold);
  }

  .total-row .amount {
    font-size: var(--wt-font-size-xl);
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

  .sent-fallback-name {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .sent-fallback-price {
    flex: 0 0 auto;
    font-variant-numeric: tabular-nums;
  }

  .finish-refusal {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: var(--wt-space-2) 0 0;
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-danger);
    border-radius: var(--wt-radius-md);
    scroll-margin-block-end: calc(var(--order-dock-size, 0px) + var(--wt-space-2));
  }

  .bill-printed,
  .invoice-fallback {
    margin: var(--wt-space-2) 0 0;
  }

  .finish-refusal-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
  }

  .action-options {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .split-stepper {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--wt-space-2);
  }

  .split-count {
    min-width: 3ch;
    text-align: center;
    font-variant-numeric: tabular-nums;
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

  .draft-family-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 100%;
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-4);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: transparent;
    color: var(--wt-color-text);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    cursor: pointer;
    text-align: start;
    overflow-wrap: anywhere;
    -webkit-user-select: none;
    user-select: none;
  }

  .draft-family-header:hover {
    background: var(--wt-color-surface-raised);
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

  /* An ordinary table's courses start the order; the heading only names it and takes focus. */
  /* Positioned, so the hidden heading's box scrolls with the order. */
  .draft-head[data-names-only] {
    position: relative;
    height: 0;
  }
  .draft-head[data-names-only] > .draft-title,
  .draft-sections > .draft-title {
    ${visuallyHiddenStyles}
    margin: 0;
  }

  /* Nothing sent: no box, so no gap above the first course. */
  [data-sent-orders]:not(:has(> :not(till-sent-orders[data-empty]))) {
    display: none;
  }

  .draft-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
  }

  .draft-title {
    margin: 0;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .draft-title[data-pay-first] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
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
  orderLayoutStyles,
  undoBarStyles,
  orderFootStyles,
  priceWasStyles,
  billControlStyles,
  tableSetMenuViewStyles,
  tablePartyMenuStyles,
  tableActionPanelStyles,
  billMoneyNoticeStyles,
  ...tableOrderLoadingStyles,
  guestsStepperStyles,
  formMessageStyles,
  flagChoiceStyles,
  dishDetailsWindowStyles,
  floorChipStyles,
  draftSlotStyles,
  draftNewCourseStyles,
  draftMoveStyles,
  draftCourseHeadingStyles,
  tableOrderDetailStyles,
  baseStyles,
  nutritionIconStyles,
  allergyMarkStyles,
  tableServicePeriodStyles,
  tableMenuSheetStyles,
  tableTargetStyles,
  tableOrderScreenStyles,
  orderColumnStyles,
  draftSelectingStyles,
];
