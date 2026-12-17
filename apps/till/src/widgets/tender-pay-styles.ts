import { css, unsafeCSS } from "lit";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";

export const tenderPayStyles = css`
  :host {
    display: block;
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin-bottom: var(--wt-space-3);
  }

  .tender-kind {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-bold);
  }

  .prompt {
    margin: 0 0 var(--wt-space-3);
    font-weight: var(--wt-font-weight-bold);
  }

  .collecting {
    align-items: center;
    margin-bottom: 0;
  }

  .collecting .prompt {
    margin: 0;
    text-align: center;
  }

  .collecting + .actions {
    margin-block-start: var(--wt-space-4);
    padding-inline: var(--wt-space-4);
    align-items: center;
    text-align: center;
  }

  .collecting + .actions .form-message {
    width: fit-content;
    --wt-form-message-margin: 0 auto var(--wt-space-3);
  }

  .pending-check {
    margin: 0;
    color: var(--wt-color-text-muted);
  }

  .row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--wt-space-3);
  }

  .label {
    color: var(--wt-color-text-muted);
  }

  .amount {
    font-variant-numeric: tabular-nums;
    font-weight: var(--wt-font-weight-bold);
  }

  wt-price-input:not(.cash-pay *) {
    margin-block-end: var(--wt-space-3);
  }

  [data-zero-due] {
    padding-inline: var(--wt-space-4);
  }

  .change .amount {
    font-size: var(--wt-font-size-lg);
  }

  @media ${unsafeCSS(LANDSCAPE_PHONE)} {
    .actions:has(+ [data-counter-order-foot]) {
      margin-block-start: 0;
    }
    [data-counter-order-foot] {
      --wt-foot-padding-bottom: var(--wt-space-1);
    }
  }

  .actions:has(+ [data-counter-order-foot]):not(:has(> *)) {
    display: none;
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin-top: var(--wt-space-3);
  }

  wt-form-actions > .cancel {
    width: auto;
  }

  .idle-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .idle-actions .cash-at-till,
  .idle-actions .tenders,
  .idle-actions .place,
  .idle-actions .receipt-language {
    grid-column: 1 / -1;
  }

  /* Two equal columns, falling to one where the widget is too narrow for both. */
  .tenders {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--wt-tap-min) * 3)), 1fr));
    gap: var(--wt-space-2);
  }

  .pay,
  .pay-card,
  .confirm,
  .add,
  .cancel,
  .retry,
  .switch-tender,
  .wait,
  .receipt-language {
    width: 100%;
  }

  .ref-input {
    margin-bottom: var(--wt-space-3);
  }

  .card-extras {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin-bottom: var(--wt-space-3);
  }

  .reader-control {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2);
  }

  .reader-name,
  .cash-at-till {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
`;
