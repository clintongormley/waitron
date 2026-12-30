import { css } from "lit";
export const todayStyles = css`
  .today {
    padding: 0 var(--wt-space-1);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    font-weight: var(--wt-font-weight-bold);
    white-space: nowrap;
  }
`;

export const todayNumber = css`
  padding: 0 calc(var(--wt-space-1) / 2);
  border-radius: var(--wt-radius-sm);
  background: var(--wt-color-primary);
  color: var(--wt-color-on-primary);
`;
