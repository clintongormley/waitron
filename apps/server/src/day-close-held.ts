import type { Transaction } from "@waitron/db";
import { centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import type { TakenOffDish } from "./closed-by-box.js";
import { unservedDishes } from "./meal-end.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import type { ServedBillDish } from "./served-dishes.js";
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
  const targets = dishes.map(voidTargetOf);
  const options = { allowBelowAdvances: true, kitchenTold: true };
  await withSentOrderOpen(tx, billId, () =>
    removePortions(tx, cfg, billId, targets, BY_DAY_CLOSE, undefined, false, "VOID", options),
  );
  return dishes.map(({ id, name, variantName, quantity, setMenuLineId }) => {
    const { unitName, hardwareUnit } = unserved.find(({ lineId }) => lineId === id) ?? {};
    const charged = rows.filter((row) => row.id === id || row.parentLineId === id);
    return {
      ...{ name, variantName, quantity: thousandthsToDecimal(quantity) },
      ...(unitName && { unitName }),
      ...(hardwareUnit && { hardwareUnit }),
      total:
        setMenuLineId === null
          ? centsToDecimal(charged.reduce((sum, { lineTotal }) => sum + lineTotal, 0))
          : null,
    };
  });
}
