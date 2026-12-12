import type { ReactiveController, ReactiveControllerHost } from "lit";

interface Quantities {
  texts: readonly string[];
  unit: boolean;
}

/** The quantities each list in an order draws, by the element the order's lists share. */
const drawn = new WeakMap<HTMLElement, Map<object, Quantities>>();

/** A CSS string that shows `texts` one under another. Each text's own line breaks would end the
 * string, and "\n" would start a line here where the row shows a space. */
export const rowQuantitiesText = (texts: readonly string[]) => {
  const lines = [...new Set(texts)]
    .sort()
    .map((text) =>
      text
        .replaceAll("\n", " ")
        .replace(/["\\\r\f]/gu, (char) => `\\${char.codePointAt(0)!.toString(16)} `),
    );
  return `"${lines.join("\\a ")}"`;
};

/**
 * Sets `--row-quantities` for every order row under the screen its host list stands in: all the
 * quantities drawn there (`rowQuantity`) when one of them has a unit, else nothing. `rowTextStyles`
 * sizes each row's quantity column to them, so the sent and new dishes' names start at one place.
 */
export class RowQuantities implements ReactiveController {
  #order: HTMLElement | undefined;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this);
  }

  hostConnected(): void {
    const root = this.host.getRootNode();
    this.#order = root instanceof ShadowRoot ? (root.host as HTMLElement) : this.host;
    this.hostUpdated();
  }

  hostUpdated(): void {
    const cells = [...(this.host.shadowRoot?.querySelectorAll(".row-qty") ?? [])];
    this.#publish({
      texts: cells.map((cell) => cell.textContent!.trim()),
      unit: cells.some((cell) => cell.hasAttribute("data-unit")),
    });
  }

  hostDisconnected(): void {
    this.#publish({ texts: [], unit: false });
    this.#order = undefined;
  }

  #publish(quantities: Quantities): void {
    const order = this.#order;
    if (order === undefined) return;
    const lists = drawn.get(order) ?? new Map<object, Quantities>();
    drawn.set(order, lists);
    if (quantities.texts.length === 0) lists.delete(this);
    else lists.set(this, quantities);
    const all = [...lists.values()];
    const value = all.some(({ unit }) => unit)
      ? rowQuantitiesText(all.flatMap(({ texts }) => texts))
      : "";
    if (order.style.getPropertyValue("--row-quantities") === value) return;
    if (value === "") order.style.removeProperty("--row-quantities");
    else order.style.setProperty("--row-quantities", value);
  }
}
