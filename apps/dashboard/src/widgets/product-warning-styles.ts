import { css } from "lit";

export const productWarningStyles = css`
  .unpublished-menus {
    margin-bottom: var(--wt-space-4);
    border-radius: var(--wt-radius-md);
    overflow-wrap: anywhere;
  }
  .unpublished-menus [slot="message"] {
    font-weight: var(--wt-font-weight-normal);
  }
`;
