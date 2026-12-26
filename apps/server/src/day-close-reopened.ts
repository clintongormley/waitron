import { and, eq, not } from "drizzle-orm";
import { readVenueClock, sales, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, businessDayBounds, compareDecimal } from "@waitron/shared";
import { ZERO } from "./bill-allocation.js";
import { linkCardBillPayments, receivedHoldsMoney } from "./bill-payment-rows.js";
import { partPaymentTenders, readyToIssue } from "./bill-payment-settlement.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import { thisInstallation } from "./owed-receipts.js";
import { refreshWaitingOriginals } from "./receipt-print.js";
import { settleIssuedOrder } from "./till-sale.js";
import type { TradingContext } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePaymentInFlight } from "./working-order-edit-state.js";
import { ordersWithUnfiredDish } from "./working-order-serving.js";
import "./errors.js";

/**
 * Makes the reopened bill `billId` ready for the day close of the box `nodeId` to close. Refuses
 * `bill.reopened` when another installation issued its receipt ({@link thisInstallation}): after an
 * emergency switch the old box may have filed the same correction. A planned handover, a restore and
 * a change of producer are refused too, though not all of them carry that risk. Refuses
 * `bill.refund_in_progress` or `order.payment_in_flight` while its money is moving, and
 * `bill.dish_not_made` while it holds a dish the kitchen was not asked to make; then discards its
 * unsent basket.
 */
export async function readyForDayClose(
  tx: Transaction,
  billId: string,
  nodeId: string,
): Promise<void> {
  if (await tx.$count(sales, and(eq(sales.workingOrderId, billId), not(thisInstallation(nodeId)))))
    throw new AppError("bill.reopened", { workingOrderId: billId });
  await refusePaymentInFlight(tx, [billId]);
  if ((await ordersWithUnfiredDish(tx, [billId])).has(billId))
    throw new AppError("bill.dish_not_made", { workingOrderId: billId });
  await discardDayCloseDraft(tx, billId);
}

/**
 * Settles the issued, unpaid bill `billId`, just closed again with no till, when its payments come
 * to exactly what it owes, nothing included: with those payments, at the end of the business day it
 * was reopened in, or now if that is earlier. Prints nothing and sends nothing to the kitchen; an
 * original receipt still waiting at a printer is laid out again, so it asks for no money.
 */
export async function settleClosedWithNoTill(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock" | "log">,
  cfg: TradingContext,
  billId: string,
  reopenedAt: string,
): Promise<void> {
  const found = await readyToIssue(tx, billId, { closeZero: true }, false, false);
  if (!("ready" in found)) return;
  const { received, advancePayments, crediting, held, figures } = found.ready;
  const { saleId } = figures.issued!;
  const venueClock = await readVenueClock(tx);
  const { endAt } = businessDayBounds(venueClock, businessDayAt(venueClock, new Date(reopenedAt)));
  const settledAt = Math.min(Date.parse(endAt) - 1, deps.clock.now().instant.getTime());
  const paid =
    crediting ||
    held.some(
      (payment) => receivedHoldsMoney(payment) && compareDecimal(payment.netApplied, ZERO) > 0,
    );
  await settleIssuedOrder(
    tx,
    { workingOrderId: billId, saleId, paid, paidInFull: true },
    partPaymentTenders({ held, advances: figures.advances }),
    new Date(settledAt),
    deps.log,
  );
  await linkCardBillPayments(tx, received, saleId, advancePayments);
  await refreshWaitingOriginals(deps.backend, tx, cfg, billId, { justSettled: true });
}
