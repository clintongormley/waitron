import { css } from "lit";

export const attendanceCorrectionsStyles = css`
  :host {
    display: block;
    color: var(--wt-color-text);
  }
  h2 {
    font-size: var(--wt-font-size-lg);
  }
  h1,
  h2,
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .screen,
  .selectors,
  section,
  article,
  ul {
    display: grid;
    gap: var(--wt-space-3);
    grid-template-columns: minmax(0, 1fr);
  }
  [data-day] > h2,
  [data-day] > .list-refusal {
    grid-area: 1 / 1;
  }
  [data-day] > .list-refusal {
    align-self: end;
    transform: translateY(var(--wt-space-3));
  }
  .selectors {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--wt-form-max-width)), 1fr));
  }
  [data-read-error] {
    margin-block: var(--wt-space-1);
  }
  .screen[hidden] {
    display: none;
  }
  .close-grace {
    display: grid;
    max-width: var(--wt-form-max-width);
    gap: var(--wt-space-2);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .period {
    flex-wrap: nowrap;
    align-items: center;
  }
  section,
  article {
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  ul {
    padding-inline-start: var(--wt-space-4);
    margin: 0;
  }
  li {
    overflow-wrap: anywhere;
  }
  time {
    font-variant-numeric: tabular-nums;
  }
`;
