import { css } from "lit";

export const guideLinkStyles = css`
  .guide-link {
    display: inline-flex;
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
    align-items: center;
    gap: var(--wt-space-1);
  }
  .guide-link wt-icon {
    flex: none;
    width: var(--wt-help-badge-target);
    height: var(--wt-help-badge-target);
    color: inherit;
  }
  button.guide-link {
    justify-self: start;
    padding: 0;
    border: 0;
    background: none;
    font-family: inherit;
    font-size: inherit;
    text-align: start;
    text-decoration: underline;
    cursor: pointer;
  }
`;
