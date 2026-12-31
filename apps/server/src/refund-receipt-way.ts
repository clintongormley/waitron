import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import {
  correctionTargetNamesACustomer,
  firstOfRepeats,
  namesWaitingCustomer,
} from "@waitron/core";
import {
  billAdvances,
  billPayments,
  billReopenings,
  invoiceCorrections,
  invoiceDeliveries,
  printJobs,
  sales,
  type Transaction,
} from "@waitron/db";
import { isValidEmail, saleId as brandSaleId } from "@waitron/shared";
import type { BillPaymentMethod } from "./bill-payment-method.js";
import { correctionOfLeg } from "./tender-refund-reservation.js";
import { readCorrectionRow } from "./invoice-correction-legs.js";
import { correctiveRequestKey } from "./corrective-delivery.js";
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

export async function readRefundReceipt(
  tx: Transaction,
  billId: string,
  { id, completedAt }: { id: string; completedAt: string | null },
  method?: BillPaymentMethod,
): Promise<RefundReceipt | undefined> {
  if (completedAt === null) return undefined;
  if (method === "booking_advance") {
    const correction = await correctionOfLeg(tx, id);
    if (correction) {
      const { correctiveSaleId: saleId } = await readCorrectionRow(tx, correction);
      if (!saleId) return undefined;
      const sent = await firstDeliveryOf(tx, saleId, correctiveRequestKey(correction), true);
      return sent?.way === "listed" ? { ...sent, saleId } : undefined;
    }
  }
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

/** The document a reopened bill closed with ({@link closingDocument}, or
 * {@link paymentCorrectionAtClose}), whether it is a full invoice or corrects one, and how it went
 * out, as {@link firstDeliveryOf} reads it: no `way` when no delivery of it is found. */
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
  return reopening && closingCorrectionOf(tx, reopening);
}

/** The document a screen opens for `billId`, whose own newest one is `newest`: that one if the bill's
 * own was corrected, not only repeated, since the last close that filed something; else the newest
 * for the invoice that the document {@link readClosingCorrection} named for that close belongs to. */
export async function documentToOpen(
  tx: Transaction,
  billId: string,
  newest: string,
): Promise<string> {
  const closed = await tx
    .select()
    .from(billReopenings)
    .where(and(eq(billReopenings.workingOrderId, billId), isNotNull(billReopenings.closedAt)))
    .orderBy(desc(sql`${billReopenings}.rowid`));
  for (const reopening of closed) {
    const own = await closingDocument(tx, reopening);
    if (
      own !== undefined &&
      own !== newest &&
      own !== (await firstOfRepeats(tx, brandSaleId(newest))).id
    )
      return newest;
    const named = await closingCorrectionOf(tx, reopening);
    if (!named) continue;
    const [sale] = await tx
      .select({ corrects: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, named.saleId));
    const invoice = brandSaleId(sale!.corrects ?? named.saleId);
    return (await newestDocumentsOf(tx, [invoice])).get(invoice)!.newest;
  }
  return newest;
}

async function closingCorrectionOf(
  tx: Transaction,
  reopening: typeof billReopenings.$inferSelect,
): Promise<ClosingCorrection | undefined> {
  const saleId = await closingDocument(tx, reopening);
  if (!saleId) return (await paymentCorrectionAtClose(tx, reopening))?.paper;
  const { id } = (await readOrderInvoice(tx, reopening.workingOrderId))!;
  const waited = await namesWaitingCustomer(tx, reopening.reopenedVersionId, saleId);
  const emailed = reopening.closedHow === "emailed";
  const [filed] = await tx
    .select({
      corrects: sql`coalesce(${sales.correctsSaleId}, ${sales.creditsSaleId})`,
      standsAt: sql<number>`coalesce(${sales.restatedTotal}, ${sales.total})`,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  const sent = await firstDeliveryOf(tx, saleId, reopening.id, waited, emailed);
  if (filed!.standsAt === 0) {
    const payment = await paymentCorrectionAtClose(tx, reopening);
    // The bill's own document went the way staff pressed, or the way the box could send it instead.
    if (payment && (wentAlike(payment.paper, sent) || (await failedBeside(tx, payment, sent))))
      return payment.paper;
  }
  return {
    ...sent,
    fullInvoice: await correctionTargetNamesACustomer(tx, id),
    ...(filed!.corrects === null && { files: "new" as const }),
    saleId,
  };
}

/** Whether two documents went the same way, to the same address when emailed. */
const wentAlike = (a: Pick<ClosingCorrection, "way" | "recipient">, b: RefundReceipt | undefined) =>
  a.way === b?.way &&
  (b?.way !== "emailed" || a.recipient!.toLowerCase() === b.recipient.toLowerCase());

/** Whether `paper`'s own delivery failed, whatever became of it since, while the bill's own document,
 * sent as `other`, went: to the same address for a failed email, printed for any other. */
async function failedBeside(
  tx: Transaction,
  { paper, ownKey }: { paper: ClosingCorrection; ownKey: string },
  other: RefundReceipt | undefined,
): Promise<boolean> {
  const [own] = await tx
    .select({ medium: invoiceDeliveries.medium, recipient: invoiceDeliveries.recipient })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, paper.saleId),
        inArray(invoiceDeliveries.requestKey, [ownKey, `${UNDELIVERED_KEY}${paper.saleId}`]),
        eq(invoiceDeliveries.status, "failed"),
      ),
    );
  if (!own) return false;
  if (own.medium !== "email") return other?.way === "printed";
  return other?.way === "emailed" && own.recipient!.toLowerCase() === other.recipient.toLowerCase();
}

/** The largest correction of a payment's own receipt that closing `reopening` filed, and the key of
 * its own delivery. */
async function paymentCorrectionAtClose(
  tx: Transaction,
  { workingOrderId, closedAt }: typeof billReopenings.$inferSelect,
): Promise<{ paper: ClosingCorrection; ownKey: string } | undefined> {
  if (closedAt === null) return undefined;
  const [filed] = await tx
    .select({ id: invoiceCorrections.id, saleId: sales.id, taxId: sales.counterpartyTaxId })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(
      invoiceCorrections,
      eq(invoiceCorrections.originalSaleId, billAdvances.advanceSaleId),
    )
    .innerJoin(sales, eq(sales.id, invoiceCorrections.correctiveSaleId))
    .where(
      and(
        eq(billPayments.workingOrderId, workingOrderId),
        eq(invoiceCorrections.endedAt, closedAt),
      ),
    )
    .orderBy(sales.total, sales.issuedAt, sales.invoiceNumber)
    .limit(1);
  if (!filed) return undefined;
  const ownKey = correctiveRequestKey(filed.id);
  const paper = {
    ...(await firstDeliveryOf(tx, filed.saleId, ownKey, true)),
    fullInvoice: filed.taxId !== null,
    saleId: filed.saleId,
  };
  return { paper, ownKey };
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
 * address is not read. `waited`, for a waiting customer's document or a payment's corrected receipt,
 * and `emailed`, for a close by Email, read in place of a failed one the original that was sent, else
 * the newest, and answer it as listed when that failed too. `emailed`, whose delivery may be under
 * the till's own key, takes the first original when none is under `ownKey`. */
async function firstDeliveryOf(
  tx: Transaction,
  saleId: string,
  ownKey: string,
  waited = false,
  emailed = false,
): Promise<RefundReceipt | undefined> {
  const deliveries = await tx
    .select()
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId))
    .orderBy(desc(invoiceDeliveries.generation));
  let own =
    deliveries.find(({ requestKey }) => requestKey === ownKey) ??
    (emailed ? deliveries.filter((d) => d.designation === "original").at(-1) : undefined);
  if ((waited || emailed) && own?.status === "failed") {
    const originals = deliveries.filter((d) => d.designation === "original");
    own = originals.find((d) => d.status === "sent") ?? originals[0] ?? own;
  }
  const listed =
    waited || emailed ? own?.status === "failed" : own?.failureCode === "printer_disabled";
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
