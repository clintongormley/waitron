import { css } from "lit";

/** A department's heading band, and its rows with no extra indent, in a list drawn as phone rows. */
export const phoneDepartmentBandStyles = css`
  wt-data-table[phone-rows]::part(department-cell) {
    font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
    line-height: 1.4;
    padding-block: var(--wt-space-2);
  }
  wt-data-table[phone-rows]::part(tree-cell) {
    padding-inline-start: 0;
  }
`;
