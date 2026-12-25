import { css } from "lit";

import { dashboardReadNoticeStyles } from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";

export const profileScreenStyles = css`
  ${dashboardReadNoticeStyles}
  ${FirstListRead.styles}
  :host {
    display: block;
  }
  section {
    margin-block: var(--wt-space-6);
  }
  [slot="details"] .fields {
    max-inline-size: var(--wt-form-max-width);
    margin-block: var(--wt-space-4);
  }
  wt-modal > [data-first-read-failed] + .fields {
    margin-block-start: var(--wt-space-4);
  }
  wt-delete-dialog > [data-first-read-failed] {
    margin-block-end: var(--wt-space-4);
  }
  .fields {
    display: grid;
    gap: var(--wt-space-4);
  }
  .passkey-proof {
    margin-bottom: var(--wt-space-3);
  }
  .button-group {
    display: flex;
    gap: var(--wt-space-2);
  }
  .passkey-item {
    padding-left: var(--wt-space-5);
  }
  /* When the row is too narrow, the last-use phrase moves to the next line whole. */
  .passkey-use {
    display: inline-block;
  }
  .row,
  .action-row {
    padding-block: var(--wt-space-3);
  }
  .missing {
    color: var(--wt-color-warning);
  }
  .row:not(:first-child),
  .action-row:not(:first-child) {
    border-top: 1px solid var(--wt-color-border);
  }
  /* Between individual keys the divider is inset to align with .passkey-item's own indent
     (a plain border-top would span the full row, edge to edge, like every other divider in
     this card) — a pseudo-element rather than padding/margin so the row itself stays full
     width for its flex layout and the right-aligned Remove button. */
  .passkey-item + .passkey-item {
    position: relative;
    border-top: none;
  }
  .passkey-item + .passkey-item::before {
    content: "";
    position: absolute;
    top: 0;
    left: var(--wt-space-5);
    right: 0;
    border-top: 1px solid var(--wt-color-border);
  }
  .action-row.with-feedback {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 0;
  }
  .action-row > div:has(> .form-message) {
    grid-area: 1 / 1 / 2 / -1;
    --wt-form-message-margin: 0 0 var(--wt-space-3);
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }
  .action-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-4);
  }
  .action-row .text {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    min-width: 0;
  }
  .action-row .labelled {
    font-size: var(--wt-font-size-sm);
    position: relative;
    align-self: flex-start;
    /* Half a badge of room after the label, so the badge starts where the words end. */
    padding-inline-end: calc(var(--wt-help-badge-target) / 2);
  }
  .field-label {
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .field-value {
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }
  a {
    color: var(--wt-color-primary-text);
  }
  .field-meta {
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    color: var(--wt-color-text-muted);
  }
  .card-action {
    min-width: 12ch;
  }
  .card-action.accent-primary::part(button):hover {
    border-color: var(--wt-color-primary);
    color: var(--wt-color-primary-text);
  }
  .card-action.accent-danger::part(button):hover {
    border-color: var(--wt-color-danger);
    color: var(--wt-color-danger);
  }
  .hint {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .app-stores {
    white-space: nowrap;
  }
  .app-stores a {
    display: inline-flex;
    align-items: center;
    min-height: var(--wt-tap-min);
  }
  .authenticator-qr {
    display: block;
    width: min(var(--wt-authenticator-qr-size), 100%);
    height: auto;
    margin: var(--wt-space-4) auto;
  }
`;
