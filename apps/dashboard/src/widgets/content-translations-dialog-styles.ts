import { css } from "lit";

export const translationDialogStyles = css`
  :host {
    display: block;
    min-inline-size: 0;
  }
  wt-modal[data-review-names][height="medium"] {
    --wt-modal-medium-height: 740px;
  }
  .position wt-icon-button::part(button) {
    background: transparent;
    border-color: transparent;
  }
  .position {
    white-space: nowrap;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }
  .review-filters {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--wt-space-3);
    align-items: center;
  }
  @media (max-width: 600px) {
    .review-filters {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .filters,
  .counts,
  .pages {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    margin-block: var(--wt-space-3);
    align-items: center;
  }
  wt-modal[height="medium"] {
    --wt-modal-medium-height: 660px;
  }
  .counts wt-switch {
    margin-inline-end: auto;
  }
  @media (max-width: 600px) {
    .filters [name="missing"] {
      flex-basis: 100%;
    }
  }
  .filters > * {
    flex: 1;
    min-inline-size: min(100%, 16ch);
  }
  .filters[data-regional] {
    align-items: start;
  }
  .filters[data-regional] [name="kind"] {
    flex: 0 1 min(42%, 220px);
  }
  .filters[data-regional] [name="search"] {
    --wt-field-max-width: none;
  }
  .review {
    overflow-wrap: anywhere;
    margin-block: var(--wt-space-3);
    padding-block: var(--wt-space-3);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  .review a {
    display: inline-flex;
    align-items: center;
    min-block-size: var(--wt-tap-min);
    color: var(--wt-color-primary-text);
  }
  .review dd {
    margin-inline: 0;
    margin-block-end: var(--wt-space-3);
  }
  .review-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    align-items: center;
  }
  .help {
    color: var(--wt-color-text-muted);
    overflow-wrap: anywhere;
  }
`;
