import { noChange, unsafeCSS } from "lit";
import { AsyncDirective } from "lit/async-directive.js";
import { directive, type ElementPart } from "lit/directive.js";

const action = ":is(button, wt-button, .button, :is(span, section):has(> :is(button, wt-button)))";

export const BUTTON_ROW_STYLE = `
  .with-button-row,
  .button-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .with-button-row {
    column-gap: var(--wt-space-3);
  }
  /* Leave spare space to the heading unless the actions have a line of their own. */
  .with-button-row > :first-child {
    flex-grow: 9999;
  }
  .with-button-row > .button-row {
    flex-grow: 1;
  }
  .button-row[data-grouped] > [data-exit]:not(:has(+ [variant="danger"]:not(:last-child))),
  .button-row[data-grouped] > [data-exit] + [variant="danger"]:not(:last-child) {
    margin-inline-end: auto;
  }
  .button-row[data-grouped]:not(.tools) {
    justify-content: flex-end;
  }
  .button-row:not(.tools, [data-grouped]) > :where(:last-child:not(:only-child)) {
    margin-inline-start: auto;
  }
  .button-row[data-stacked] > ${action},
  .button-row[data-stacked] > :is(span, section) > :is(button, wt-button) {
    width: 100%;
  }
`;

export function buttonsOverflow(line: Element, buttons: HTMLElement[]): boolean {
  const gap = parseFloat(getComputedStyle(line).columnGap);
  let needed = -gap;
  for (const button of buttons) {
    const { flex, width } = button.style;
    button.style.flex = "none";
    button.style.width = "max-content";
    needed += button.getBoundingClientRect().width + gap;
    button.style.flex = flex;
    button.style.width = width;
  }
  return needed > line.getBoundingClientRect().width;
}

export const buttonRowStyles = unsafeCSS(BUTTON_ROW_STYLE);

export function fitButtonRowNow(row: Element): void {
  const buttons = [...row.querySelectorAll<HTMLElement>(`:scope > ${action}`)];
  const narrow = row.getBoundingClientRect().width < 600;
  row.toggleAttribute("data-grouped", buttons.length > 2 || (!narrow && buttons.length === 2));
  row.toggleAttribute(
    "data-stacked",
    narrow &&
      buttons.length > 1 &&
      ((buttons.length === 3 && row.hasAttribute("data-stack-three")) ||
        buttonsOverflow(row, buttons)),
  );
}

class FitButtonRow extends AsyncDirective {
  #row!: Element;
  #fit = () => fitButtonRowNow(this.#row);
  #size = new ResizeObserver(this.#fit);
  #labels = new MutationObserver(this.#fit);

  override render() {
    return noChange;
  }

  override update(part: ElementPart) {
    this.#row = part.element;
    this.reconnected();
    return noChange;
  }

  override reconnected() {
    this.#size.observe(this.#row);
    this.#labels.observe(this.#row, { childList: true, subtree: true, characterData: true });
  }

  override disconnected() {
    this.#size.disconnect();
    this.#labels.disconnect();
  }
}

export const fitButtonRow = directive(FitButtonRow);
