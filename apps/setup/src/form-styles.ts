import { css } from "lit";

export const actionsStyles = css`
  .actions {
    display: flex;
    gap: var(--wt-space-3);
    margin-top: var(--wt-space-4);
  }
`;

export const fieldStyles = css`
  .field {
    display: block;
    margin-bottom: var(--wt-space-4);
  }
`;

/** Two short fields that belong together share a row while each can still be five tap targets wide. */
export const pairStyles = css`
  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--wt-tap-min) * 5)), 1fr));
    column-gap: var(--wt-space-3);
  }
`;

export const introStyles = css`
  .intro {
    color: var(--wt-color-text-muted);
  }
`;

export const errorStyles = css`
  .error {
    color: var(--wt-color-danger);
    margin-top: var(--wt-space-3);
  }
`;

export const statusStyles = css`
  .status {
    margin: var(--wt-space-3) 0 0;
    color: var(--wt-color-text-muted);
  }
`;

export const helpLinkStyles = css`
  a {
    color: var(--wt-color-primary-text);
  }
`;

export const backupChoiceStyles = css`
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
  }
  legend {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    padding: 0;
    margin-bottom: var(--wt-space-1);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
  }
  ul {
    list-style: none;
    margin: 0 0 var(--wt-space-2);
    padding: 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  li + li {
    border-top: 1px solid var(--wt-color-border);
  }
  label {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    column-gap: var(--wt-space-3);
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-3);
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text);
    cursor: pointer;
  }
  input {
    margin: 0;
    accent-color: var(--wt-color-primary);
  }
`;
