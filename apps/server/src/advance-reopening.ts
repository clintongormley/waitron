import { refundParentOf } from "./refund-parent.js";
import { and, eq, isNull } from "drizzle-orm";
import {
  refunds as refundRows,
  saleSettlements,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { AppError, hasCode } from "@waitron/shared";
import { advancesTakenOff, refuseTakenOffAdvance } from "./advance-taken-off.js";
import { billOfAdvance } from "./bill-advances.js";
import { closeSettledReopenedBill } from "./bill-reopen-close.js";
import { refuseUnreopenable, reopenForAdvance } from "./bill-reopen.js";
import { readCorrectionLegs, type InvoiceCorrectionRow } from "./invoice-correction-legs.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

type StoredCorrection = Pick<
  InvoiceCorrectionRow,
  "id" | "originalSaleId" | "createdAt" | "state" | "gross" | "submissionId"
>;

/** The ticket that took the advance `saleId` off: when it was issued, and its bill while that is
 * printed and not fully paid. Undefined when no ticket did. */
async function ticketTakingOff(
  tx: Transaction,
  saleId: string,
): Promise<{ issuedAt: string; unpaidBillId: string | null } | undefined> {
  const final = (await advancesTakenOff(tx, [saleId])).get(saleId);
  if (final === undefined) return undefined;
  const [ticket] = await tx
    .select({ issuedAt: sales.issuedAt, unpaidBillId: workingOrders.id })
    .from(sales)
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .leftJoin(
      workingOrders,
      and(
        eq(workingOrders.id, sales.workingOrderId),
        eq(workingOrders.status, "placed"),
        isNull(saleSettlements.id),
      ),
    )
    .where(eq(sales.id, final.saleId));
  return ticket;
}

/**
 * Refuses a correction of the advance `saleId` once a ticket took it off, as
 * {@link refuseTakenOffAdvance} does, unless that ticket's bill can be corrected with it
 * ({@link correctBillOfAdvance}). Money still moving on that bill, or a copied bill's unanswered
 * question, is refused as itself: it passes.
 */
export async function refuseUncorrectableAdvance(tx: Transaction, saleId: string): Promise<void> {
  const ticket = await ticketTakingOff(tx, saleId);
  if (ticket === undefined) return;
  if (ticket.unpaidBillId === null) return refuseTakenOffAdvance(tx, saleId);
  try {
    await refuseUnreopenable(tx, ticket.unpaidBillId);
  } catch (error) {
    if (error instanceof AppError && hasCode(error, "bill.left_unpaid"))
      return refuseTakenOffAdvance(tx, saleId);
    throw error;
  }
}

/**
 * Whether the right to refund the advance `saleId` is enough to open its correction at `at`: a
 * printed ticket took it off, and is not of an earlier trading day than `at`. An earlier day's
 * ticket asks `sale.rectify`, as reopening its bill does, and so does an advance no ticket took off.
 */
export async function refundApprovesCorrection(
  tx: Transaction,
  saleId: string,
  at: Date,
): Promise<boolean> {
  const ticket = await ticketTakingOff(tx, saleId);
  return ticket !== undefined && !(await receivedOnEarlierDay(tx, ticket.issuedAt, at));
}

/**
 * {@link refundApprovesCorrection} as of the opening of the stored `correction`. While it is open no
 * ticket can take its advance off (`advance.correction_open`), so one that did came first; after it
 * ends one can, and only the two times tell which came first.
 */
export async function refundApprovedCorrection(
  tx: Transaction,
  correction: StoredCorrection,
): Promise<boolean> {
  const ticket = await ticketTakingOff(tx, correction.originalSaleId);
  return ticket !== undefined && refundApproved(tx, ticket.issuedAt, correction);
}

async function refundApproved(
  tx: Transaction,
  issuedAt: string,
  { createdAt, state }: StoredCorrection,
): Promise<boolean> {
  if (state !== "open" && Date.parse(issuedAt) > Date.parse(createdAt)) return false;
  return !(await receivedOnEarlierDay(tx, issuedAt, new Date(createdAt)));
}

/**
 * The approval `correction` files on when that is its refund's: one completed refund gave its whole
 * amount back, that refund's right was enough to open it ({@link refundApprovedCorrection}) and its
 * advance's bill is still unpaid; or a closed bill took it off, where the refund's right is enough on
 * any day. Undefined otherwise, as when the money came back in parts: its
 * callers then file on another approval, though core would take the parts' sum
 * (`authorizeAdvanceRefund`).
 */
export async function approvalOfRefunds(
  tx: Transaction,
  correction: StoredCorrection,
): Promise<{ advanceCorrectionId: string; billPaymentId: string } | undefined> {
  const { id, originalSaleId, gross } = correction;
  const ticket = await ticketTakingOff(tx, originalSaleId);
  const bill = await billOfAdvance(tx, originalSaleId);
  if (bill === undefined) return undefined;
  if (ticket === undefined) {
    const parent = await refundParentOf(tx, bill.billPaymentId);
    if (parent.kind !== "tender" || parent.saleId !== originalSaleId) return undefined;
    const { refunds } = await readCorrectionLegs(tx, id);
    const given = refunds.find(
      (one) =>
        one.tenderId === parent.tenderId &&
        one.submissionId === correction.submissionId &&
        one.state === "completed" &&
        (one.appliedAmount === gross || one.lateRefundOf) &&
        one.tipAmount === 0,
    );
    if (given === undefined) return undefined;
    // Core files a late refund only on its first approver's right.
    if (given.lateRefundOf !== null) {
      const [first] = await tx
        .select({ authorizedBy: refundRows.authorizedBy })
        .from(refundRows)
        .where(eq(refundRows.id, given.lateRefundOf));
      if (first?.authorizedBy !== given.authorizedBy) return undefined;
    }
    return { advanceCorrectionId: id, billPaymentId: bill.billPaymentId };
  }
  if (ticket.unpaidBillId === null) {
    const [{ status } = { status: undefined }] = await tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, bill.workingOrderId));
    if (status !== "settled") return undefined;
  } else if (!(await refundApproved(tx, ticket.issuedAt, correction))) return undefined;
  const { refunds } = await readCorrectionLegs(tx, id);
  if (!refunds.some((one) => one.state === "completed" && one.appliedAmount === gross))
    return undefined;
  return { advanceCorrectionId: id, billPaymentId: bill.billPaymentId };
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
  const billId = (await ticketTakingOff(tx, saleId))?.unpaidBillId;
  if (!billId) return;
  await reopenForAdvance(tx, deps, billId, who);
  await closeSettledReopenedBill(tx, deps, cfg, billId, who.requestedBy, false);
}
