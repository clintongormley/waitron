import { css } from "lit";
import { formMessageStyles } from "@waitron/ui";

export const tillTicketViewStyles = css`
  ${formMessageStyles}

  :host {
    display: block;
  }
  @media (max-width: 480px) {
    :host([auto-refresh-bill-delivery]:not([historical])) {
      padding-inline: max(var(--wt-space-4), (100% - var(--wt-till-ticket-column-width)) / 2);
    }
  }

  .ticket {
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-4);
    padding: var(--wt-space-4);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    box-shadow: var(--wt-shadow-1);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .receipt-line {
    margin: var(--wt-space-1) 0;
  }

  .receipt-line span {
    white-space: pre-wrap;
  }

  [data-align="center"] {
    text-align: center;
  }

  .receipt-line[data-bold] {
    font-weight: var(--wt-font-weight-bold);
  }

  .receipt-line[data-double] {
    font-size: var(--wt-font-size-lg);
  }

  .receipt-amount {
    display: grid;
    grid-template-columns: minmax(0, 1fr) fit-content(55%);
    gap: var(--wt-space-2);
  }

  .receipt-amount > span:last-child {
    text-align: end;
  }

  .receipt-line,
  .receipt-amount > span:first-child {
    padding-inline-start: var(--receipt-indent, 0);
  }

  .receipt-counted-extra {
    display: flex;
  }

  .receipt-counted-extra > span:first-child {
    white-space: pre;
  }

  .receipt-counted-extra > span:last-child {
    min-inline-size: 0;
  }

  .receipt-table {
    inline-size: 100%;
    border-collapse: collapse;
    font-size: var(--wt-font-size-sm);
  }

  .receipt-table :is(td, th) {
    padding-block: var(--wt-space-1);
    text-align: end;
    vertical-align: top;
  }

  .receipt-table :is(td, th) + :is(td, th) {
    padding-inline-start: var(--wt-space-1);
  }

  .receipt-table :is([data-label], [scope="row"]) {
    text-align: start;
  }

  .receipt-table tbody th {
    padding-inline-start: var(--receipt-indent, 0);
    font-weight: inherit;
  }

  .receipt-table td + th {
    padding-inline-start: calc(var(--wt-space-1) + var(--receipt-indent, 0));
  }

  .ticket hr {
    margin-block: var(--wt-space-2);
    border: 0;
    border-block-start: 1px solid var(--wt-color-border);
  }

  .simulation-notice {
    margin: 0 0 var(--wt-space-3);
    padding: var(--wt-space-2);
    border: 2px solid var(--wt-color-danger);
    border-radius: var(--wt-radius-md);
    font-weight: var(--wt-font-weight-bold);
    text-align: center;
  }

  .logo {
    display: block;
    max-width: 100%;
    max-height: calc(var(--wt-tap-min) * 2);
    margin: 0 auto var(--wt-space-2);
    object-fit: contain;
  }

  .qr {
    margin-block: var(--wt-space-2);
  }

  .qr svg {
    width: min(100%, var(--wt-till-receipt-qr-size));
    height: var(--wt-till-receipt-qr-size);
  }

  .new-sale {
    display: block;
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto;
  }

  .receipt-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }

  .taken-off-by {
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }

  .full-invoice-line {
    max-width: var(--wt-till-ticket-column-width);
    margin: var(--wt-space-3) auto;
    scroll-margin-block-start: var(--wt-space-3);
  }

  .full-invoice-failed {
    max-width: var(--wt-till-ticket-column-width);
    margin: var(--wt-space-3) auto;
    scroll-margin-block-start: var(--wt-space-3);
  }

  .end-line-controls {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    max-width: var(--wt-till-ticket-column-width);
    margin: 0 auto var(--wt-space-3);
  }

  [data-end-line-refusal] {
    flex-basis: 100%;
  }

  .full-invoice-failed .form-message,
  [data-end-line-refusal] .form-message {
    max-width: none;
    margin: 0;
    overflow-wrap: anywhere;
  }

  [data-full-invoice-line] .unbroken {
    white-space: nowrap;
  }

  [data-full-invoice-line]:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  .original-delivery,
  .full-invoice-line {
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    color: var(--wt-color-text);
    overflow-wrap: anywhere;
  }

  .original-delivery {
    inline-size: min(100%, var(--wt-modal-compact-width));
    margin: var(--wt-space-2) auto var(--wt-space-3);
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  .original-delivery[data-warning] {
    border-color: var(--wt-color-warning);
  }

  .original-delivery p {
    flex-basis: 100%;
    margin: 0;
  }

  section.invoice-printer,
  .receipt-actions[data-beside-print] {
    max-width: var(--wt-modal-compact-width);
    margin: 0 auto var(--wt-space-3);
  }

  .invoice-printer {
    flex-basis: 100%;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--wt-space-2);
  }

  .receipt-actions wt-button {
    flex: 1;
  }
`;
