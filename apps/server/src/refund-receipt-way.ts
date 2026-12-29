import { and, desc, eq, gte, sql } from "drizzle-orm";
import { correctionTargetNamesACustomer, namesWaitingCustomer } from "@waitron/core";
import { billReopenings, invoiceDeliveries, printJobs, sales, type Transaction } from "@waitron/db";
import { isValidEmail } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { UNDELIVERED_KEY } from "./owed-receipts.js";
import { firstDeliveredUnder, newestDocumentsOf } from "./receipt-version.js";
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
 * the document closing the bill's latest reopening left the guest with ({@link closingDocument}),
 * when that was open at `completedAt`; else the bill's first receipt, when issued since. Undefined
 * when there is none, or no delivery of it is found, as while the till is still to ask for a first
 * receipt's print.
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
    const saleId = await closingDocument(tx, reopening);
    if (saleId === undefined) return undefined;
    const waited = await namesWaitingCustomer(tx, reopening.reopenedVersionId, saleId);
    const sent = await firstDeliveryOf(tx, saleId, reopening.id, waited);
    return sent?.way === "listed" ? { ...sent, saleId } : sent;
  }
  const [first] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.workingOrderId, billId), gte(sales.issuedAt, completedAt)));
  return first && firstDeliveryOf(tx, first.id, `issuance:${first.id}`);
}

/** The document a reopened bill closed with ({@link closingDocument}), whether the bill's invoice is
 * now a full one, and how it first went out: no `way` when no delivery of it is found. */
export interface ClosingCorrection {
  saleId: string;
  fullInvoice: boolean;
  /** Issued to a customer who waited, correcting no other document. */
  files?: "new";
  way?: RefundReceipt["way"];
  recipient?: string;
}

/** The {@link ClosingCorrection} of `billId`'s latest reopening; undefined when it filed none. */
export async function readClosingCorrection(
  tx: Transaction,
  billId: string,
): Promise<ClosingCorrection | undefined> {
  const reopening = await latestReopening(tx, billId);
  const saleId = reopening && (await closingDocument(tx, reopening));
  if (!saleId) return undefined;
  const { id } = (await readOrderInvoice(tx, billId))!;
  const waited = await namesWaitingCustomer(tx, reopening.reopenedVersionId, saleId);
  const [filed] = await tx
    .select({ corrects: sql`coalesce(${sales.correctsSaleId}, ${sales.creditsSaleId})` })
    .from(sales)
    .where(eq(sales.id, saleId));
  return {
    ...(await firstDeliveryOf(tx, saleId, reopening.id, waited)),
    fullInvoice: await correctionTargetNamesACustomer(tx, id),
    ...(filed!.corrects === null && { files: "new" as const }),
    saleId,
  };
}

/** {@link readClosingCorrection}'s, when it was only listed under Alerts. */
export async function readListedCorrection(tx: Transaction, billId: string) {
  const correction = await readClosingCorrection(tx, billId);
  if (correction === undefined) return undefined;
  const { way, ...listed } = correction;
  return way === "listed" ? listed : undefined;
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

/** The document closing `reopening` left the guest with: the new or corrected invoice of a customer
 * who waited, which `fileWaitingCustomer` sends under the reopening's id unless it prints on the
 * department's receipt printer; else its correction, which a settle close emails under the same id. */
async function closingDocument(
  tx: Transaction,
  { id, workingOrderId, correctiveSaleId }: typeof billReopenings.$inferSelect,
): Promise<string | undefined> {
  const { id: own } = (await readOrderInvoice(tx, workingOrderId))!;
  const { newest } = (await newestDocumentsOf(tx, [own])).get(own)!;
  return (await firstDeliveredUnder(tx, [newest], id)) ?? correctiveSaleId ?? undefined;
}

/** How `saleId` first went out, its own delivery being the one under `ownKey`: a later copy to another
 * address is not read. `waited`, for a waiting customer's document, answers any failed one as listed. */
async function firstDeliveryOf(
  tx: Transaction,
  saleId: string,
  ownKey: string,
  waited = false,
): Promise<RefundReceipt | undefined> {
  const deliveries = await tx
    .select()
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));
  const own = deliveries.find(({ requestKey }) => requestKey === ownKey);
  const listed = waited ? own?.status === "failed" : own?.failureCode === "printer_disabled";
  if (own?.medium === "email" && !listed) return { way: "emailed", recipient: own.recipient! };
  if (listed || deliveries.some(({ requestKey }) => requestKey === `${UNDELIVERED_KEY}${saleId}`))
    return { way: "listed" };
  const [printed] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(eq(printJobs.saleId, saleId))
    .limit(1);
  return printed && { way: "printed" };
}
