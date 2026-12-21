import { css } from "lit";

export const modifierPickerStyles = css`
  :host {
    --wt-line-course-field-height: var(--wt-field-height);
  }
  wt-combobox[name="course"] {
    --wt-field-height: max(var(--wt-tap-min), var(--wt-line-course-field-height));
  }
  /* The same warning box the pay screen draws round a refusal's reason. */
  .allergen-removal {
    --wt-removal-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
    margin-block: var(--wt-space-3);
    padding: var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-warning);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  .allergen-removal p {
    margin: 0 0 var(--wt-space-2);
  }
  .allergen-removal-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .allergen-removal-actions wt-button {
    --wt-tap-min: var(--wt-removal-action-height);
    --wt-action-font-size: var(--wt-font-size-lg);
  }
  h3 {
    margin: var(--wt-space-3) 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }
  ul {
    margin: 0 0 var(--wt-space-3);
    padding-inline-start: var(--wt-space-4);
  }
  [name="quantity"] {
    display: block;
    --wt-count-row-inset: 0;
    padding-block-end: var(--wt-space-3);
  }
  .min-quantity-action {
    margin-block: calc(-1 * var(--wt-space-2)) var(--wt-space-3);
  }
  /* In a host's window the groups line up with its other fields. */
  .inline-fields .choice-heading,
  .inline-fields .choice-tiles {
    padding-inline: 0;
  }
  .inline-fields .choice-group:last-of-type:not(:last-child) {
    margin-block-end: var(--wt-space-4);
  }
  /* A refusal is the reason Add is shut, so it has to be what the operator's eye lands on: the
         emphasis the basket gives .allergen-pending, in the danger colour because this one stops the
         dish being added rather than cautioning about it. */
  .refusal {
    margin: 0 0 var(--wt-space-3);
    color: var(--wt-color-danger);
    font-weight: var(--wt-font-weight-bold);
  }

  .extra-nutrition,
  .extra-allergens {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-2);
  }

  .extra-nutrition {
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  .allergen-chip {
    display: inline-block;
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-full);
  }

  .retained-extras {
    margin: 0 0 var(--wt-space-2);
  }

  .retained-extras > div {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-3);
    overflow-wrap: anywhere;
  }

  .retained-extras dd {
    margin: 0;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
`;
