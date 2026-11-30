import { css } from "lit";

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

  .body {
    max-inline-size: var(--wt-dialog-max-width);
    margin-inline: auto;
    padding: var(--wt-space-4);
  }

  wt-foot-button-bar {
    --wt-foot-padding-inline: max(var(--wt-space-4), calc((100% - var(--wt-dialog-max-width)) / 2));
  }

  wt-choice-tile {
    display: block;
    margin-block-end: var(--wt-space-2);
  }

  [data-outcome] {
    text-align: center;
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

  @media (width <= 480px) {
    .body {
      max-inline-size: none;
    }

    wt-dish-pick-row::part(portion) {
      padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    }
  }
`;
