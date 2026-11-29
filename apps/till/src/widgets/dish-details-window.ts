import { css } from "lit";

/**
 * The Dish details window holds a dish's choice tiles two across, so it takes a fixed width rather
 * than its content's: the screen less 12 px each side on a phone, the same in every language, and
 * never wider than a compact window. The body asks for the whole screen and the window's width limit
 * holds it in; its percentage limit counts only once the window's width is known.
 */
export const dishDetailsWindowStyles = css`
  wt-dialog[data-sent-line-dialog] {
    --wt-dialog-max-width: min(100vw - 2 * var(--wt-space-3), var(--wt-modal-compact-width));
  }

  wt-dialog[data-sent-line-dialog]::part(body) {
    inline-size: 100vw;
    max-inline-size: 100%;
  }
`;
