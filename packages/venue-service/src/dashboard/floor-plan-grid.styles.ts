import { css } from "lit";
export const floorPlanGridStyles = css`
  .grid,
  .skeleton-grid {
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
  }
  .grid {
    container-type: inline-size;
    overflow-x: auto;
  }
  tbody th:has(.list-refusal) {
    position: sticky;
    inset-inline-start: 0;
    z-index: 4;
  }
  tbody .list-refusal {
    position: absolute;
    inset-block-start: var(--wt-space-1);
    inline-size: 100cqi;
  }
  table {
    width: 100%;
    border-spacing: 0;
    min-inline-size: calc(200px + 220px * var(--floor-plan-set-count));
    table-layout: fixed;
  }
  th,
  td {
    border-block-end: 1px solid var(--wt-color-border);
    border-inline-end: 1px solid var(--wt-color-border);
    text-align: start;
    overflow-wrap: anywhere;
  }
  tr > :last-child {
    border-inline-end: 0;
  }
  tbody tr:last-child > * {
    border-block-end: 0;
  }
  th {
    padding-inline: var(--wt-space-4);
    font-weight: var(--wt-font-weight-medium);
  }
  th:first-child {
    inline-size: 200px;
  }
  thead th {
    padding-block: var(--wt-space-2);
  }
  thead th:first-child {
    vertical-align: bottom;
    padding-block-end: var(--wt-space-3);
  }
  td {
    padding: 0;
  }
  .periods-cell {
    padding: var(--wt-space-3) var(--wt-space-4);
  }
`;
