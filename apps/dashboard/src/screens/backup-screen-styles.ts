import { css } from "lit";

export const backupScreenStyles = css`
  :host {
    display: block;
  }
  .title {
    margin: 0 0 var(--wt-space-4);
    color: var(--wt-color-text);
  }
  .parent-link + .title {
    margin-block-end: var(--wt-space-5);
  }
  h2 {
    margin: var(--wt-space-6) 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text);
  }
  .card,
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }
  .card {
    max-width: var(--wt-form-max-width);
  }
  .read-failed {
    margin-block: var(--wt-space-4);
  }
  .recovery-pack {
    /* The desktop row needs room for the full Spanish action labels. */
    max-width: calc(var(--wt-form-max-width) * 1.6);
  }
  .status {
    padding: var(--wt-space-3);
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    display: grid;
    gap: var(--wt-space-1);
  }
  .status:has(+ .form-message, + [data-test="reload-failed"]) {
    margin-block-end: 0;
  }
  .card > .form-message,
  [data-test="reload-failed"] > .form-message {
    --wt-form-message-margin: var(--wt-space-1) 0 0;
  }
  .status dt {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .status dd {
    margin: 0 0 var(--wt-space-2);
    color: var(--wt-color-text);
  }
  .on {
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
  }
  .off,
  .stale {
    color: var(--wt-color-danger);
  }
  .status > div {
    display: contents;
  }
  .line {
    display: block;
  }
  .evidence-open {
    display: inline-block;
    margin-top: var(--wt-space-2);
  }
  .field-label {
    display: block;
    margin-bottom: var(--wt-space-1);
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .hint {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .location {
    display: block;
    color: var(--wt-color-text);
    overflow-wrap: anywhere;
  }
  .weekdays {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
  }
  .checkbox {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    color: var(--wt-color-text);
  }
  .turn-off-actions {
    display: flex;
    gap: var(--wt-space-2);
    align-items: center;
    flex-wrap: wrap;
  }
  .guide {
    color: var(--wt-color-primary-text);
  }
`;
