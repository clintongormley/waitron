import { desc, eq, sql } from "drizzle-orm";
import { billReopenings, invoiceDeliveries, printJobs, type Transaction } from "@waitron/db";
import { isValidEmail } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { UNDELIVERED_KEY } from "./owed-receipts.js";
import type { RequestEffects } from "./trading-context.js";
import "./errors.js";

/** What the box did with the corrected receipt a refund filed; `listed` is not delivered, under
 * Alerts. */
export type RefundReceipt =
  { way: "emailed"; recipient: string } | { way: "printed" } | { way: "listed" };

/** A refund request's `receipt`, as the choice for `billId`'s corrected receipt; none when absent. */
export function parseRefundReceiptWay(
  billId: string,
  value: unknown,
): Pick<RequestEffects, "receiptWay"> {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid("receipt");
  const { medium, recipient } = value as Record<string, unknown>;
  if (medium === "print") return { receiptWay: { billId, email: null } };
  if (medium !== "email") throw invalid("receipt.medium");
  if (typeof recipient !== "string" || !isValidEmail(recipient)) throw invalid("receipt.recipient");
  return { receiptWay: { billId, email: recipient.trim() } };
}

/**
 * How the correction of `billId`'s latest reopening was first delivered, when the refund completed
 * at `completedAt` while that reopening was open and it has since closed with one. Undefined
 * otherwise, and when the correction went a way no settle close sends it. A part refund whose bill a
 * later payment or refund closed also reads that correction.
 */
export async function readRefundReceipt(
  tx: Transaction,
  billId: string,
  completedAt: string | null,
): Promise<RefundReceipt | undefined> {
  const [reopening] = await tx
    .select()
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, billId))
    .orderBy(desc(sql`${billReopenings}.rowid`))
    .limit(1);
  if (
    completedAt === null ||
    reopening === undefined ||
    reopening.closedAt === null ||
    reopening.correctiveSaleId === null ||
    completedAt < reopening.reopenedAt ||
    completedAt > reopening.closedAt
  )
    return undefined;
  const saleId = reopening.correctiveSaleId;
  const deliveries = await tx
    .select({ requestKey: invoiceDeliveries.requestKey, recipient: invoiceDeliveries.recipient })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));
  // A settle close emails under its reopening's id, so a later copy to another address is not read.
  const emailed = deliveries.find(({ requestKey }) => requestKey === reopening.id);
  if (emailed !== undefined) return { way: "emailed", recipient: emailed.recipient! };
  if (deliveries.some(({ requestKey }) => requestKey === `${UNDELIVERED_KEY}${saleId}`))
    return { way: "listed" };
  const [printed] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(eq(printJobs.saleId, saleId))
    .limit(1);
  return printed && { way: "printed" };
}
