import type { Transaction } from "@waitron/db";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { removePortions } from "./working-order-removal.js";
import { unfiredDishes } from "./working-order-serving.js";

/**
 * Takes the bill's dishes nobody sent to the kitchen off it, naming nobody and telling the kitchen
 * nothing, and answers whether there were any. One waiting at the pass was sent, and stays. The bill
 * may be left below its advances.
 */
export async function cancelHeldDishes(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<boolean> {
  const held = new Set(
    (await unfiredDishes(tx, [billId])).flatMap(({ id, ticketRequestedAt }) =>
      ticketRequestedAt === null ? [id] : [],
    ),
  );
  if (held.size === 0) return false;
  const targets = (await readRows(tx, billId)).filter(({ id }) => held.has(id)).map(voidTargetOf);
  const options = { allowBelowAdvances: true, kitchenTold: true };
  await withSentOrderOpen(tx, billId, () =>
    removePortions(tx, cfg, billId, targets, BY_DAY_CLOSE, undefined, false, "VOID", options),
  );
  return true;
}
