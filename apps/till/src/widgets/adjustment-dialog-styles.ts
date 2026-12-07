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
