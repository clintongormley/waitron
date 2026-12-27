import { css, unsafeCSS, type CSSResult } from "lit";
import { UPRIGHT_PHONE } from "./chooser-styles.js";
import { COMPACT_KEYS } from "./compact-keys.js";

/** The tightest spacing, for a sheet that also holds `extra`. */
const tighterWith = (extra: CSSResult) => css`
  wt-step-sheet:has(${extra}) {
    --refund-gap: calc(var(--wt-space-1) / 2);
    --wt-field-height: var(--wt-tap-min);
    --wt-menu-sheet-handle-gap: var(--wt-space-1);
  }
  wt-step-sheet:has(${extra}) div[slot="footer"] {
    margin-block: calc(-1 * var(--wt-space-2)) calc(-1 * var(--wt-space-1));
  }
  wt-step-sheet:has(${extra}) [data-left-room][slot] {
    margin-bottom: var(--wt-space-1);
  }
  wt-step-sheet:has(${extra}) wt-price-input::part(amount),
  wt-step-sheet:has(${extra}) wt-price-input::part(currency) {
    padding-top: var(--wt-space-3);
  }
`;

/** The windows that refund on a screen too short for full-size keys. */
export const billRefundCompactStyles = css`
  @media ${unsafeCSS(COMPACT_KEYS)} {
    wt-step-sheet .body[data-compact][data-overpaid] {
      gap: var(--refund-gap, var(--wt-space-1));
    }
    ${tighterWith(css`[data-pay-refunded]`)}
    ${tighterWith(css`wt-combobox[name="drawer"]`)}
    wt-step-sheet > div[slot="heading"] > h2 {
      margin-block: 0 var(--wt-space-1);
    }
    wt-dialog .body[data-compact],
    wt-dialog .body[data-compact] [data-how] {
      gap: var(--wt-space-1);
    }
    :is(wt-step-sheet .body[data-overpaid], wt-dialog .body[data-compact])
      :is([data-how], wt-choice-tile, [name="reason"]) {
      margin-block: 0;
    }
    wt-step-sheet:has([data-overpaid]) .sheet-title {
      margin-block: 0;
    }
    wt-step-sheet .body[data-overpaid] [data-how] {
      gap: var(--wt-space-1);
    }
    :is(wt-step-sheet .body[data-overpaid], wt-dialog .body[data-compact])
      wt-choice-tile::part(button) {
      min-block-size: var(--wt-tap-min);
    }
    :is(wt-step-sheet .body[data-overpaid], wt-dialog .body[data-compact])
      till-numeric-pad[compact] {
      --wt-till-keypad-row-height: var(--wt-tap-min);
      --wt-till-keypad-gap: calc(var(--wt-space-1) / 2);
    }
  }
  @media ${unsafeCSS(COMPACT_KEYS)} and ${unsafeCSS(UPRIGHT_PHONE)} {
    ${tighterWith(css`.receipt-way wt-input`)}
  }
`;
