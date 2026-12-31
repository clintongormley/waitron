import { tablePartyActionStyles } from "../widgets/table-party-actions.js";
import { firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { orderBillSheetStyles } from "./order-bill-sheet.js";
import { css, unsafeCSS } from "lit";
import { baseStyles, floorChipStyles } from "@waitron/ui";
import { sentRowStyles } from "../widgets/sent-row.js";
import { billMoneyNoticeStyles } from "./bill-money-notice.js";
import { tableMenuSheetStyles } from "./table-menu-sheet.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { customItemTileStyles, tillMenuTileStyles } from "../widgets/menu-tiles.js";
import { draftSlotStyles } from "../widgets/draft-row-open.js";
import { orderColumnShared, orderColumnStyles } from "./order-column-styles.js";
import { refusalLineStyles } from "../widgets/order-foot.js";
import { orderNumberStyles } from "../widgets/order-number.js";
import {
  ORDER_END,
  PHONE_ORDER_END,
  PHONE_SENT_QUANTITY_START,
  SENT_QUANTITY_START,
  WIDE_ORDER_INLINE,
  WIDE_SENT_QUANTITY_START,
} from "../widgets/row-text.js";

export const counterScreenStyles = [
  tablePartyActionStyles,
  baseStyles,
  ...sentRowStyles,
  firstReadNoticeStyles,
  orderBillSheetStyles,
  floorChipStyles,
  billMoneyNoticeStyles,
  draftSlotStyles,
  tableMenuSheetStyles,
  ...refusalLineStyles,
  tillMenuTileStyles,
  customItemTileStyles,
  orderNumberStyles,
  orderColumnStyles,
  orderColumnShared(
    ":host([wide]) .sale-grid",
    ":host([wide]) till-tender-pay::part(order-foot)",
    ":host([wide]) .sale-grid",
  ),
  css`
    wt-dialog .order-preview > ul {
      padding-inline-start: 0;
    }
    .collection-summary {
      --wt-menu-row-padding-end: var(--till-counter-bar-end);
    }
    .collection-summary::part(label) {
      font-weight: var(--wt-font-weight-bold);
    }
    .collection-summary::part(trailing) {
      color: inherit;
    }

    :host {
      display: block;
      box-sizing: border-box;
      height: 100%;
      padding: 0 var(--wt-screen-edge, 0px);
    }

    :host([data-live-ticket]:not([wide])),
    :host([data-counter-floor]) {
      padding-inline: 0;
    }

    :host > .screen {
      height: 100%;
      min-height: 0;
    }
    :host > .screen:not(.columns) {
      display: flex;
      flex-direction: column;
    }

    .sent-list .sent-row {
      grid-template-columns: var(--till-counter-row-start) minmax(0, 1fr) var(
          --till-counter-bar-end
        );
    }
    .sent-list [data-set-menu] :is(.row-name, .row-price) {
      font-weight: var(--wt-font-weight-bold);
    }
    .sent-list [data-set-menu-dish] {
      padding-inline-start: var(--wt-space-5);
    }
    .screen[data-order-id] .layout {
      flex: 1;
      min-height: 0;
      overflow: auto;
    }
    /* Every dish here is sent, so the whole pane is the sent rows' colour, to its edges. */
    .screen.columns[data-order-id] .draft-pane {
      padding: 0;
      background: var(--wt-color-bg);
    }
    .body.grid-body {
      display: flex;
      flex-direction: column;
      padding: var(--wt-space-4);
      flex: 1;
      min-height: 0;
    }

    .sale-grid:not(.screen) {
      display: grid;
      grid-template-columns: minmax(0, 1fr) var(--order-column-width);
      grid-template-rows: minmax(0, 1fr) auto auto;
      flex: 1;
      min-height: 0;
    }
    .sale-grid .browsing:not(.menu-sheet) {
      padding: 0;
    }
    .sale-grid .browsing:not(.menu-sheet)::part(body) {
      overflow: visible;
    }
    .sale-grid .layout,
    .sale-grid .ordering {
      display: contents;
    }
    .sale-grid .basket-cell {
      padding: 0;
      min-height: 0;
      min-width: 0;
    }
    .sale-grid > div {
      min-width: 0;
      min-height: 0;
    }
    .menu-cell {
      grid-column: 1;
      grid-row: 1 / -1;
      overflow: auto;
      /* Room inside the scrolling box for a help badge hung over its first part's top corner. */
      padding-block-start: calc(var(--wt-help-badge-target) / 2);
    }
    .basket-cell {
      overscroll-behavior: contain;
      background: var(--wt-color-surface);
      border-inline-start: var(--wt-field-line-width) solid var(--wt-color-border);
      grid-column: 2;
      grid-row: 1;
      overflow: auto;
      scroll-padding-block-start: calc(var(--wt-tap-min) + var(--wt-space-3));
    }
    .basket-cell[data-counter-paid-pane] {
      grid-row: 1 / -1;
      overflow: hidden;
    }
    :host(:not([wide])) .basket-cell[data-draft-pane],
    .basket-cell[data-counter-round],
    .basket-cell[data-counter-round] .total-cell {
      background: var(--wt-color-bg);
    }
    .order-title {
      display: block;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: var(--wt-font-size-lg);
    }
    till-basket::part(sent-entry) {
      color: var(--wt-color-text-muted);
    }
    .counter-heading {
      font-size: clamp(var(--wt-font-size-sm), 3.5cqi, var(--wt-font-size-lg));
      white-space: normal;
      overflow-wrap: anywhere;
    }
    :host(:not([wide])) .payment-cell:has(> .undo-bar) {
      background: var(--wt-color-bg);
    }
    .total-cell,
    .payment-cell {
      background: var(--wt-color-surface);
    }
    .total-cell {
      grid-column: 2;
      grid-row: 2;
    }
    .not-cheapest {
      margin: 0;
      padding: 0 var(--wt-space-4) var(--wt-space-3);
      font-family: var(--wt-font-family);
      font-size: var(--wt-font-size-md);
      color: var(--wt-color-text-muted);
    }
    .payment-cell {
      grid-column: 2;
      grid-row: 3;
    }
    .basket-cell > .bill-money-actions {
      padding-block: var(--wt-space-2);
    }
    .basket-cell > .bill-money-actions,
    .basket-cell > .bill-order-totals {
      padding-inline: var(--wt-space-3);
    }
    .pay-rest {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-3);
      margin-bottom: var(--wt-space-3);
      font-family: var(--wt-font-family);
      font-size: var(--wt-font-size-md);
      color: var(--wt-color-text);
    }
    .pay-rest p {
      margin: 0;
      font-weight: var(--wt-font-weight-bold);
    }

    :host([wide]) .body.grid-body {
      padding: 0;
    }
    :host([wide]) .sale-grid {
      margin-inline: calc(-1 * var(--wt-screen-edge, 0px));
    }
    :host([wide]) .menu-cell {
      background: var(--wt-color-surface);
      padding-inline: calc(var(--wt-screen-edge, 0px) + var(--wt-space-4)) var(--wt-space-4);
    }
    /* What the held grid covers must not show through the menu. */
    :host([wide]) .sale-grid[data-keyboard-band] {
      background: var(--wt-color-bg);
    }

    .basket-cell[data-head-scrolls] {
      scroll-padding-block-start: 0;
    }
    .basket-cell[data-head-scrolls] till-basket::part(top-bar) {
      position: static;
    }

    @media ${unsafeCSS(LANDSCAPE_PHONE)} {
      .body.grid-body {
        padding-block: 0;
      }
    }

    :host(:not([wide])) .body.grid-body {
      padding-inline: 0;
    }
    :host([data-live-ticket]:not([wide])) .body.grid-body {
      padding-block: 0;
    }
    /* The Counter starts its rows' quantity where the table screen starts a sent row's, and ends
       its ⋮ where the table screen ends its bill's. */
    :is(till-basket, .sent-list, .collection-summary) {
      --till-counter-row-start: ${WIDE_SENT_QUANTITY_START};
      --till-counter-bar-end: ${WIDE_ORDER_INLINE};
    }
    :host(:not([wide])) :is(till-basket, .sent-list, .collection-summary) {
      --till-counter-row-start: ${SENT_QUANTITY_START};
      --till-counter-bar-end: ${ORDER_END};
    }
    @media ${unsafeCSS(PHONE_WIDTH)} {
      :host(:not([wide])) :is(till-basket, .sent-list, .collection-summary) {
        --till-counter-row-start: ${PHONE_SENT_QUANTITY_START};
        --till-counter-bar-end: ${PHONE_ORDER_END};
      }
    }
    :host(:not([wide])) .sale-grid {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    :host(:not([wide])) .menu-cell {
      overflow: visible;
      padding-block-start: 0;
    }
    :host(:not([wide])) .menu-sheet-room {
      /* Unlike the table's sheet, this room is fixed to the whole window. */
      --menu-sheet-bottom: max(var(--wt-keyboard-inset), var(--order-bar-reach, 0px));
      position: fixed;
    }
    :host(:not([wide])) .menu-sheet::part(body) {
      padding-block-start: calc(var(--wt-help-badge-target) / 2);
    }
    :host(:not([wide])) .basket-cell {
      flex: 1;
      border-inline-start: 0;
    }
  `,
];
