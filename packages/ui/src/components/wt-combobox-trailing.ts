import { css, html, nothing } from "lit";

/** An option's `trailing` text: muted after its label in the open row and on the closed field. */
export const trailingStyles = css`
  .option-trailing {
    flex: none;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-medium);
  }

  .option .option-trailing {
    margin-inline-start: calc(var(--wt-space-4) - var(--wt-space-2));
  }

  .trigger .option-trailing {
    margin-inline-end: var(--wt-space-1);
  }

  .value-line,
  .width-option:has(.option-trailing) {
    display: flex;
    align-items: center;
    gap: var(--wt-space-4);
  }

  .value-line {
    flex: 1;
    min-width: 0;
  }

  :host([stable-width]) .value-line {
    grid-row: 1;
    grid-column: 1;
  }

  /* Unchosen rows of a single choice with trailing text keep the tick's place, so every row's
     trailing text ends at the same edge. */
  .tick-space {
    flex: none;
    width: var(--wt-font-size-md);
  }
`;

/** A hidden span the closed field reserves the width of: the option's closed text and its
 * `trailing` text together, spaced as the field draws them. */
export function widthOption(text: string, trailing: string | undefined) {
  return html`<span class="width-option" aria-hidden="true"
    ><span>${text}</span>${
      trailing ? html`<span class="option-trailing">${trailing}</span>` : nothing
    }</span
  >`;
}

/** A single choice's row end: the tick on the chosen row, or, where `keepPlace`, an empty space as
 * wide on the others. */
export function tick(selected: boolean, keepPlace: boolean) {
  if (selected) return html`<wt-icon class="tick" name="check" aria-hidden="true"></wt-icon>`;
  return keepPlace ? html`<span class="tick-space" aria-hidden="true"></span>` : nothing;
}
