import { css } from "lit";

export const tableHeadingStyles = css`
  thead {
    position: sticky;
    inset-block-start: 0;
    z-index: 3;
    background: var(--wt-color-surface);
  }

  thead th {
    border-block-end: 0;
    position: relative;
    background: var(--wt-color-surface);
  }

  thead tr:has(.sort) > th {
    vertical-align: middle;
  }

  thead th:has(.sort) {
    padding-block: 0;
  }

  thead th::after {
    content: "";
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    border-block-end: 1px solid var(--wt-color-border);
  }

  .sort {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-block-size: var(--wt-tap-min);
    padding: 0 var(--wt-space-1);
    margin-inline: calc(-1 * var(--wt-space-1));
    border: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    cursor: pointer;
  }

  .sort:has(.visually-hidden) {
    min-inline-size: var(--wt-tap-min);
  }

  .sort:focus-visible {
    /* An adjacent heading can cover the ring where the buttons meet. */
    position: relative;
    z-index: 1;
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  .head-label {
    position: relative;
    display: inline-block;
  }

  .indicator {
    width: var(--wt-font-size-md);
    text-align: center;
  }
`;
