import { type CSSResult, css } from "lit";

/** Rows that lead with a check or plus icon, as the bills sheet and Move to draw them: the icon at
 * the row's usual start in a 20 px column, the words 10 px after it. `choice` selects each row's
 * button, whose direct children are the `wt-icon` and the `wt-menu-row`. */
export const checkColumnRowStyles = (choice: CSSResult) => css`
  ${choice} {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0;
  }
  ${choice} > wt-icon {
    --wt-action-native-icon-color: var(--wt-color-primary);
    margin-inline-start: var(--wt-menu-row-padding-start);
    color: var(--wt-action-native-icon-color);
    inline-size: max(calc(var(--wt-space-4) + var(--wt-space-1)), var(--wt-font-size-lg));
    block-size: max(calc(var(--wt-space-4) + var(--wt-space-1)), var(--wt-font-size-lg));
  }
  ${choice} > wt-menu-row {
    --wt-menu-row-padding-start: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }
`;
