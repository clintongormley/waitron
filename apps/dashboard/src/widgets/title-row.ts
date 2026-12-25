import { css } from "lit";

/** A page's `<h1>` on the left and its main action, or a ⋮, on the right, in a `.heading` row. */
export const titleRowStyles = css`
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    margin: 0 0 var(--wt-space-4);
  }
  .heading > h1 {
    margin: 0;
  }
`;
