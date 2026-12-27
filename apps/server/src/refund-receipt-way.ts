import { and, desc, eq, gte, sql } from "drizzle-orm";
import { correctionTargetNamesACustomer } from "@waitron/core";
import { billReopenings, invoiceDeliveries, printJobs, sales, type Transaction } from "@waitron/db";
import { isValidEmail } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { UNDELIVERED_KEY } from "./owed-receipts.js";
import type { RequestEffects } from "./trading-context.js";
import "./errors.js";

/** What the box did with the corrected or first receipt a refund filed; `listed` is not delivered, under
 * Alerts, with the sale of a correction. */
export type RefundReceipt =
  { way: "emailed"; recipient: string } | { way: "printed" } | { way: "listed"; saleId?: string };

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
 * How the document a refund of `billId` completed at `completedAt` made due was first delivered:
 * the correction that closed the bill's latest reopening, when that was open at `completedAt`; else
 * the bill's first receipt, when issued since. Undefined when there is none, or no delivery of it
 * is found, as while the till is still to ask for a first receipt's print.
 */
export async function readRefundReceipt(
  tx: Transaction,
  billId: string,
  completedAt: string | null,
): Promise<RefundReceipt | undefined> {
  if (completedAt === null) return undefined;
  const reopening = await latestReopening(tx, billId);
  if (
    reopening !== undefined &&
    reopening.closedAt !== null &&
    completedAt >= reopening.reopenedAt &&
    completedAt <= reopening.closedAt
  ) {
    const sent = await deliveryOfCorrection(tx, reopening);
    return sent?.way === "listed" ? { ...sent, saleId: reopening.correctiveSaleId! } : sent;
  }
  const [first] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.workingOrderId, billId), gte(sales.issuedAt, completedAt)));
  return first && firstDeliveryOf(tx, first.id, `issuance:${first.id}`);
}

/** The correction a reopened bill closed with, whether it corrects a full invoice, and how it first
 * went out: no `way` when no delivery of it is found. */
export interface ClosingCorrection {
  saleId: string;
  fullInvoice: boolean;
  way?: RefundReceipt["way"];
  recipient?: string;
}

/** The {@link ClosingCorrection} of `billId`'s latest reopening; undefined when it filed none. */
export async function readClosingCorrection(
  tx: Transaction,
  billId: string,
): Promise<ClosingCorrection | undefined> {
  const reopening = await latestReopening(tx, billId);
  if (!reopening?.correctiveSaleId) return undefined;
  const { id } = (await readOrderInvoice(tx, billId))!;
  return {
    ...(await deliveryOfCorrection(tx, reopening)),
    fullInvoice: await correctionTargetNamesACustomer(tx, id),
    saleId: reopening.correctiveSaleId,
  };
}

/** {@link readClosingCorrection}'s, when it was only listed under Alerts. */
export async function readListedCorrection(
  tx: Transaction,
  billId: string,
): Promise<{ fullInvoice: boolean; saleId: string } | undefined> {
  const correction = await readClosingCorrection(tx, billId);
  if (correction?.way !== "listed") return undefined;
  return { fullInvoice: correction.fullInvoice, saleId: correction.saleId };
}

async function latestReopening(tx: Transaction, billId: string) {
  const [reopening] = await tx
    .select()
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, billId))
    .orderBy(desc(sql`${billReopenings}.rowid`))
    .limit(1);
  return reopening;
}

/** A settle close emails under its reopening's id. */
const deliveryOfCorrection = async (
  tx: Transaction,
  { id, correctiveSaleId }: typeof billReopenings.$inferSelect,
) => (correctiveSaleId === null ? undefined : firstDeliveryOf(tx, correctiveSaleId, id));

/** How `saleId` first went out, its own email or A4 page being the delivery under `ownKey`: a later
 * copy to another address is not read. */
async function firstDeliveryOf(
  tx: Transaction,
  saleId: string,
  ownKey: string,
): Promise<RefundReceipt | undefined> {
  const deliveries = await tx
    .select()
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));
  const own = deliveries.find(({ requestKey }) => requestKey === ownKey);
  if (own?.medium === "email") return { way: "emailed", recipient: own.recipient! };
  if (
    own?.failureCode === "printer_disabled" ||
    deliveries.some(({ requestKey }) => requestKey === `${UNDELIVERED_KEY}${saleId}`)
  )
    return { way: "listed" };
  const [printed] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(eq(printJobs.saleId, saleId))
    .limit(1);
  return printed && { way: "printed" };
}
