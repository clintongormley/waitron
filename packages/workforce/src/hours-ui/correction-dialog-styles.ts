import { css } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";

export const correctionDialogStyles = css`
  .fields,
  .time-fields {
    display: grid;
    gap: var(--wt-space-3);
  }
  .fields {
    width: var(--wt-form-max-width);
    max-width: 100%;
  }
  .manager-fields {
    --wt-tap-min: var(--wt-dropdown-row-height);
    --wt-field-height: var(--wt-dropdown-row-height);
    box-sizing: border-box;
    padding: var(--wt-space-4);
    gap: calc((var(--wt-space-2) + var(--wt-space-3)) / 2);
  }
  :host([dashboard]) .manager-fields {
    margin-inline: auto;
  }
  :host([dashboard]) .manager-actions {
    justify-items: center;
  }
  .worker-fields {
    padding: var(--wt-space-3) var(--wt-space-4);
    margin-inline: auto;
  }
  :host([dashboard]) .worker-fields {
    width: min(var(--wt-form-max-width), calc(100vw - 4 * var(--wt-space-5)));
    box-sizing: border-box;
    padding: 0;
  }
  .worker-fields .time-fields {
    gap: var(--wt-space-2);
  }
  .worker-fields .preview,
  .manager-fields p {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .worker-header,
  .worker-actions {
    inline-size: min(100%, var(--wt-form-max-width));
    margin-inline: auto;
  }
  :is(.manager-fields, .worker-fields) wt-input::part(field),
  :is(.manager-fields, .worker-fields) wt-textarea::part(field),
  :is(.manager-fields, .worker-fields) wt-combobox::part(field) {
    background: var(--wt-color-surface);
  }
  :is(.manager-fields, .worker-fields) :is(wt-textarea, wt-combobox)::part(field) {
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    box-shadow: none;
  }
  :is(.manager-fields, .worker-fields) :is(wt-textarea, wt-combobox):focus-within::part(field) {
    border-color: var(--wt-color-primary);
  }
  :is(.manager-fields, .worker-fields) wt-textarea::part(control) {
    box-sizing: border-box;
    color: var(--wt-color-text);
    field-sizing: content;
    block-size: auto;
    inline-size: 100%;
    min-block-size: calc(
      2 * var(--wt-space-6) + var(--wt-space-3) - 2 * var(--wt-field-line-width)
    );
    max-block-size: calc(6 * var(--wt-space-6));
    resize: none;
  }
  .manager-fields .time-note {
    margin-block-start: calc(var(--wt-space-1) / 2);
  }
  .shift {
    display: grid;
    gap: var(--wt-space-2);
    padding-block-end: var(--wt-space-2);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  .time-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--wt-space-2);
    align-items: start;
  }
  .time-row wt-input {
    min-inline-size: 0;
  }
  .time-field {
    position: relative;
  }
  .day-offset {
    position: absolute;
    inset-inline-start: calc(var(--wt-space-4) + var(--wt-space-1) + 5ch);
    inset-block-start: calc((var(--wt-field-height) - var(--wt-font-size-md)) / 2);
    color: var(--wt-color-text-muted);
    line-height: 1;
    pointer-events: none;
  }
  .shift legend {
    inline-size: 100%;
    padding: 0;
  }
  .shift-heading,
  .shift-remove {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .shift-heading {
    font-size: var(--wt-font-size-md);
    min-block-size: var(--wt-space-5);
  }
  .shift-action {
    --wt-action-padding: var(--wt-space-1) 0;
    --wt-action-font-size: var(--wt-font-size-md);
    --wt-action-text: var(--wt-color-primary-text);
    justify-self: start;
  }
  .shift-action.remove {
    --wt-action-text: var(--wt-color-text-muted);
  }
  .shift-remove {
    justify-content: end;
  }
  .break-pair,
  .manager-reason {
    margin-block-start: var(--wt-space-2);
  }
  .quiet-date {
    visibility: hidden;
  }
  .spoken-total {
    ${visuallyHiddenStyles}
  }
  .manager-actions {
    display: grid;
    gap: var(--wt-space-2);
    padding: var(--wt-space-3) var(--wt-space-4);
    background: var(--wt-color-surface);
    border-block-start: 1px solid var(--wt-color-border);
  }
  .manager-actions > * {
    inline-size: 100%;
    max-inline-size: calc(var(--wt-form-max-width) - 2 * var(--wt-space-4));
  }
  .manager-actions wt-button[data-save] {
    --wt-tap-min: var(--wt-menu-row-height);
    --wt-action-font-size: var(--wt-menu-row-label-size);
  }
  .clock-label {
    display: block;
    margin-block-end: var(--wt-space-1);
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  .clock-label strong {
    color: var(--wt-color-danger);
  }
  fieldset {
    min-width: 0;
    border: 0;
    padding: 0;
    margin: 0;
  }
  legend {
    margin-bottom: var(--wt-space-2);
    font-weight: var(--wt-font-weight-bold);
  }
`;
