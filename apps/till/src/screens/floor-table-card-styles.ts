import { css } from "lit";

export const floorTableCardStyles = css`
  /* A responsive grid: cards flow to fill the width, wrapping onto new rows on a narrow till. */
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--wt-till-table-card-min-width), 1fr));
    gap: var(--wt-space-3);
  }

  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--wt-space-2);
    min-height: calc(var(--wt-tap-min) * 1.5);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    /* The occupancy accent lives on the left edge, coloured by state (tokens below). */
    border-left: var(--wt-space-1) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .card.state-free {
    border-left-color: var(--wt-color-success);
  }

  .card.state-open-tab {
    border-left-color: var(--wt-color-primary);
  }

  .card.calm {
    border-left-color: var(--wt-color-table-calm-edge);
  }

  .card.state-delivery-pending {
    border-left-color: var(--wt-color-danger);
  }

  .card.clearing {
    border-left-color: var(--wt-color-warning);
    cursor: default;
  }

  .card.edge-forgotten {
    border-left-color: var(--wt-color-danger);
    border-left-width: var(--wt-space-3);
  }

  .badge.forgotten {
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
  }
`;
