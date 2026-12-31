import { css } from "lit";

/** Receipt options after a payment. */
export const paidDeliveryStyles = css`
  .paid-delivery {
    margin: var(--wt-space-3);
  }

  .paid-delivery:has(> wt-button + wt-button) {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--wt-space-2);
  }

  .paid-delivery:has(> wt-button + wt-button) > wt-button {
    margin-block-end: var(--wt-space-2);
  }

  .paid-delivery:has(> wt-button + wt-button) > :not(wt-button) {
    flex: 0 0 100%;
  }

  .paid-delivery > .form-message {
    max-width: var(--wt-modal-compact-width);
    margin-inline: auto;
  }

  .paid-delivery > .form-message + .form-message {
    margin-top: var(--wt-space-3);
  }

  .paid-delivery [data-test="retry-receipt"] {
    inline-size: 100%;
    margin-block-end: var(--wt-space-2);
  }
`;
