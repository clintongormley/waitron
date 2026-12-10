import { css } from "lit";

export const reasonsScreenBaseStyles = css`
  :host {
    display: block;
    min-width: 0;
    container-type: inline-size;
  }
  h1 {
    margin-top: 0;
  }
  .intro {
    margin-top: 0;
    color: var(--wt-color-text-muted);
  }
  .alert,
  .required,
  .field-error {
    color: var(--wt-color-danger);
  }
  .field-error {
    margin: var(--wt-space-1) 0 0;
    font-size: var(--wt-font-size-sm);
  }
  .form {
    display: grid;
    gap: var(--wt-space-4);
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    display: grid;
    gap: var(--wt-space-2);
    min-width: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--wt-space-2);
    font-weight: var(--wt-font-weight-bold);
  }
  .required {
    margin-inline-start: var(--wt-space-1);
  }
`;
