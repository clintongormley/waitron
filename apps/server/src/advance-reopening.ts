import { and, eq, isNull } from "drizzle-orm";
import { saleSettlements, sales, workingOrders, type Transaction } from "@waitron/db";
import { AppError, hasCode } from "@waitron/shared";
import { advancesTakenOff, refuseTakenOffAdvance } from "./advance-taken-off.js";
import { billOfAdvance } from "./bill-advances.js";
import { closeSettledReopenedBill } from "./bill-reopen-close.js";
import { refuseUnreopenable, reopenForAdvance } from "./bill-reopen.js";
import { readCorrectionLegs } from "./invoice-correction-legs.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

/** The printed bill, not fully paid, whose ticket took the advance `saleId` off. */
async function unpaidBillTakingOff(tx: Transaction, saleId: string): Promise<string | undefined> {
  const final = (await advancesTakenOff(tx, [saleId])).get(saleId);
  if (final === undefined) return undefined;
  const [bill] = await tx
    .select({ id: workingOrders.id })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(
      and(
        eq(sales.id, final.saleId),
        eq(workingOrders.status, "placed"),
        isNull(saleSettlements.id),
      ),
    );
  return bill?.id;
}

/**
 * Refuses a correction of the advance `saleId` once a ticket took it off, as
 * {@link refuseTakenOffAdvance} does, unless that ticket's bill can be corrected with it
 * ({@link correctBillOfAdvance}). Money still moving on that bill, or a copied bill's unanswered
 * question, is refused as itself: it passes.
 */
export async function refuseUncorrectableAdvance(tx: Transaction, saleId: string): Promise<void> {
  const billId = await unpaidBillTakingOff(tx, saleId);
  if (billId === undefined) return refuseTakenOffAdvance(tx, saleId);
  try {
    await refuseUnreopenable(tx, billId);
  } catch (error) {
    if (error instanceof AppError && hasCode(error, "bill.left_unpaid"))
      return refuseTakenOffAdvance(tx, saleId);
    throw error;
  }
}

/**
 * Whether the right to refund the advance `saleId` at `at` is enough to correct it: its printed
 * ticket already took it off then, and is of that trading day. An earlier day's ticket asks
 * `sale.rectify`, as reopening its bill does, and so does an advance no ticket took off.
 */
export async function refundApprovesCorrection(
  tx: Transaction,
  saleId: string,
  at: Date,
): Promise<boolean> {
  const final = (await advancesTakenOff(tx, [saleId])).get(saleId);
  if (final === undefined) return false;
  const [ticket] = await tx
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.id, final.saleId));
  const { issuedAt } = ticket!;
  return Date.parse(issuedAt) <= at.getTime() && !(await receivedOnEarlierDay(tx, issuedAt, at));
}

/**
 * The approval `correction` files on when that is its refund's: one completed refund gave its whole
 * amount back, that refund's right was enough to open it ({@link refundApprovesCorrection}, judged
 * as of the opening) and its advance's bill is still unpaid. Undefined otherwise, as when the money
 * came back in parts: core takes no less than one whole refund (`authorizeAdvanceRefund`).
 */
export async function approvalOfRefunds(
  tx: Transaction,
  correction: { id: string; originalSaleId: string; createdAt: string; gross: number },
): Promise<{ advanceCorrectionId: string; billPaymentId: string } | undefined> {
  const { id, originalSaleId, createdAt, gross } = correction;
  if ((await unpaidBillTakingOff(tx, originalSaleId)) === undefined) return undefined;
  if (!(await refundApprovesCorrection(tx, originalSaleId, new Date(createdAt)))) return undefined;
  const { refunds } = await readCorrectionLegs(tx, id);
  if (!refunds.some((one) => one.state === "completed" && one.appliedAmount === gross))
    return undefined;
  const { billPaymentId } = (await billOfAdvance(tx, originalSaleId))!;
  return { advanceCorrectionId: id, billPaymentId };
}

/**
 * Once the advance `saleId`'s correction is filed, files the correction of the printed bill that
 * took it off, by reopening that bill and closing it again, on the approval `who` holds, the
 * correction's own. Does nothing when no unpaid bill did, or when that bill is reopened already: its
 * own close files its correction.
 */
export async function correctBillOfAdvance(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  saleId: string,
  who: { requestedBy: string; authorizedBy: string },
): Promise<void> {
  const billId = await unpaidBillTakingOff(tx, saleId);
  if (billId === undefined) return;
  await reopenForAdvance(tx, deps, billId, who);
  await closeSettledReopenedBill(tx, deps, cfg, billId, who.requestedBy);
}
