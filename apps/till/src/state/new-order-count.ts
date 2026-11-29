import { itemCount } from "./draft-groups.js";
import { takesExtras } from "./order-line.js";
import type { OrderLine } from "./working-order.js";

/** Whole units count by quantity; anything weighed or fractional counts as one (D4). A dish no
 * longer offered has no unit to read, so a whole quantity is counted as whole units. */
export function countsWholeUnits(line: OrderLine): boolean {
  return takesExtras(line.product) || (line.notOffered === true && /^\d+$/.test(line.quantity));
}

export function lineItems(line: OrderLine): number {
  return itemCount({ quantity: line.quantity, wholeUnits: countsWholeUnits(line) });
}

export function newOrderItems(lines: readonly OrderLine[]): number {
  return lines.reduce((sum, line) => sum + lineItems(line), 0);
}

/** Product id → items, every line of the product whatever its variant or choices (D7). */
export function newOrderByProduct(lines: readonly OrderLine[]): Map<string, number> {
  const byProduct = new Map<string, number>();
  for (const line of lines) {
    const id = line.product.id;
    byProduct.set(id, (byProduct.get(id) ?? 0) + lineItems(line));
  }
  return byProduct;
}

/**
 * {@link newOrderByProduct}, answering the same map while the counts are unchanged: the menu
 * browser redraws its tiles whenever it is handed a new map.
 */
export function memoNewOrderByProduct(): typeof newOrderByProduct {
  let last: Map<string, number> | undefined;
  return (lines) => {
    const counts = newOrderByProduct(lines);
    const kept = last;
    if (kept?.size === counts.size && [...counts].every(([id, n]) => kept.get(id) === n))
      return kept;
    last = counts;
    return counts;
  };
}
