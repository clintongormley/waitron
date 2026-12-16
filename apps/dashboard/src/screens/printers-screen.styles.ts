import { css } from "lit";

export const printersScreenStyles = css`
  :host {
    display: block;
    container-type: inline-size;
  }
  .printer-filter {
    display: grid;
    gap: var(--wt-space-1);
    max-width: calc(var(--wt-space-6) * 10);
    margin-bottom: var(--wt-space-3);
  }
  .form-fields {
    display: grid;
    gap: var(--wt-space-4);
  }
  [hidden] {
    display: none;
  }
  /* The test page's note sits under the buttons, across the footer's width. */
  .a4-footer {
    flex: 1;
    display: grid;
    gap: var(--wt-space-2);
  }
  .test-page-note {
    font-size: var(--wt-font-size-sm);
  }
  .test-page-note p {
    margin: 0;
  }
  /* A row of fields is one line of the form: in a modal it takes a field's width, so the button
     beside a field stays beside it instead of at the modal's far edge. */
  .field-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    align-items: flex-end;
    max-width: var(--wt-field-max-width);
    --wt-form-actions-in-place: true;
  }
  .printer-tab-help {
    position: relative;
  }
  .printer-tab-help:has(> wt-help-tooltip[data-help-on]) {
    padding-inline-end: var(--wt-help-badge-target);
  }
  .printer-tab-help > wt-help-tooltip {
    inset-inline-end: calc(var(--wt-help-badge-target) / 2);
  }
  .status-fields {
    display: grid;
    gap: var(--wt-space-4);
    margin: 0;
  }
  .status-fields dt {
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .status-fields dd {
    margin: 0;
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }
  .field-row > * {
    flex: 1 1 calc(var(--wt-space-6) * 6);
    min-width: 0;
  }
  .field-row > [name$="port"] {
    flex: 0 1 calc(var(--wt-space-6) * 4);
  }
  .field-row > wt-form-actions {
    flex: 0 1 auto;
    width: auto;
    margin-inline-start: auto;
  }
  .field-row > wt-form-actions.with-message {
    flex-basis: 100%;
  }
  fieldset {
    margin: 0;
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
  }
  .radio-answer {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    min-height: var(--wt-tap-min);
    cursor: pointer;
  }
  input[type="radio"] {
    accent-color: var(--wt-color-primary);
  }
  .setup-steps {
    list-style: decimal;
    padding-left: var(--wt-space-5);
    margin-bottom: var(--wt-space-4);
  }
  .origin {
    overflow-wrap: anywhere;
  }
  .setting-field {
    display: grid;
    gap: var(--wt-space-1);
  }
  .title {
    margin: 0 0 var(--wt-space-4);
    color: var(--wt-color-text);
  }
  .panel-title {
    margin: var(--wt-space-6) 0 var(--wt-space-3);
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text);
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--wt-space-3);
  }
  .label {
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
  }
  .hint {
    margin: 0 0 var(--wt-space-3);
    color: var(--wt-color-text-muted);
  }
  .origin {
    font-family: var(--wt-font-family-mono, monospace);
    color: var(--wt-color-text);
  }
  .actions {
    display: flex;
    gap: var(--wt-space-2);
    align-items: center;
    flex-wrap: wrap;
  }
  .choices {
    display: flex;
    gap: var(--wt-space-3);
    flex-wrap: wrap;
  }
  /* The waiting notice shares the shapes' cell, so it covers them and adds no height. */
  .numbers-loading {
    display: grid;
    align-items: center;
  }
  .numbers-loading > * {
    grid-area: 1 / 1;
  }
  .numbers-loading > [data-quiet] {
    visibility: hidden;
  }
  /* The size of a two-digit large button. */
  .numbers-loading wt-placeholder {
    box-sizing: border-box;
    inline-size: calc(2ch + 2 * var(--wt-space-5) + 2px);
    block-size: max(calc(var(--wt-tap-min) * 1.4), calc(1lh + 2 * var(--wt-space-3) + 2px));
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  [data-test="join-panel"] > wt-button {
    margin-block-start: var(--wt-space-3);
  }
  .error {
    color: var(--wt-color-danger);
    margin-top: var(--wt-space-3);
  }
  .sent {
    display: block;
    color: var(--wt-color-text-muted);
    margin-top: var(--wt-space-3);
  }
`;
