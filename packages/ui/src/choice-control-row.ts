import { css } from "lit";

/** A full-width label with a native radio or checkbox followed by a decorative mark. */
export const choiceControlRowStyles = css`
  .choice-control-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    padding-inline: var(--wt-space-4);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    background: var(--wt-color-surface);
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .choice-control-row:first-of-type {
    border-start-start-radius: var(--wt-radius-md);
    border-start-end-radius: var(--wt-radius-md);
  }

  .choice-control-row:last-of-type {
    border-end-start-radius: var(--wt-radius-md);
    border-end-end-radius: var(--wt-radius-md);
  }

  .choice-control-row + .choice-control-row {
    border-block-start: 0;
  }

  .choice-control-row > input {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }

  .choice-control-row:has(> input:focus-visible) {
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  .choice-control-row:has(> input:disabled) {
    color: var(--wt-color-text-muted);
    cursor: not-allowed;
  }

  .choice-control-mark {
    box-sizing: border-box;
    display: grid;
    place-items: center;
    flex: none;
    inline-size: var(--wt-choice-mark-size);
    block-size: var(--wt-choice-mark-size);
    border: var(--wt-field-line-width-active) solid var(--wt-color-field-line);
    border-radius: calc(var(--wt-radius-sm) + var(--wt-field-line-width));
    --wt-action-native-icon-color: var(--wt-color-on-primary);
  }

  input[type="radio"] + .choice-control-mark {
    border-radius: 50%;
  }

  input:checked + .choice-control-mark {
    border-color: var(--wt-color-primary);
  }

  input[type="radio"]:checked + .choice-control-mark::after {
    content: "";
    inline-size: var(--wt-space-3);
    block-size: var(--wt-space-3);
    border-radius: 50%;
    background: var(--wt-color-primary);
  }

  input[type="checkbox"]:checked + .choice-control-mark {
    background: var(--wt-color-primary);
  }

  input:not(:checked) + .choice-control-mark wt-icon {
    visibility: hidden;
  }

  input:disabled + .choice-control-mark {
    border-color: var(--wt-color-border);
    opacity: 0.65;
  }

  input:disabled:not(:checked) + .choice-control-mark {
    background: var(--wt-color-bg);
  }

  @media (forced-colors: active) {
    .choice-control-row > input {
      position: static;
      inline-size: var(--wt-choice-mark-size);
      block-size: var(--wt-choice-mark-size);
      opacity: 1;
    }

    .choice-control-mark {
      display: none;
    }
  }
`;
