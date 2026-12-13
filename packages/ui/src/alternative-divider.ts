import { css } from "lit";

export const alternativeDividerStyles = css`
  .alternative-divider {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin-block: var(--wt-alternative-divider-margin, var(--wt-space-4));
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .alternative-divider::before,
  .alternative-divider::after {
    content: "";
    flex: 1;
    border-top: 1px solid var(--wt-color-border);
  }
`;
