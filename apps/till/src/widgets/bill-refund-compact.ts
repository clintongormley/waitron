import { css, unsafeCSS } from "lit";
import { COMPACT_KEYS } from "./compact-keys.js";

/** The overpaid refund sheet on a screen too short for full-size keys. */
export const billRefundCompactStyles = css`
  @media ${unsafeCSS(COMPACT_KEYS)} {
    wt-step-sheet .body[data-compact]:has([data-refund-reason]) {
      gap: var(--refund-gap, var(--wt-space-1));
    }
    wt-step-sheet:has([data-pay-refunded]) {
      --refund-gap: calc(var(--wt-space-1) / 2);
      --wt-field-height: var(--wt-tap-min);
      --wt-menu-sheet-handle-gap: var(--wt-space-1);
    }
    [slot="footer"]:has([data-pay-refunded]) {
      margin-block: calc(-1 * var(--wt-space-2)) calc(-1 * var(--wt-space-1));
    }
    [slot="footer"]:has([data-pay-refunded]) [data-left] {
      margin-bottom: var(--wt-space-1);
    }
    wt-step-sheet:has([data-pay-refunded]) wt-price-input::part(amount),
    wt-step-sheet:has([data-pay-refunded]) wt-price-input::part(currency) {
      padding-top: var(--wt-space-3);
    }
    wt-step-sheet:has([data-refund-reason]) .sheet-title {
      margin-block: 0;
    }
    wt-step-sheet .body:has([data-refund-reason]) [data-how] {
      gap: var(--wt-space-1);
    }
    wt-step-sheet .body:has([data-refund-reason]) wt-choice-tile::part(button) {
      min-block-size: var(--wt-tap-min);
    }
    wt-step-sheet .body:has([data-refund-reason]) till-numeric-pad[compact] {
      --wt-till-keypad-row-height: var(--wt-tap-min);
      --wt-till-keypad-gap: calc(var(--wt-space-1) / 2);
    }
  }
`;
