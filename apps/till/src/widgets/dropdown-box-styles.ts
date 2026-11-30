import { css } from "lit";

/** The outlined box a till dropdown names its choice in; the bill box and the menu box share it. */
export const dropdownBoxStyles = css`
  .dropdown-box::part(trigger) {
    min-height: var(--wt-tap-min);
    width: 100%;
    padding: var(--wt-space-1) var(--dropdown-box-padding-end) var(--wt-space-1)
      var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    text-align: start;
  }
`;
