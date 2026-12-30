import { css } from "lit";

export const bookingDialogStyles = css`
  .body {
    inline-size: min(
      var(--wt-form-max-width),
      calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
    );
    max-inline-size: 100%;
  }
  .field-loading > .first-read-notice {
    position: static;
  }
  .answers {
    --wt-tap-min: var(--wt-form-actions-button-height, inherit);
    --wt-action-font-size: var(--wt-form-actions-button-font-size, inherit);
    display: grid;
    gap: var(--wt-space-2);
  }
  .fields {
    display: grid;
    gap: var(--wt-space-4);
    --wt-count-row-inset: 0px;
  }
  dl.details {
    margin-block: 0;
  }
  dl.details + [part="booking-payment-line"],
  .body > .first-read-notice.inline {
    margin-block-start: var(--wt-space-3);
  }
  wt-menu-row {
    margin-block-start: var(--wt-space-4);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  strong {
    color: var(--wt-color-warning);
    font-size: var(--wt-font-size-sm);
  }
  [data-booking-cancel] {
    --wt-action-border-color: var(--wt-color-danger);
    --wt-action-text: var(--wt-color-danger);
  }
  wt-form-actions:not([stacked]) [data-booking-cancel] {
    margin-inline-end: auto;
  }
`;
