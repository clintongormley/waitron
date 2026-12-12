import { css } from "lit";
import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { largeSuccessMarkStyles } from "@waitron/ui/src/success-mark.js";
import { compactPadWidth } from "./numeric-pad.js";
import { cashPayoutStyles } from "./refund-payout.js";
import { choiceStackStyles } from "./choice-styles.js";
import { helpAnchorStyles } from "./help-badge.js";

export { typedAmountEntryStyles } from "./till-amount-entry.js";

/** The Give money back window's look, shared by its steps and the under-way view. */
export const giveBackStyles = css`
  wt-dialog[data-approval-covered] {
    --wt-dialog-scrim: transparent;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }
  p {
    overflow-wrap: anywhere;
    margin: 0;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
  }
  legend,
  .heading {
    font-weight: var(--wt-font-weight-bold);
    margin-bottom: var(--wt-space-2);
  }
  .muted,
  .reason {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .error {
    color: var(--wt-color-danger);
    font-size: var(--wt-font-size-sm);
  }
  .payout-method {
    padding-inline-start: var(--wt-space-4);
  }
  .body-step {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }
  .total {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  .choice {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  [data-outcome][data-completed] {
    text-align: center;
  }

  ${largeSuccessMarkStyles}
  .large-success-mark {
    inline-size: calc(var(--wt-tap-min) + var(--wt-space-5));
    block-size: calc(var(--wt-tap-min) + var(--wt-space-5));
    margin-inline: auto;
  }

  .large-success-mark wt-icon {
    inline-size: var(--wt-space-5);
    block-size: var(--wt-space-5);
  }
`;

export const giveBackDialogStyles = css`
  ${giveBackStyles}
  ${cashPayoutStyles}

  /* Why, its box, the amount, its keypad and the limit: one column as wide as the compact keypad. */
  .amount-column {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
    inline-size: 100%;
    max-inline-size: ${compactPadWidth};
    margin-inline: auto;
  }

  wt-top-bar[data-wrap-back]::part(back-label) {
    overflow-wrap: anywhere;
    text-wrap: wrap;
  }

  .body {
    max-inline-size: var(--wt-dialog-max-width);
    margin-inline: auto;
    padding: var(--wt-space-4);
    --wt-form-actions-surface: var(--wt-color-bg);
  }

  wt-foot-button-bar {
    --wt-foot-padding-inline: max(
      var(--wt-space-4),
      calc((100% - var(--wt-dialog-max-width)) / 2 + var(--wt-space-4))
    );
  }

  wt-dialog[data-approval-covered] wt-foot-button-bar {
    --wt-foot-padding-inline: max(
      var(--wt-space-4),
      calc((100% - var(--wt-till-chooser-dialog-width)) / 2 + var(--wt-space-4))
    );
  }

  wt-choice-tile {
    display: block;
    margin-block-end: var(--wt-space-2);
  }

  wt-choice-tile::part(button) {
    padding-block: var(--wt-space-2);
  }

  [data-how] wt-choice-tile::part(hint) {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  :is([data-what-for], legend) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-normal);
  }

  [data-how] + wt-switch {
    margin-block-start: calc(-1 * var(--wt-space-2));
  }

  [data-how] + wt-switch::part(label) {
    margin-inline-start: calc(-1 * var(--wt-space-2));
  }

  [data-find-bill] {
    --wt-action-border-color: var(--wt-color-border);
  }

  [data-outcome] {
    text-align: center;
  }

  [data-outcome]:focus {
    outline: none;
  }

  [data-outcome][data-completed] > p {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    text-wrap: balance;
  }

  wt-amount-block::part(amount) {
    font-size: calc((var(--wt-font-size-payment-amount) + var(--wt-font-size-lg)) / 2);
  }

  .lines > wt-dish-pick-row::part(portion) {
    box-sizing: content-box;
    min-block-size: var(--wt-tap-min);
  }

  .lines > wt-dish-pick-row:not(:last-child)::part(portion) {
    margin-block-end: var(--wt-space-1);
  }

  wt-stepper::part(stepper) {
    border-color: var(--wt-color-text-muted);
  }

  @media (width <= 480px) {
    .body {
      max-inline-size: none;
    }

    wt-foot-button-bar {
      --wt-foot-padding-inline: var(--wt-space-4);
    }

    wt-dish-pick-row::part(portion) {
      padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    }
  }

  ${helpAnchorStyles}
  ${choiceStackStyles}
  ${firstReadNoticeStyles}
`;
