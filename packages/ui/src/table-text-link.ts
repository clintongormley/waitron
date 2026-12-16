import { css } from "lit";

export const tableTextLinkStyles = css`
  wt-data-table::part(table-text-link) {
    color: var(--wt-color-primary-text);
  }

  wt-data-table::part(table-text-link):focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
`;
