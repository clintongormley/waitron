import { css } from "lit";

export const menuOptionStyles = css`
  :where([role="menu"]) > .option {
    display: block;
    width: 100%;
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-4);
    border: 1px solid transparent;
    border-radius: var(--wt-radius-md);
    background: transparent;
    color: var(--wt-color-text);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    text-align: start;
    cursor: pointer;
  }

  :where([role="menu"]) > .option:hover {
    background: var(--wt-color-bg);
  }

  :where([role="menu"]) > .option[aria-checked="true"] {
    border-color: var(--wt-color-border);
    background: var(--wt-color-surface-lifted);
  }

  :where([role="menu"]) > .option:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  :where([role="menu"]) > .option[aria-disabled="true"] {
    color: var(--wt-color-text-muted);
    background: transparent;
    cursor: not-allowed;
  }
`;
