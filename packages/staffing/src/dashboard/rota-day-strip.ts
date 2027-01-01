import { css } from "lit";
import { todayNumber } from "./rota-today.js";

export const dayStripStyles = css`
  .strip {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: var(--wt-space-1);
  }
  .strip button {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-1) 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    cursor: pointer;
  }
  .strip button:focus-visible {
    outline: var(
      --pointer-focus-ring,
      var(--wt-field-line-width-active) solid var(--wt-color-focus)
    );
    outline-offset: var(--wt-focus-offset);
  }
  .strip button[data-count-target] {
    outline: var(--wt-state-outline);
    outline-offset: var(--wt-focus-offset);
  }
  .strip button[data-closed] {
    color: var(--wt-color-text-muted);
  }
  .strip button[aria-pressed="true"] {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
  }
  .strip button[aria-current="date"] .date {
    ${todayNumber}
  }
  .strip .date {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  /* Centred on the button's top corner, above the padding, so no weekday reaches it. */
  .strip .dot {
    position: absolute;
    inset-block-start: calc(-1 * var(--wt-space-1));
    inset-inline-end: calc(-1 * var(--wt-space-1));
    width: var(--wt-space-2);
    height: var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-warning);
  }
  .strip [data-broken] .dot {
    background: var(--wt-color-danger);
  }
`;
