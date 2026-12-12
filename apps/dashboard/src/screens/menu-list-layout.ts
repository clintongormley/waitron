import { css } from "lit";
import { FirstListRead } from "../widgets/first-list-read.js";

export const menuListStyles = css`
  ${FirstListRead.styles}
  h1 {
    margin: 0 0 var(--wt-space-4);
  }
  .error {
    margin: 0;
    color: var(--wt-color-danger);
  }
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .header h1 {
    margin: 0;
  }
  .header wt-button {
    margin-inline-start: auto;
  }
  wt-data-table::part(name) {
    display: block;
    align-content: center;
    min-block-size: var(--wt-tap-min);
    overflow-wrap: anywhere;
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(muted) {
    color: var(--wt-color-text-muted);
  }
  .list {
    container-type: inline-size;
  }
  /* Caps a long name at the list's width, less room for the row menu and for Status. */
  wt-data-table::part(name) {
    max-width: calc(100cqi - 3 * var(--wt-tap-min) - var(--wt-menu-list-status-room));
  }
`;
