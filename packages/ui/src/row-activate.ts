import { css, html, nothing, type TemplateResult } from "lit";

export interface RowActivateOptions {
  /** The button's accessible name: the action and the row it opens, e.g. "Edit: Starters". */
  label: string;
  /** Receives the row's button, the element to give focus back to when what it opened closes. */
  onClick: (opener: HTMLButtonElement) => void;
  disabled?: boolean;
  /** Its `data-test` value. */
  test?: string;
}

/**
 * The row's button and the controls lifted above it, shared by `wt-data-table` and
 * `rowActivateStyles`. The button covers its row, or only a positioned cell it sits in, so a click
 * on blank space opens the row; the controls listed here sit above it and keep their own click.
 */
export const rowActivateButtonStyles = css`
  tr:has(> :is(td, th) > .row-activate) {
    position: relative;
  }

  .row-activate {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    z-index: 0;
  }

  .row-activate:disabled {
    cursor: default;
  }

  .row-activate:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  tr:has(> :is(td, th) > .row-activate)
    > :is(td, th)
    :is(
      button,
      a,
      input,
      select,
      textarea,
      label,
      wt-button,
      wt-row-actions,
      wt-relative-time,
      wt-switch,
      wt-combobox,
      wt-input,
      .handle
    ):not(.row-activate) {
    position: relative;
    z-index: 1;
  }
`;

/**
 * For a hand-built `<table>` whose rows open something, as `wt-data-table`'s `rowClick` does.
 * Put `rowActivate(…)` in any cell of a row and adopt `rowActivateStyles`. A hovered row, or one
 * holding keyboard focus, takes `--wt-row-activate-surface` when a screen sets it, the lifted
 * surface otherwise.
 */
export const rowActivateStyles = css`
  ${rowActivateButtonStyles}

  tr:has(> :is(td, th) > .row-activate):not([data-dragging]):is(:hover, :has(:focus-visible))
    > :is(td, th) {
    background: var(--wt-row-activate-surface, var(--wt-color-surface-lifted));
  }
`;

export function rowActivate({
  label,
  onClick,
  disabled = false,
  test,
}: RowActivateOptions): TemplateResult {
  return html`<button
    type="button"
    class="row-activate"
    aria-label=${label}
    data-test=${test ?? nothing}
    .disabled=${disabled}
    @click=${(event: Event) => {
      event.stopPropagation();
      onClick(event.currentTarget as HTMLButtonElement);
    }}
  ></button>`;
}

/**
 * A cell layered above the row's button, such as a sticky one with its own background, catches a
 * click on its blank space; give it `@click=${clickRowFromCell}` so that space opens the row too.
 * A click inside the cell's content is left to that content.
 */
export function clickRowFromCell(event: Event): void {
  if (event.target !== event.currentTarget) return;
  (event.currentTarget as HTMLElement)
    .closest("tr")
    ?.querySelector<HTMLButtonElement>(":scope > :is(td, th) > .row-activate")
    ?.click();
}
