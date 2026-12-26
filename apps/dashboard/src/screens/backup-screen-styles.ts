import { cardFrameStyles } from "@waitron/ui";
import { css } from "lit";

export const backupScreenStyles = css`
  :host {
    display: block;
  }
  .title {
    margin: 0 0 var(--wt-space-4);
    color: var(--wt-color-text);
  }
  .parent-link + .title {
    margin-block-end: var(--wt-space-5);
  }
  h2 {
    margin: var(--wt-space-6) 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    color: var(--wt-color-text);
  }
  .card,
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }
  .card {
    max-width: var(--wt-form-max-width);
  }
  .recovery-pack {
    /* The desktop row needs room for the full Spanish action labels. */
    max-width: calc(var(--wt-form-max-width) * 1.6);
  }
  .page {
    display: grid;
    gap: var(--wt-space-5);
    max-inline-size: calc(var(--wt-form-max-width) * 11 / 9);
  }
  .page > * {
    min-inline-size: 0;
  }
  .box {
    ${cardFrameStyles}
    --wt-field-max-width: none;
    color: var(--wt-color-text);
  }
  .box > p {
    margin: 0;
  }
  .box > .form-message {
    --wt-form-message-margin: 0 0 var(--wt-space-3);
  }
  .places > .rows {
    margin-block-start: calc(-1 * var(--wt-space-3));
  }
  .places wt-menu-row {
    --wt-menu-row-padding-end: var(--wt-space-4);
  }
  .places .under {
    margin-block-start: calc(1px - var(--wt-space-2));
  }
  .rows > .entry:first-child::before {
    border: 0;
  }
  #backup-body {
    padding-block-end: calc(var(--wt-space-4) + var(--wt-space-3));
  }
  .form {
    padding-block-start: var(--wt-space-1);
    margin-block-end: calc(-1 * var(--wt-space-2));
  }
  /* The row's own space above its buttons stays out of the form's gap. Taken from the field, since a
     negative margin on the row would let it be held above the form. */
  .form > :has(+ wt-form-actions) {
    margin-block-end: calc(-1px - var(--wt-space-2));
  }
  .box > .form + * {
    margin-block-start: calc(var(--wt-space-3) * 2);
  }
  .form > wt-form-actions {
    --wt-form-message-margin: calc(1px + var(--wt-space-2) + var(--wt-space-4) - var(--wt-space-3))
      0 var(--wt-space-3);
  }
  .form + .form-message {
    --wt-form-message-margin: calc(var(--wt-space-3) * 2) 0 var(--wt-space-3);
  }
  .form h2 {
    margin: var(--wt-space-2) 0 0;
  }
  .form h2:first-child {
    margin-block-start: calc(-1 * var(--wt-space-1));
  }
  .unusable {
    display: grid;
    gap: var(--wt-space-3);
    justify-items: start;
  }
  .unusable > wt-banner {
    justify-self: stretch;
    border-radius: var(--wt-radius-md);
  }
  .weekdays {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
  }
  .checkbox {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    color: var(--wt-color-text);
  }
  .turn-off-actions {
    display: flex;
    justify-content: space-between;
    align-items: end;
    gap: var(--wt-space-2);
  }
  p + .turn-off-actions {
    margin-block-start: var(--wt-space-3);
  }
  .turn-off-actions > wt-button:only-child {
    margin-inline-start: calc(-1 * var(--wt-space-4));
  }
`;
