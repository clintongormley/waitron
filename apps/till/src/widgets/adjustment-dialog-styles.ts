import { css } from "lit";

export const adjustmentDialogStyles = css`
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }

  .body[data-fixed-width] {
    inline-size: min(
      var(--wt-till-form-column-width),
      calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
    );
  }

  /* The compact keys take the column's width, lined up with the fields above. */
  .body[data-fixed-width] till-numeric-pad[compact] {
    max-inline-size: none;
  }

  wt-full-screen-panel .body {
    padding: var(--wt-space-3);
  }

  wt-full-screen-panel .choice legend,
  wt-segmented-control::part(label) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
  }

  wt-segmented-control {
    max-inline-size: none;
  }

  wt-segmented-control::part(button) {
    font-size: var(--wt-font-size-md);
  }

  .reason-tiles {
    display: grid;
    gap: var(--wt-space-2);
  }

  wt-foot-button-bar {
    --wt-foot-padding-inline: var(--wt-space-3);
  }

  .form-message {
    padding-inline: var(--wt-space-3);
  }

  .scope {
    margin: 0;
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  .lead,
  .detail {
    margin: 0;
  }

  .detail {
    color: var(--wt-color-text-muted);
    overflow-wrap: anywhere;
  }

  .required,
  .field-error {
    color: var(--wt-color-danger);
  }

  .required {
    margin-inline-start: var(--wt-space-1);
  }

  .field-error {
    margin: var(--wt-space-1) 0 0;
    font-size: var(--wt-font-size-sm);
  }

  .takes-off {
    margin: 0;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .approval {
    margin: 0;
    font-weight: var(--wt-font-weight-bold);
  }
`;
