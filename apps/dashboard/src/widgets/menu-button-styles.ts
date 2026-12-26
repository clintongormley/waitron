import { css } from "lit";

/** A main button that opens a menu, and `.print-control.pending`, which holds its place with a
 *  `wt-placeholder` while the menu's rows are read. */
export const menuButtonStyles = css`
  /* The trigger looks like the wt-button it stands in for. */
  wt-row-actions::part(trigger) {
    padding: var(--wt-space-2) var(--wt-space-4);
    border: 1px solid transparent;
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    font-weight: var(--wt-font-weight-bold);
  }
  wt-row-actions::part(trigger):hover {
    background: var(--wt-color-primary-hover);
  }
  .print-control {
    position: relative;
  }
  .print-control.pending wt-button {
    visibility: hidden;
  }
  .print-control wt-placeholder {
    position: absolute;
    inset: 0;
  }
`;
