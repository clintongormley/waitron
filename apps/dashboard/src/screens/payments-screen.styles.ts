import { css } from "lit";

export const paymentsScreenStyles = css`
  :host {
    display: block;
  }
  h1 {
    margin-top: 0;
  }
  a {
    color: var(--wt-color-primary-text);
  }
  h2 {
    font-size: var(--wt-font-size-md);
  }
  .banner {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    padding: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
    text-wrap: pretty;
  }
  dashboard-other-card-machines {
    margin-top: var(--wt-space-5);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .stuck-section {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    padding: var(--wt-space-4);
    margin-bottom: var(--wt-space-6);
  }
  .stuck-section.pending {
    border-color: var(--wt-color-danger);
  }
  .stuck-section h2 {
    margin-top: 0;
  }
  .check-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .check-actions + .list-refusal {
    margin-block-start: var(--wt-space-2);
  }
  .stuck-section .load-error:nth-last-child(1 of :not(.list-refusal)) > .first-read-notice {
    margin-block-end: 0;
  }
  .stuck-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--wt-space-3);
  }
  .stuck {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    padding: var(--wt-space-3);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
  }
  .stuck-body {
    flex: 1 1 calc(var(--wt-tap-min) * 6);
  }
  .stuck-order {
    font-weight: var(--wt-font-weight-bold);
    margin: 0 0 var(--wt-space-2);
  }
  .stuck-order a {
    font-weight: var(--wt-font-weight-normal);
  }
  .held-amounts {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .stuck-details {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--wt-space-1) var(--wt-space-3);
    margin: 0;
  }
  .stuck-details dt {
    color: var(--wt-color-text-muted);
  }
  .bill-outcome {
    margin-block: var(--wt-space-3);
  }
  .held-dialog-amounts {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--wt-space-1) var(--wt-space-3);
    margin: 0;
  }
  .held-dialog-amounts dd {
    margin: 0;
    font-weight: var(--wt-font-weight-bold);
    text-align: end;
  }
`;
