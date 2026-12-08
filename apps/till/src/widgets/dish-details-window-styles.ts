import { css } from "lit";

/**
 * Size the window from the screen so opening details and translating text cannot move its sides.
 */
export const dishDetailsWindowStyles = css`
  wt-dialog:is([data-sent-line-dialog], [data-product-info]) {
    --wt-dialog-max-width: min(100vw - 2 * var(--wt-space-3), var(--wt-modal-compact-width));
  }

  wt-dialog:is([data-sent-line-dialog], [data-product-info])::part(body) {
    inline-size: 100vw;
    max-inline-size: 100%;
  }
`;
