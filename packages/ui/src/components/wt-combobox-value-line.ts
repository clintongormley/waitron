import { type TemplateResult, css, html } from "lit";
import { trailingParts } from "./wt-combobox-trailing.js";

/** The closed field's line of a choice with trailing text: the name, then the trailing text. */
export const valueLineStyles = css`
  /* The closed field cuts the name first, down to its least (see leastName); below that the
     trailing text moves onto a line of its own, wrapping between its words where it is wider. */
  .value-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--wt-space-4);
    flex: 1;
    min-width: 0;
  }

  /* Under a min-content constraint a flexible track keeps its fixed minimum of 0, so the name's
     smallest width is its least alone, while its widest is still the whole name. */
  .value-name {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    flex: 1 1 0;
    max-width: 100%;
  }

  .value-name > .value {
    grid-row: 1;
    grid-column: 1 / 3;
  }

  .name-least {
    grid-row: 1;
    grid-column: 1;
    height: 0;
    visibility: hidden;
    text-wrap: nowrap;
  }

  .value-line .option-trailing {
    max-width: calc(100% - var(--wt-space-1));
    overflow-wrap: break-word;
  }

  .field[data-boxed] .name-least {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-medium);
  }

  :host([stable-width]) .value-name > .value {
    grid-column: 1 / 3;
  }
`;

/** The shortest a closed field cuts a name to before its trailing text moves under it: the first
 * word and an ellipsis, or its first six characters and an ellipsis when that word is longer; a
 * name of one word of seven characters or fewer stays whole. */
export function leastName(name: string): string {
  const characters = [...name.trim()];
  const first = [...name.trim().split(/\s/)[0]!];
  if (first.length === characters.length && first.length <= LEAST_CHARACTERS + 1) return name;
  return `${first.slice(0, LEAST_CHARACTERS).join("")}…`;
}

const LEAST_CHARACTERS = 6;

/** The closed field's name with its trailing text after it, or under it where both do not fit. */
export function valueLine(value: TemplateResult, name: string, trailing: string, id: string) {
  return html`<span class="value-line"
    ><span class="value-name"
      >${value}<span class="name-least" aria-hidden="true">${leastName(name)}</span></span
    ><span id=${id} class="option-trailing">${trailingParts(trailing)}</span></span
  >`;
}
