import { css } from "lit";

export const tableFilterSectionStyles = css`
  .table-filters {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .filter-section {
    border-bottom: 1px solid var(--wt-color-border);
    padding-block: var(--wt-space-2);
  }

  .table-filters[slot="filters-start"] .filter-section > :is(wt-combobox, wt-input) {
    inline-size: 100%;
  }

  .table-filters[slot="filters-start"] .filter-section > h3 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }
`;

export const tableFilterStyles = css`
  ${tableFilterSectionStyles}

  .filters-trigger {
    gap: var(--wt-space-2);
  }

  .filter-heading {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-2);
  }

  .filter-heading h3 {
    margin: 0;
    font-size: var(--wt-font-size-md);
  }

  .table-filter::part(value) {
    text-wrap: wrap;
  }

  .filter-tags,
  .filter-tag {
    display: flex;
    align-items: center;
  }

  .filter-tags {
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-3);
  }

  .filter-tag {
    min-width: 0;
    padding-inline-start: var(--wt-space-3);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-surface-lifted);
    overflow-wrap: anywhere;
  }

  .filter-tag wt-icon-button::part(button),
  .filter-tags-clear {
    border: 0;
    border-radius: var(--wt-radius-full);
    background: transparent;
  }

  .filter-tag wt-icon-button::part(button) {
    color: var(--wt-color-text-muted);
  }

  .filter-tags-clear {
    min-height: var(--wt-tap-min);
    padding-inline: 0;
    color: var(--wt-color-primary-text);
    cursor: pointer;
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
  }

  .filter-tags-clear:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  .table-search,
  slot[name="toolbar-search"]::slotted(*) {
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

  .table-toolbar {
    reading-flow: flex-visual;
  }

  .table-search-end {
    --compact-search-basis: calc(var(--wt-tap-min) * 3);
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    min-width: 0;
    margin-inline-start: auto;
  }

  .table-search-end[data-chooser] {
    --compact-search-basis: calc(var(--wt-tap-min) * 4 + var(--wt-space-3));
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
    order: 2;
  }

  :host([stacked-search])
    .table-toolbar:has(> .filters-trigger)
    .table-search-end[data-search]:is(:not([data-chooser]), :has(> .table-search)) {
    flex-basis: var(--compact-search-basis);
  }
`;
