import type { Transaction } from "@waitron/db";
import { centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
import { familyOf, readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { readHeldBillDiscounts, targetOf } from "./bill-discounts-read.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import type { TakenOffDish } from "./closed-by-box.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { receiptDishesAmong } from "./kept-cancelled-dishes.js";
import { unservedDishes } from "./meal-end.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import type { ServedBillDish } from "./served-dishes.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { removePortions } from "./working-order-removal.js";
import { unfiredDishes } from "./working-order-serving.js";

/** The bill's dishes nobody sent to the kitchen. One waiting at the pass was sent, and one on the
 * receipt of a bill nobody has answered for may have been served and charged on the old box. */
export async function heldDishes(tx: Transaction, billId: string): Promise<Set<string>> {
  const unfired = await unfiredDishes(tx, [billId]);
  const held = unfired.flatMap((dish) => (dish.ticketRequestedAt === null ? [dish.id] : []));
  const unanswered = (await unansweredCopiedBillRefusal(tx, [billId])) !== null;
  const stay = new Set(unanswered ? await receiptDishesAmong(tx, held) : []);
  return new Set(held.filter((id) => !stay.has(id)));
}

/** Takes the bill's {@link heldDishes}, or every unserved dish not among `charged` when given, off it,
 * naming nobody and telling the kitchen nothing, and answers them. The bill
 * may be left below its advances. */
export async function cancelHeldDishes(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
  charged?: readonly ServedBillDish[],
): Promise<TakenOffDish[]> {
  const unserved = await unservedDishes(tx, billId);
  const off =
    charged === undefined
      ? await heldDishes(tx, billId)
      : new Set(unserved.map(({ lineId }) => lineId));
  for (const { lineId } of charged ?? []) off.delete(lineId);
  if (off.size === 0) return [];
  const rows = await readRows(tx, billId);
  const dishes = rows.filter(({ id }) => off.has(id));
  const { bill, worked } = await readHeldBillDiscounts(tx, billId);
  const stoodAt = new Map(rows.map(({ id, lineTotal }) => [id, [{ total: lineTotal }]]));
  for (const { id, lines } of worked.discounts) {
    const held = bill!.held.get(id)!;
    if (held.origin === "bill_share" || targetOf(held).kind === "bill") continue;
    for (const { lineId, rows: left } of lines) stoodAt.set(lineId, left);
  }
  const targets = dishes.map(voidTargetOf);
  const options = { allowBelowAdvances: true, kitchenTold: true };
  await withSentOrderOpen(tx, billId, () =>
    removePortions(tx, cfg, billId, targets, BY_DAY_CLOSE, undefined, false, "VOID", options),
  );
  return dishes.map((dish) => {
    const { unitName, hardwareUnit } = unserved.find(({ lineId }) => lineId === dish.id) ?? {};
    const { name, variantName, setMenuLineId } = dish;
    const quantity = thousandthsToDecimal(dish.quantity);
    const prices = familyOf(dish, rows).flatMap(({ id }) => stoodAt.get(id)!);
    const cents = prices.reduce((sum, { total }) => sum + total, 0);
    const total = setMenuLineId === null ? centsToDecimal(cents) : null;
    return { name, variantName, quantity, unitName, hardwareUnit, total };
  });
}
