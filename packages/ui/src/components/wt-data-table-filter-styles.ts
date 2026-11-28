import { css } from "lit";

export const tableFilterStyles = css`
  .table-filters {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .table-filter::part(value) {
    text-wrap: wrap;
  }

  .table-search {
    flex: 1 1 calc(var(--wt-tap-min) * 8);
    min-width: 0;
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-bg);
    color: var(--wt-color-text);
    font: inherit;
    font-size: var(--wt-text-control-font-size);
  }

  .table-search::placeholder {
    color: var(--wt-color-text-muted);
    opacity: 1;
  }

  .table-search-end {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    min-width: 0;
    margin-inline-start: auto;
  }

  .table-search-end:not([data-search]):not([data-chooser]) {
    display: contents;
  }

  .table-end + .table-search-end:not([data-search]) {
    margin-inline-start: 0;
  }

  .table-search-end[data-search] {
    flex: 1 1 calc(var(--wt-tap-min) * 8);
  }

  :host([stacked-search]) .table-search-end[data-search] {
    flex-basis: 100%;
  }

  .table-search:focus-visible {
    border-color: var(--wt-color-primary);
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  @media (forced-colors: active) {
    .table-search:focus-visible {
      outline: var(--wt-field-line-width-active) solid Highlight;
      outline-offset: var(--wt-focus-offset);
    }
  }
`;
