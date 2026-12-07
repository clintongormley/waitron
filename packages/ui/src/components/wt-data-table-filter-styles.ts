import { css } from "lit";

export const tableFilterStyles = css`
  .table-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-3);
  }

  .filters-clear-all,
  .filters-close {
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    cursor: pointer;
  }

  .filters-clear-all:focus-visible,
  .filters-close:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  .filters-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--wt-space-5);
    min-height: var(--wt-space-5);
    margin-inline-start: var(--wt-space-2);
    padding-inline: var(--wt-space-1);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    font-size: var(--wt-font-size-sm);
  }

  .filters-panel {
    position: fixed;
    margin: 0;
    width: min(calc(var(--wt-tap-min) * 8), calc(100dvw - var(--wt-space-4)));
    max-height: calc(100dvh - 2 * var(--wt-space-2));
    overflow-y: auto;
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    box-shadow: var(--wt-shadow-2);
  }

  .filters-panel[data-fullscreen] {
    inset: 0;
    width: 100dvw;
    height: 100dvh;
    max-height: none;
    border-radius: 0;
  }

  .table-body {
    display: flex;
    align-items: stretch;
    flex: 1 1 auto;
    min-block-size: 0;
    gap: var(--wt-space-3);
  }

  .table-body > :is(.scroll, .empty, .table-loading) {
    flex: 1 1 0;
    min-width: 0;
  }

  .filters-panel[data-side]:not([hidden]) + * {
    margin-inline-start: 0;
  }

  .filters-panel[data-side] {
    position: static;
    flex: none;
    width: calc(var(--wt-tap-min) * 7);
    max-height: none;
    box-shadow: none;
  }

  .filter-section {
    border-bottom: 1px solid var(--wt-color-border);
    padding-block: var(--wt-space-2);
  }

  .filter-section h3 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }

  .filters-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2);
  }

  .filters-panel h2 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }

  .table-end {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    margin-inline-start: auto;
  }

  .table-filters {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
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

  .table-search {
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

  :host([stacked-search])
    .table-toolbar:has(> .filters-trigger)
    .table-search-end[data-search]:not([data-chooser]) {
    flex-basis: calc(var(--wt-tap-min) * 3);
  }
`;
