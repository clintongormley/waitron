import { css } from "lit";
import { tableTextLinkStyles } from "@waitron/ui";

export const bookingsScreenStyles = css`
  ${tableTextLinkStyles}
  :host {
    display: block;
  }
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .title {
    margin: 0;
    color: var(--wt-color-text);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .picker {
    flex: 0 1 var(--wt-date-field-max-width);
  }
  .find-customer {
    flex: 1 1 calc(var(--wt-space-6) * 9);
    max-width: calc(var(--wt-space-6) * 13);
    text-decoration: none;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    flex-wrap: wrap;
  }
  .details {
    display: flex;
    align-items: baseline;
    gap: var(--wt-space-3);
    min-width: 0;
    flex-wrap: wrap;
  }
  .time {
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
  }
  .name {
    color: var(--wt-color-text);
  }
  .party,
  .table,
  .status {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .controls {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    flex-wrap: wrap;
  }
  wt-data-table::part(booking-payment-line) {
    display: block;
  }
  wt-data-table::part(booking-payment-word) {
    white-space: nowrap;
  }
  .seat-prompt {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin-top: var(--wt-space-2);
  }
  .payments {
    margin-top: var(--wt-space-3);
    padding-top: var(--wt-space-3);
    border-top: 1px solid var(--wt-color-border);
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }
  .payment {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    flex-wrap: wrap;
  }
  .payment-actions {
    display: flex;
    gap: var(--wt-space-2);
    margin-inline-start: auto;
  }
  .payment-text {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    min-width: 0;
  }
  .payment-line {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    min-width: 0;
  }
  .payment-line a {
    color: var(--wt-color-primary-text);
  }
  .whole {
    white-space: nowrap;
  }
`;
