import { css } from "lit";

export const actionRowStyles = css`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: start;
  text-align: start;
  gap: var(--wt-space-3);
  width: 100%;
  min-width: var(--wt-tap-min);
  min-height: var(--wt-tap-min);
  padding: var(--wt-space-1) var(--wt-space-4) var(--wt-space-1) var(--wt-space-3);
  border: 0 solid transparent;
  border-radius: var(--wt-sheet-row-radius, var(--wt-radius-sm));
  background: transparent;
  color: var(--wt-color-text);
  font: inherit;
  font-size: var(--wt-font-size-md);
  font-weight: var(--wt-font-weight-normal);
  text-decoration: none;
  cursor: pointer;
`;

export const actionDividerStyles = css`
  align-self: stretch;
  margin: var(--wt-space-1) 0;
  border: 0;
  border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
`;

export const actionChoiceStyles = css`
  [data-row-choice] {
    ${actionRowStyles}
    --wt-menu-row-outer-divider: var(--wt-sheet-row-divider-width, 0px);
    border-block-end: var(--wt-menu-row-outer-divider) solid var(--wt-color-border);
  }
  [data-row-choice] > wt-menu-row {
    --wt-sheet-row-divider-width: 0px;
  }
  [data-row-choice]:has(> wt-menu-row[label]) {
    padding: 0;
  }
  [data-menu-options] > [data-row-choice] {
    border-radius: 0;
  }
  [data-menu-options] > [data-row-choice] + [data-row-choice] {
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  [data-row-choice][aria-checked="true"] {
    background: var(--wt-color-surface-lifted);
  }
  [data-row-choice]:not([aria-disabled="true"]):is(:hover, :active) {
    background: var(--wt-color-field-fill);
  }
  [data-row-choice][aria-disabled="true"]:not([aria-busy="true"]) {
    color: var(--wt-color-text-muted);
    cursor: not-allowed;
  }
  /* Its content fades, not the line under it. A busy choice keeps full strength, as a loading
     button keeps its label. */
  [data-row-choice]:is(:disabled, [aria-disabled="true"]) {
    opacity: 1;
  }
  [data-row-choice]:is(:disabled, [aria-disabled="true"]):not([aria-busy="true"]) > * {
    opacity: var(--wt-opacity-disabled);
  }
  [data-row-choice][aria-busy="true"] {
    cursor: progress;
  }
  [data-row-choice] wt-icon {
    flex: none;
    color: var(--wt-color-text-muted);
  }
  [data-row-choice] > [data-row-check][name="choice-check"] {
    color: var(--wt-color-primary);
  }
  [aria-checked="false"] > [data-row-check] {
    visibility: hidden;
  }
`;
