import type { Transaction } from "@waitron/db";
import { formatNameWithQuantity } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { unservedDishes, type UnservedBillDish } from "./meal-end.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { removePortions } from "./working-order-removal.js";
import { unfiredDishes } from "./working-order-serving.js";

/** The bill's dishes nobody sent to the kitchen. One waiting at the pass was sent. */
export async function heldDishes(tx: Transaction, billId: string): Promise<Set<string>> {
  const unfired = await unfiredDishes(tx, [billId]);
  return new Set(
    unfired.flatMap(({ id, ticketRequestedAt }) => (ticketRequestedAt === null ? [id] : [])),
  );
}

/**
 * Takes the bill's {@link heldDishes} off it, naming nobody and telling the kitchen nothing, and
 * answers their {@link dishesWithAmounts}. The bill may be left below its advances.
 */
export async function cancelHeldDishes(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<string[]> {
  const held = await heldDishes(tx, billId);
  if (held.size === 0) return [];
  const dishes = (await readRows(tx, billId)).filter(({ id }) => held.has(id));
  const targets = dishes.map(voidTargetOf);
  const named = (await unservedDishes(tx, billId)).filter(({ lineId }) => held.has(lineId));
  const options = { allowBelowAdvances: true, kitchenTold: true };
  await withSentOrderOpen(tx, billId, () =>
    removePortions(tx, cfg, billId, targets, BY_DAY_CLOSE, undefined, false, "VOID", options),
  );
  return dishesWithAmounts(named);
}

/** Each dish's name once, with how many (`Steak × 3`); one sold by measure is its name alone. */
export function dishesWithAmounts(dishes: readonly UnservedBillDish[]): string[] {
  const amounts = new Map<string, number>();
  for (const { dishName, unitName, quantity } of dishes)
    amounts.set(dishName, (amounts.get(dishName) ?? 0) + (unitName ? 0 : Number(quantity)));
  return [...amounts].map(([name, amount]) => formatNameWithQuantity(`${amount || ""}`, name));
}
