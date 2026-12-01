import { newOrderItems } from "./new-order-count.js";
import type { OrderLine } from "./working-order.js";

/** Dish counts for the selection foot: every count is dishes, not rows. */
export interface SelectionCounts {
  readonly selected: number;
  /** Ticked dishes the bin removes. */
  readonly remove: number;
  /** Ticked dishes Send these sends. */
  readonly send: number;
}

/** The ticked new dishes, held by line object so a line keeps its tick when others move. */
export class OrderSelection {
  #ticked = new Set<OrderLine>();

  get size(): number {
    return this.#ticked.size;
  }

  has(line: OrderLine): boolean {
    return this.#ticked.has(line);
  }

  add(line: OrderLine): void {
    this.#ticked.add(line);
  }

  delete(line: OrderLine): void {
    this.#ticked.delete(line);
  }

  toggle(line: OrderLine): void {
    if (this.#ticked.has(line)) this.#ticked.delete(line);
    else this.#ticked.add(line);
  }

  clear(): void {
    this.#ticked.clear();
  }

  /** Drops the ticks of lines no longer in the order. */
  prune(lines: readonly OrderLine[]): void {
    const present = new Set(lines);
    for (const line of this.#ticked) if (!present.has(line)) this.#ticked.delete(line);
  }

  /** The ticked lines, in the order's order. */
  ticked(lines: readonly OrderLine[]): OrderLine[] {
    return lines.filter((line) => this.#ticked.has(line));
  }

  counts(
    lines: readonly OrderLine[],
    editable: (line: OrderLine) => boolean,
    sendable: (line: OrderLine) => boolean,
  ): SelectionCounts {
    const ticked = this.ticked(lines);
    return {
      selected: newOrderItems(ticked),
      remove: newOrderItems(ticked.filter(editable)),
      send: newOrderItems(ticked.filter(sendable)),
    };
  }
}
