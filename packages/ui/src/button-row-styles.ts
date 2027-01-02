import { noChange, unsafeCSS } from "lit";
import { AsyncDirective } from "lit/async-directive.js";
import { directive, type ElementPart } from "lit/directive.js";
import { BUTTON_ROW_STYLE, buttonsOverflow } from "@waitron/ui-core/button-row-style";

export const buttonRowStyles = unsafeCSS(BUTTON_ROW_STYLE);

class FitButtonRow extends AsyncDirective {
  #row!: Element;
  #fit = () => {
    const buttons = [
      ...this.#row.querySelectorAll<HTMLElement>(":scope > :is(button, wt-button, .button)"),
    ];
    const narrow = this.#row.getBoundingClientRect().width < 600;
    this.#row.toggleAttribute(
      "data-grouped",
      buttons.length > 2 || (!narrow && buttons.length === 2),
    );
    this.#row.toggleAttribute(
      "data-stacked",
      narrow && buttons.length > 1 && buttonsOverflow(this.#row, buttons),
    );
  };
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
