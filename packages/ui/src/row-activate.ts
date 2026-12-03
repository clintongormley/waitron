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
 * For a hand-built `<table>` whose rows open something, as `wt-data-table`'s `rowClick` does.
 * Put `rowActivate(…)` in any cell of a row and adopt `rowActivateStyles`: the button covers the
 * row, so a click on its blank space opens it, and the row's own controls sit above it. A screen
 * whose table sits on a surface other than the page's sets `--wt-row-activate-surface` on `:host`
 * in a style after this one, or on the table.
 */
export const rowActivateStyles = css`
  :host {
    --wt-row-activate-surface: var(--wt-color-surface-lifted);
  }

  tr:has(> td > .row-activate) {
    position: relative;
  }

  tr:has(> td > .row-activate):not([data-dragging]):is(:hover, :focus-within) > td {
    background: var(--wt-row-activate-surface);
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

  tr:has(> td > .row-activate)
    > td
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
    ?.querySelector<HTMLButtonElement>(":scope > td > .row-activate")
    ?.click();
}
