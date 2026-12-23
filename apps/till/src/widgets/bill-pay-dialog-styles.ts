import { paymentTakenStyles } from "./payment-taken.js";
import { css, unsafeCSS } from "lit";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { baseStyles } from "@waitron/ui";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import { cardWaitingStyles } from "./card-waiting.js";
import { payInputStyles } from "./bill-pay-input.js";
import { cashPayStyles, figureRowsStyles } from "./cash-pay.js";
import { choiceRowStyles } from "./choice-styles.js";
import { helpAnchorStyles } from "./help-badge.js";
import { itemsPayStyles } from "./items-pay.js";
import { outsideCardStyles } from "./outside-card.js";
import { partPaidStyles } from "./part-paid.js";
import { payNoticeStyles, paymentSlipStyles } from "./pay-equipment.js";
import { quietPayStyles } from "./quiet-pay.js";
import { sharePaidStyles } from "./share-paid.js";
import { bookingPaymentsStyles } from "./booking-payments-pay.js";

export const historyStyles = css`
  [data-history] {
    --wt-menu-row-label-size: var(--wt-menu-row-default-label-size);
  }
  [data-history]::part(label) {
    white-space: pre-line;
  }
  [data-history]::part(trailing) {
    white-space: nowrap;
  }

  [data-pay-payments] li,
  [data-history]:not([data-pay-payments] *) {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  [data-history]:not([data-pay-payments] *) {
    margin-block-start: var(--wt-space-2);
  }
  [data-pay-payments] li {
    --history-inset: calc(
      var(--wt-menu-row-padding-start) + var(--wt-font-size-lg) + var(--wt-menu-row-leading-gap)
    );
    display: block;
    padding: 0;
  }
  [data-pay-payments] li:has([data-count-paid]) {
    padding-block-end: var(--wt-space-2);
  }
  [data-pay-payments] li:has([data-count-paid]) > [data-check-pending] {
    margin-inline-start: var(--wt-space-2);
  }
  [data-pay-payments] li > [data-count-paid] {
    margin-inline-end: var(--wt-space-2);
  }
  [data-pay-payments] li:not(:has([data-count-paid])) > wt-button,
  [data-pay-payments] .payment-text > :not([data-history]) {
    margin-inline: var(--history-inset) var(--wt-space-3);
    margin-block-end: var(--wt-space-2);
  }
  [data-refund-state] {
    display: block;
    color: var(--wt-color-danger);
  }
  [data-refund-state="pending"] {
    color: var(--wt-color-warning);
  }

  :is(.payments, [data-tip]) dl.balance {
    display: grid;
    grid-template-columns: 1fr;
    margin: 0;
    padding: 0;
    border: none;
    gap: 0;
    font-size: var(--wt-font-size-md);
  }
  [data-tip] .bill-order-totals > p:first-child {
    margin-block-end: var(--wt-space-4);
  }
  :is(.payments, [data-tip]) .balance div {
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    padding-block: var(--wt-space-1);
    font-weight: var(--wt-font-weight-bold);
  }
  :is(.payments, [data-tip]) .balance dt {
    font-size: inherit;
    color: var(--wt-color-text-muted);
  }
  :is(.payments, [data-tip]) .balance [data-last] {
    margin-block-start: var(--wt-space-1);
    padding-block-start: var(--wt-space-2);
    border-block-start: 1px solid var(--wt-color-border);
    font-size: var(--wt-font-size-xl);
  }
  :is(.payments, [data-tip]) .balance [data-last] dt {
    color: inherit;
  }
`;

export const billBalanceStyles = css`
  ${historyStyles}
  .closed-history {
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }
  .closed-history h3 {
    font-size: var(--wt-font-size-md);
    margin-block: var(--wt-space-3) 0;
  }

  .balance dd {
    margin: 0;
  }
`;

export const billPayDialogStyles = css`
  .balance {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2) var(--wt-space-4);
    margin: 0;
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .body:has(> .figure-rows > [data-pay-change]) > .balance {
      display: flex;
      flex-wrap: wrap;
    }
    .body:has(> .figure-rows > [data-pay-change]) > .balance div {
      flex: 1 0 auto;
    }
  }

  .balance div {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .balance dt {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .balance dd {
    font-weight: var(--wt-font-weight-bold);
  }

  wt-dialog:not([full-screen]):has(> .body > [data-pay-own-receipt])::part(dialog) {
    inline-size: var(--wt-modal-compact-width);
  }

  [data-pay-confirm][loading] {
    --wt-button-padding-inline: var(--wt-space-2);
  }

  wt-dialog[full-screen]:has(> .body)::part(body) {
    padding: var(--wt-space-4);
    overflow: auto;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }

  .pay-amount-entry {
    display: grid;
    gap: var(--wt-space-2);
    min-width: 0;
  }

  .pay-amount-entry > wt-price-input {
    --wt-text-control-font-size: var(--wt-font-size-payment-amount);
  }

  .pay-amount-entry > wt-price-input::part(currency) {
    font-size: var(--wt-font-size-payment-amount);
  }

  .pay-amount-entry[data-selected]:not(.body:has([data-pay-lines]:focus-visible) *)
    > wt-price-input:not(:focus-within, [disabled])::part(field) {
    outline: var(--wt-state-outline);
    outline-offset: var(--wt-focus-offset);
  }

  p {
    margin: 0;
  }

  .deferred {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    margin: 0 0 var(--wt-space-3);
  }

  .deferred p,
  .way-reason {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .way-reason {
    margin-block-start: var(--wt-space-2);
  }

  /* Wraps within the width the window's choices and amounts set, never widening it. */
  .credited,
  .scope,
  .own-bill {
    contain: inline-size;
  }

  .scope {
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  [data-pay-way] .options {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }

  [data-pay-way] .option {
    min-width: 0;
    flex-direction: column;
    gap: var(--wt-space-1);
    text-align: center;
    overflow-wrap: normal;
  }

  [data-pay-items-invoice] {
    display: contents;
  }

  [data-pay-lines][data-unpriced] wt-dish-pick-row::part(portion-amount) {
    color: var(--wt-color-text-muted);
  }

  [data-quiet-pay] [data-pay-own-receipt] {
    margin-block-start: var(--wt-space-2);
  }

  :is(.body, .quiet-pay-controls) > [data-pay-own-receipt] > .receipt-way:not(.invoice-way) {
    margin-block-start: var(--wt-space-5);
  }

  .quiet-pay-content
    > wt-share-list:has(
      + .quiet-pay-controls > :is([data-pay-own-receipt], .receipt-way):first-child
    ) {
    margin-block-end: 0;
  }

  wt-share-list + .quiet-pay-controls > .receipt-way:first-child {
    margin-block-start: var(--wt-space-1);
  }

  wt-share-list + .quiet-pay-controls:has(> [data-pay-own-receipt]:first-child) {
    padding-block-start: var(--wt-space-2);
  }

  wt-amount-block + .quiet-pay-controls:has(> [data-pay-own-receipt]:first-child) {
    padding-block-start: var(--wt-space-1);
  }

  wt-amount-block + .quiet-pay-controls > [data-pay-own-receipt]:first-child {
    margin-block-start: 0;
  }

  .muted {
    color: var(--wt-color-text-muted);
  }

  ${figureRowsStyles}

  [data-pay-tip] dt {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
`;

export const paymentRowStyles = css`
  .payments {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .payments h3 {
    margin: 0;
    font-size: var(--wt-font-size-md);
  }

  .payments ol {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .payment {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2) var(--wt-space-4);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }

  .payment-text {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .payment:has([data-check-pending]) > .payment-text {
    flex: 1 1 0;
  }

  .payment:has([data-check-pending]) > .payment-text:has(.nowrap) {
    flex-basis: var(--wt-till-pending-payment-text-width);
  }

  .payment:has([data-count-paid]) {
    display: grid;
    grid-template-columns: auto auto;
    align-items: stretch;
    justify-content: stretch;
    background: var(--wt-color-surface);
    gap: var(--wt-space-2);
  }

  .payment:has([data-count-paid]) > wt-button {
    --wt-button-padding-inline: var(--wt-space-1);
    display: grid;
    min-inline-size: 0;
  }

  .payment:has([data-count-paid]) > [data-check-pending][loading]::part(button) {
    gap: var(--wt-space-1);
  }

  .payment:has([data-count-paid]) > .payment-text {
    grid-column: 1 / -1;
  }

  .payment-head [data-no-answer] {
    display: inline-block;
    color: var(--wt-color-warning);
  }

  .part-paid > .payments,
  .share-paid > .payments {
    margin: var(--wt-space-3);
  }

  .payment-head {
    font-weight: var(--wt-font-weight-bold);
  }

  .payment-text p {
    font-size: var(--wt-font-size-sm);
  }

  .nowrap {
    white-space: nowrap;
  }

  .taken-block {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-success);
    border-radius: var(--wt-radius-md);
  }

  .taken-block .taken {
    color: var(--wt-color-success);
  }

  .taken-block .form-message {
    margin: var(--wt-space-3) 0 var(--wt-space-2);
  }

  .taken-block p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .tone {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-warning);
    border-radius: var(--wt-radius-md);
  }

  [data-pay-uncertain] {
    margin-block-end: var(--wt-space-3);
  }

  .tone-title {
    color: var(--wt-color-warning);
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  .ask-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
    margin-top: var(--wt-space-2);
  }

  .tone-body {
    overflow-wrap: anywhere;
  }
`;

export const billPayDialogStyleSheets = [
  baseStyles,
  choiceRowStyles,
  quietPayStyles,
  itemsPayStyles,
  outsideCardStyles,
  helpAnchorStyles,
  payNoticeStyles,
  paymentSlipStyles,
  cardWaitingStyles,
  paymentTakenStyles,
  billBalanceStyles,
  billPayDialogStyles,
  paymentRowStyles,
  dockedPayPanelStyles,
  sharePaidStyles,
  partPaidStyles,
  cashPayStyles,
  payInputStyles,
  ...bookingPaymentsStyles,
];
