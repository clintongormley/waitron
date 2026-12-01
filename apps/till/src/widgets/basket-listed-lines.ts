import { grossOf } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { lineAdjustTarget, rowAdjustTarget } from "../state/adjust-target.js";
import { dishGross, extraGross } from "../state/order-line.js";
import type { OrderLine, SelectedExtra } from "../state/working-order.js";
import type { AdjustTarget } from "./adjustment-dialog.js";
import { lineTotal } from "./price-was.js";

/** The stored dishes a basket line stands for: every member of a retrieved row of identical
 * portions, or its one dish. Null when the listing lacks one of them. */
export function listedDishes(
  line: OrderLine,
  byId: (id: string | undefined) => TabLine | undefined,
): TabLine[] | null {
  const ids = line.portionLineIds ?? [line.workingOrderLineId];
  const dishes = ids.map(byId);
  return dishes.every((dish) => dish !== undefined) ? dishes : null;
}

export const lineIdsOf = (dishes: readonly TabLine[]) =>
  dishes.length > 1 ? { lineIds: dishes.map((dish) => dish.id) } : {};

/** A row of several portions is adjusted as one target over all of them; its extras have their
 * own Discount…, as a line of one's do. */
export function dishesTarget(
  dishes: readonly TabLine[],
  listing: { lines: readonly TabLine[] },
  name: string,
): AdjustTarget {
  if (dishes.length === 1) return lineAdjustTarget(dishes[0]!, listing.lines, name);
  const row = rowAdjustTarget(dishes, listing.lines, name);
  delete row.extras;
  return row;
}

/** The dish's total, and before it the total at its listed price when an adjustment changed it. */
export function dishTotal(line: OrderLine, listed: TabLine | undefined, placedPrice?: string) {
  const now = placedPrice === undefined ? dishGross(line) : grossOf(placedPrice, line.quantity);
  const unit = listed?.listUnitPriceGross;
  return lineTotal(unit === undefined ? now : grossOf(unit, line.quantity), now);
}

export function extraTotal(line: OrderLine, extra: SelectedExtra, listed: TabLine | undefined) {
  const now = extraGross(line, extra);
  const unit = listed?.listUnitPriceGross;
  const before =
    unit === undefined ? now : extraGross(line, { price: unit, quantity: extra.quantity });
  return lineTotal(before, now, "option-total");
}
