import { css, unsafeCSS } from "lit";
import { COMPACT_KEYS } from "./compact-keys.js";

/** The windows that refund, once `DialogKeysFit` finds them short of room. */
export const billRefundCompactStyles = css`
  .body[data-compact][data-tight],
  .body[data-compact][data-tight] [data-how] {
    gap: var(--refund-gap, var(--wt-space-2));
  }
  .body[data-tight]:has(:is([name="drawer"], [name="outside-note"])) {
    --refund-gap: var(--wt-space-1);
  }
  .body[data-tight] {
    --wt-field-height: var(--wt-tap-min);
  }
  .body[data-tight] wt-price-input::part(amount),
  .body[data-tight] wt-price-input::part(currency) {
    padding-top: var(--wt-space-3);
  }
  .body[data-compact][data-tight] :is([data-how], wt-choice-tile, [name="reason"]) {
    margin-block: 0;
  }
  wt-dialog .body[data-tight] wt-choice-tile::part(button) {
    min-block-size: var(--wt-tap-min);
    padding-block: 0;
  }
  /* What DialogKeysFit holds open when a field goes stands above the amount and its keys. */
  wt-dialog .body > wt-price-input,
  wt-step-sheet .body > till-numeric-pad {
    margin-block-start: auto;
  }
  @media ${unsafeCSS(COMPACT_KEYS)} {
    .body[data-tight] {
      --refund-gap: var(--wt-space-1);
    }
    .body[data-tight]:has(:is([name="drawer"], [name="outside-note"])) {
      --refund-gap: calc(var(--wt-space-1) / 2);
    }
    .body[data-tight] :is(wt-choice-tile, wt-answer-row)::part(button) {
      min-block-size: var(--wt-tap-min);
    }
    .body[data-tight] wt-answer-row::part(button),
    .body[data-tight]:is([data-tightest], :has(:is([name="drawer"], [name="outside-note"])))
      wt-choice-tile::part(button) {
      padding-block: 0;
    }
    :is(wt-dialog, wt-step-sheet):has([data-tight][data-tightest]) :is(h2, wt-choice-tile) {
      line-height: 1.1;
    }
    wt-dialog:has([data-tight][data-tightest])::part(heading-row) {
      margin-block-end: 0;
    }
    .body[data-tight] till-numeric-pad[compact] {
      --wt-till-keypad-row-height: var(--wt-tap-min);
      --wt-till-keypad-gap: calc(var(--wt-space-1) / 2);
    }
    wt-step-sheet:has([data-tight]) {
      --wt-menu-sheet-handle-gap: var(--wt-space-1);
    }
    wt-step-sheet:has([data-tight]) div[slot="footer"] {
      --wt-form-actions-button-height: var(--wt-tap-min);
      margin-block: calc(-1 * var(--wt-space-2)) calc(-1 * var(--wt-space-1));
    }
    wt-step-sheet:has([data-tight]) [data-left-room][slot] {
      margin-bottom: var(--wt-space-1);
    }
    wt-step-sheet:has([data-tight]) > div[slot="heading"]:has(h2) {
      display: flex;
      align-items: baseline;
      gap: var(--wt-space-3);
    }
    wt-step-sheet:has([data-tight]) :is(h2[slot], [slot="heading"] > h2) {
      margin-block: 0;
    }
  }
`;
