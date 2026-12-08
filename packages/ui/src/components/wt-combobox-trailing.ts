import { css, html, nothing } from "lit";

/** An option's `trailing` text: muted after its label in the open row and on the closed field. */
export const trailingStyles = css`
  .option-trailing {
    flex: none;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-medium);
  }

  .trigger .option-trailing {
    margin-inline-end: var(--wt-space-1);
  }

  .width-option:has(.option-trailing) {
    display: flex;
    align-items: center;
    gap: var(--wt-space-4);
  }

  /* Both tracks grow equally until each holds its text on one line, so each part gets at least half
     the width beside the gap, or all it needs if less; the name's track takes any width left over. */
  .value-line,
  .option-line {
    display: grid;
    grid-template-columns: minmax(0, auto) minmax(0, max-content);
    align-items: center;
    gap: var(--wt-space-4);
    flex: 1;
    min-width: 0;
  }

  /* The width lets text less than a pixel too long for its track take that pixel from the space
     before the arrow and be drawn whole; max-content keeps text that fits where it was. */
  .value-line .option-trailing {
    overflow: hidden;
    text-overflow: ellipsis;
    text-wrap: nowrap;
    width: calc(100% - var(--wt-space-1) + 1px);
    max-width: max-content;
  }

  .option-line .option-trailing {
    text-align: end;
    overflow-wrap: break-word;
  }

  .option-line.whole-words {
    grid-template-columns: minmax(min-content, auto) minmax(min-content, max-content);
  }

  /* An open row is wider than the closed text by its bold chosen name, the panel's two 1px borders,
     the list's padding and the row's gap and tick, less the field's gap and chevron; reserving that
     difference makes the open list exactly as wide as the field. */
  .width-option:has(.option-trailing) {
    padding-inline-end: calc(
      2 * 1px + var(--wt-space-2) + var(--wt-font-size-md) - var(--wt-font-size-lg)
    );
  }

  .width-option:has(.option-trailing) > :first-child {
    font-weight: var(--wt-font-weight-bold);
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

/** Where an open row's `trailing` text would break inside a word, gives each part at least its
 * longest word, so the name wraps between its words first; where even the two longest words do
 * not fit side by side, the row keeps the shared split and the word breaks. Reads and writes are
 * batched, so a long list costs three layouts, not three a row. */
export function keepWordsWhole(list: HTMLElement): void {
  const lines = [...list.querySelectorAll<HTMLElement>(".option-line")];
  for (const line of lines) line.classList.remove("whole-words");
  const parts = lines.map((line) => ({ line, trailing: line.lastElementChild as HTMLElement }));
  const drawn = parts.map(({ trailing }) => trailing.getBoundingClientRect().width);
  for (const { trailing } of parts) trailing.style.width = "min-content";
  const breaking = parts.filter(
    ({ trailing }, index) => drawn[index]! + 0.01 < trailing.getBoundingClientRect().width,
  );
  for (const { trailing } of parts) trailing.style.width = "";
  for (const { line } of breaking) line.classList.add("whole-words");
  const overflowing = breaking.filter(
    ({ line, trailing }) =>
      trailing.getBoundingClientRect().right > line.getBoundingClientRect().right + 0.01,
  );
  for (const { line } of overflowing) line.classList.remove("whole-words");
}
