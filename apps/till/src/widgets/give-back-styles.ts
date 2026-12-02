import { css } from "lit";
import { cashPayoutStyles } from "./refund-payout.js";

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
`;

export const giveBackDialogStyles = css`
  ${giveBackStyles}
  ${cashPayoutStyles}

  wt-top-bar[data-wrap-back]::part(back-label) {
    overflow-wrap: anywhere;
    text-wrap: wrap;
  }

  .body {
    max-inline-size: var(--wt-dialog-max-width);
    margin-inline: auto;
    padding: var(--wt-space-4);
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

  .refund-amount {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--wt-space-3);
    padding-block: var(--wt-space-2);
    border-block: var(--wt-field-line-width) solid var(--wt-color-border);
  }

  .refund-amount > span {
    padding-block: var(--wt-space-3);
    font-weight: var(--wt-font-weight-bold);
  }

  .refund-amount .required-mark {
    margin-inline-start: var(--wt-space-1);
    color: var(--wt-color-danger);
  }

  .refund-amount wt-price-input {
    flex: 0 0 calc(var(--wt-price-field-width) + var(--wt-space-5));
    max-inline-size: 55%;
  }

  .refund-amount wt-price-input::part(amount),
  .refund-amount wt-price-input::part(currency) {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  .refund-amount wt-price-input::part(currency) {
    color: var(--wt-color-text);
  }

  .refund-amount wt-price-input::part(amount) {
    text-align: end;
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

  [data-outcome][data-completed] > p {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
  }

  wt-amount-block::part(amount) {
    font-size: calc((var(--wt-font-size-payment-amount) + var(--wt-font-size-lg)) / 2);
  }

  .refund-tick {
    display: grid;
    place-items: center;
    inline-size: calc(var(--wt-tap-min) + var(--wt-space-5));
    block-size: calc(var(--wt-tap-min) + var(--wt-space-5));
    margin-inline: auto;
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-success);
    color: var(--wt-color-on-success);
  }

  .refund-tick wt-icon {
    color: inherit;
    inline-size: var(--wt-space-5);
    block-size: var(--wt-space-5);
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
`;
