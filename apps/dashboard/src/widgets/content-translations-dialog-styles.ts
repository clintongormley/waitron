import { css } from "lit";

export const translationDialogStyles = css`
  :host {
    display: block;
    min-inline-size: 0;
  }
  wt-modal[height="medium"] {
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
      grid-template-columns: repeat(10, minmax(0, 1fr));
    }
    .review-filters > * {
      grid-column: span 5;
    }
    .review-filters > :first-child {
      grid-column: span 4;
    }
    .review-filters > :nth-child(2) {
      grid-column: span 6;
    }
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
`;
