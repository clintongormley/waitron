import type { ReactiveController, ReactiveControllerHost } from "lit";

/** The quantities each list in an order draws, by the element the order's lists share. */
const drawn = new WeakMap<HTMLElement, Map<object, readonly string[]>>();

const hasUnit = (quantity: string) => /[^\d.,\s-]/u.test(quantity);

/** A CSS string that shows `texts` one under another. */
const cssLines = (texts: readonly string[]) =>
  `"${texts.map((text) => text.replace(/["\\\n]/gu, (char) => `\\${char.codePointAt(0)!.toString(16)} `)).join("\\a ")}"`;

/**
 * Sets `--row-quantities` for every order row under the screen its host list stands in: all the
 * quantities drawn there when one of them has a unit, else nothing. `rowTextStyles` sizes each
 * row's quantity column to them, so the sent and new dishes' names start at one place.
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
    const cells = this.host.shadowRoot?.querySelectorAll(".row-qty") ?? [];
    this.#publish([...cells].map((cell) => cell.textContent!.trim()));
  }

  hostDisconnected(): void {
    this.#publish([]);
    this.#order = undefined;
  }

  #publish(quantities: readonly string[]): void {
    const order = this.#order;
    if (order === undefined) return;
    const lists = drawn.get(order) ?? new Map<object, readonly string[]>();
    drawn.set(order, lists);
    if (quantities.length === 0) lists.delete(this);
    else lists.set(this, quantities);
    const all = [...new Set([...lists.values()].flat())].sort();
    const value = all.some(hasUnit) ? cssLines(all) : "";
    if (order.style.getPropertyValue("--row-quantities") === value) return;
    if (value === "") order.style.removeProperty("--row-quantities");
    else order.style.setProperty("--row-quantities", value);
  }
}
