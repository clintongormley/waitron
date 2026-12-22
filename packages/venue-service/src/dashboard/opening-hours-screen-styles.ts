import { css } from "lit";

export const openingHoursScreenStyles = css`
  :host {
    display: block;
    min-width: 0;
  }
  h1 {
    margin-top: 0;
  }
  a {
    color: var(--wt-color-primary-text);
  }
  .month-back {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--wt-color-primary-text);
    font: inherit;
    cursor: pointer;
    min-height: var(--wt-tap-min);
    text-transform: capitalize;
  }
  [data-first-read-failed] {
    margin-block-end: var(--wt-space-4);
  }
  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-4);
    margin-block-end: var(--wt-space-4);
  }
  [slot="calendar-header"] {
    display: block;
    margin-block-end: var(--wt-space-2);
  }
  .title h1 {
    margin: 0;
  }
  .month-back:focus-visible {
    outline: var(
      --pointer-focus-ring,
      var(--wt-field-line-width-active) solid var(--wt-color-focus)
    );
    outline-offset: var(--wt-focus-offset);
  }
`;
