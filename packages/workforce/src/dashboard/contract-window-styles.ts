import { css } from "lit";

export const contractWindowStyles = css`
  wt-modal.long {
    --wt-dialog-surface: var(--wt-color-bg);
  }
  .changes wt-menu-row::part(label) {
    white-space: pre-line;
  }
  [data-add] {
    justify-self: start;
  }
  .difference {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    padding-block: var(--wt-space-2);
    border-block-end: 1px solid var(--wt-color-border);
  }
  .difference small {
    margin-block-start: var(--wt-space-1);
    font-size: var(--wt-font-size-sm);
    display: block;
    color: var(--wt-color-text-muted);
  }
  .difference span {
    white-space: nowrap;
  }
  .rule wt-number-stepper {
    justify-self: start;
  }
  wt-disclosure wt-number-stepper,
  wt-number-stepper[name="hours"] {
    --wt-stepper-field-width: 100%;
  }
`;
