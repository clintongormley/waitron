import { css } from "lit";
import { baseStyles } from "@waitron/ui";

export const stationEditorStyles = [
  baseStyles,
  css`
    :host {
      display: block;
    }
    wt-modal {
      --wt-modal-compact-width: var(--wt-modal-standard-width);
      --wt-form-max-width: none;
    }
    wt-modal::part(body) {
      border-block-start: 1px solid var(--wt-color-border);
    }
    .form,
    section,
    .folds {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--wt-space-4);
    }
    .form {
      padding-block-start: var(--wt-space-4);
    }
    section {
      padding: var(--wt-space-3);
      border-block-start: 1px solid var(--wt-color-border);
    }
    .folds {
      gap: var(--wt-space-1);
    }
    wt-disclosure::part(section) {
      padding: 0;
      border-radius: var(--wt-radius-md);
      box-shadow: none;
    }
    wt-disclosure::part(header) {
      grid-template-columns: var(--wt-font-size-sm) minmax(0, 1fr);
      grid-template-rows: auto auto;
      gap: var(--wt-space-1) var(--wt-space-2);
      padding: var(--wt-space-4) var(--wt-space-3);
      min-height: var(--wt-tap-min);
    }
    wt-disclosure::part(chevron) {
      grid-column: 1;
      grid-row: 1 / span 2;
      width: var(--wt-font-size-md);
      height: var(--wt-font-size-md);
      color: var(--wt-color-text);
      transform: rotate(-90deg);
    }
    wt-disclosure[open]::part(header) {
      padding-block-end: 0;
    }
    wt-disclosure[open]::part(chevron) {
      transform: none;
    }
    wt-disclosure::part(summary) {
      grid-column: 2;
      grid-row: 2;
    }
    wt-disclosure::part(summary),
    .expanded-summary {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .expanded-summary {
      margin: 0 var(--wt-space-3) var(--wt-space-4);
      margin-block-start: calc(-1 * var(--wt-space-2));
      margin-inline-start: calc(var(--wt-space-3) + var(--wt-space-2) + var(--wt-font-size-sm));
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
      pointer-events: none;
    }
    @media (max-width: 600px) {
      wt-disclosure::part(summary),
      .expanded-summary {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        white-space: normal;
        overflow-wrap: anywhere;
      }
    }
    .switch-setting {
      display: grid;
    }
    .form > .note + .switch-setting {
      margin-block: calc(-1 * var(--wt-space-2)) var(--wt-space-1);
    }
    .switch-setting wt-switch::part(label) {
      font-weight: var(--wt-font-weight-bold);
    }
    .switch-setting .note {
      margin-block-start: calc(-1 * var(--wt-space-2));
      padding-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
      pointer-events: none;
    }
    .readout {
      display: grid;
      gap: var(--wt-space-1);
      margin: 0;
    }
    .readout dt {
      font-weight: var(--wt-font-weight-bold);
    }
    .readout dd {
      margin: 0;
    }
    .note {
      margin: 0;
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
    }
  `,
];
