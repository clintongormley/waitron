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
    --wt-field-text-font-size-fine: var(--wt-table-search-font-size);
    flex: 1 1 calc(var(--wt-tap-min) * 8);
    min-width: 0;
    max-width: none;
  }

  .table-search:focus-within {
    border-radius: var(--wt-radius-md);
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  @media (forced-colors: active) {
    .table-search:focus-within {
      outline: var(--wt-field-line-width-active) solid Highlight;
    }
  }

  .table-search-end {
    --wt-table-search-font-size: var(--wt-text-control-font-size);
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
`;
