import { css } from "lit";

/**
 * The body asks for the screen's width so its content cannot size the window. Its percentage
 * limit takes effect once the window's width is known.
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
