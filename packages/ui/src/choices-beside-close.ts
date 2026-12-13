import { css, unsafeCSS } from "lit";

/**
 * For a `wt-form-actions` whose Close, Cancel or No is the first button of its main group, so all
 * of them can wrap as one row: `close` (a selector for that button) stays at the left of the first
 * line, and the other choices gather at the right, one that wraps alone under them with its right
 * edge level. The empty Cancel place leaves one gap before it.
 */
export function choicesBesideClose(close: string) {
  return css`
    wt-form-actions:not([stacked]) ${unsafeCSS(close)}:not([slot]) {
      margin-inline: calc(-1 * var(--wt-space-2)) auto;
    }
  `;
}
