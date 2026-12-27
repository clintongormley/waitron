import type { Transaction } from "@waitron/db";
import { addDecimal, compareDecimal } from "@waitron/shared";
import { ZERO } from "./bill-allocation.js";
import { readBillBalance } from "./bill-balance.js";
import type { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { refuseStoppingPendingPayment } from "./bill-reopen-close.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import { VENUE_SERVICE } from "./modules.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { releasePaidTableRound } from "./till-sale.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { TradingContext } from "./trading-context.js";

/** After a change by staff: {@link releaseWhenNothingOwed}, then on a reopened bill the refusals of
 * a change that cannot stand. The bill stays open, even when exactly paid, and nothing is filed. */
export async function afterStaffChange(
  ...change: Parameters<typeof issueIfFullyPaid>
): Promise<null> {
  const [tx, deps, cfg, workingOrderId] = change;
  await releaseWhenNothingOwed(tx, deps, cfg, workingOrderId);
  if (await isReopenedIn(tx, null, workingOrderId)) {
    await refuseGoodwillGivenAway(tx, deps, cfg, workingOrderId);
    await refuseStoppingPendingPayment(tx, deps, cfg, workingOrderId);
  }
  return null;
}

/** At a table that pays before sending, sends the dishes Pay and send saved once the bill owes
 * nothing, but never a held course. A copied bill waits for staff's answer. */
export async function releaseWhenNothingOwed(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "clock" | "log">,
  cfg: TradingContext & Parameters<typeof raiseDishesNotSent>[1],
  billId: string,
): Promise<void> {
  if ((await VENUE_SERVICE.findOrderContext(tx, billId))?.tablePayFirst !== true) return;
  if ((await unsentDishLines(tx, billId, "ungrouped")).length === 0) return;
  if ((await unansweredCopiedBillRefusal(tx, [billId])) !== null) return;
  const { outstanding, reserved } = await readBillBalance(tx, billId, { now: null });
  if (compareDecimal(addDecimal(outstanding, reserved), ZERO) > 0) return;
  const notSent = await releasePaidTableRound(tx, cfg, billId);
  if (notSent !== null)
    await raiseDishesNotSent(tx, cfg, null, billId, notSent, deps.clock.now().instant, deps.log);
}
