import "./errors.js";
import { and, eq, ne, not, sql } from "drizzle-orm";
import {
  billAdvances,
  billKeptTips,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  refunds,
  removedLine,
  tenders,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { signedInPerson } from "@waitron/identity";
import { AppError, stringToCents, saleId as brandSaleId } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import { correctionTargetFor, standsAtCents } from "./correction-target.js";

/** Refuses `sale.correction_reopen_invalid` { saleId, reopenedBillId, reason } unless the
 * correction credits the invoice whole (`not_whole`), `reopenedBillId` is an open bill whose
 * `reopened_from` bill's ticket has `saleId` as its correction target (`no_reopened_bill`), and
 * every line of that `reopened_from` bill has a line on `reopenedBillId` with the same name,
 * product, quantity and list price, the price before any comp or discount was written into it
 * (`dishes_missing`), except a line taken off that bill (`removedLine`), which charges nothing
 * and is copied with no list price; then refuses `session.not_open` unless
 * `sessionId` is open. Its person authorizes, with no permission. Only `openSplitBill`
 * (apps/server/src/split-after-print.ts) sets the link; nothing guards that. */
export async function authorizeReopenedCredit(
  tx: Transaction,
  /** `saleId` is already a correction target (`correctionTargetFor`). */
  args: { saleId: SaleId; reopenedBillId: string; sessionId: string; wholeInvoice: boolean },
): Promise<{ authorizedBy: string }> {
  const { saleId, reopenedBillId } = args;
  const refuse = (reason: "not_whole" | "no_reopened_bill" | "dishes_missing") =>
    new AppError("sale.correction_reopen_invalid", { saleId, reopenedBillId, reason });
  if (!args.wholeInvoice) throw refuse("not_whole");
  const [ticket] = await tx
    .select({ id: sales.id, billId: sales.workingOrderId })
    .from(workingOrders)
    .innerJoin(sales, eq(sales.workingOrderId, workingOrders.reopenedFrom))
    .where(and(eq(workingOrders.id, reopenedBillId), eq(workingOrders.status, "open")));
  if (ticket === undefined || (await correctionTargetFor(tx, brandSaleId(ticket.id))) !== saleId) {
    throw refuse("no_reopened_bill");
  }
  const copies = new Map<string, number>();
  for (const key of await dishKeys(tx, reopenedBillId)) copies.set(key, (copies.get(key) ?? 0) + 1);
  for (const key of await dishKeys(tx, ticket.billId!, true)) {
    const left = copies.get(key) ?? 0;
    if (left === 0) throw refuse("dishes_missing");
    copies.set(key, left - 1);
  }
  return { authorizedBy: await signedInPerson(tx, args.sessionId) };
}

async function dishKeys(
  tx: Transaction,
  billId: string,
  leaveOutRemoved = false,
): Promise<string[]> {
  const lines = await tx
    .select({
      name: workingOrderLines.name,
      productId: workingOrderLines.productId,
      quantity: workingOrderLines.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      listUnit: sql<number>`coalesce(${workingOrderLines.listUnitPriceGross}, ${workingOrderLines.unitPriceGross})`,
    })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        leaveOutRemoved ? not(removedLine(workingOrderLines.id)) : undefined,
      ),
    );
  return lines.map((line) =>
    JSON.stringify([line.name, line.productId, line.quantity, line.priceQuantity, line.listUnit]),
  );
}

/**
 * Authorizes filing the correction `advanceCorrectionId` of an advance on the approval of the
 * refunds that gave its money back, the last one's by row order; late completion needs no session.
 * The correction's own approver is not asked, but stands for a refund found at the card provider
 * (`payment_check`), which names nobody: who that approver is, is not checked. Refuses
 * `sale.correction_approval_invalid` { invoiceCorrectionId, reason } unless the correction exists
 * (`not_found`), is open (`not_open`), and (`no_advance_refund`) every refund of it that has not
 * failed is completed and of the advance's payment `billPaymentId`, and they add up, to the cent,
 * to −`total`, whatever the correction first asked for. A late card refund, or one found at the
 * card provider, counts only while it is confirmed, and a late one only while it matches the failed
 * refund it completes; with either, −`total` is at most what the receipt still holds, and the one
 * that opened the correction counts for that much when more than that arrived.
 * The caller must check the bill state and mark the correction filed in this transaction.
 */
export async function authorizeAdvanceRefund(
  tx: Transaction,
  {
    advanceCorrectionId: invoiceCorrectionId,
    billPaymentId,
  }: { advanceCorrectionId: string; billPaymentId: string },
  target: SaleId,
  total: string,
): Promise<{ authorizedBy: string }> {
  const [request] = await tx
    .select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.id, invoiceCorrectionId));
  if (request?.state !== "open")
    throw new AppError("sale.correction_approval_invalid", {
      invoiceCorrectionId,
      reason: request === undefined ? "not_found" : "not_open",
    });
  const standing = await tx
    .select({
      id: refunds.id,
      submissionId: refunds.submissionId,
      authorizedBy: sql<
        string | null
      >`iif(${refunds.source} = 'payment_check', ${request.authorizedBy}, ${refunds.authorizedBy})`,
      amount: refunds.appliedAmount,
      lateRefundOf: refunds.lateRefundOf,
      source: refunds.source,
      sale: refunds.saleId,
      method: refunds.method,
      providerStatus: refunds.providerStatus,
      ref: refunds.providerRefundRef,
      state: refunds.state,
      advanceId: billAdvances.advanceSaleId,
    })
    .from(invoiceCorrectionRefunds)
    .innerJoin(refunds, eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId))
    .leftJoin(tenders, eq(tenders.id, refunds.tenderId))
    .leftJoin(
      billAdvances,
      and(
        eq(billAdvances.advanceSaleId, tenders.saleId),
        eq(billAdvances.billPaymentId, billPaymentId),
      ),
    )
    .where(
      and(
        eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrectionId),
        ne(refunds.state, "failed"),
      ),
    )
    .orderBy(sql`${refunds}.rowid`);
  const kept = await tx
    .select({ authorizedBy: billKeptTips.keptBy, amount: billKeptTips.amount })
    .from(billKeptTips)
    .where(
      and(
        eq(billKeptTips.invoiceCorrectionId, invoiceCorrectionId),
        eq(billKeptTips.billPaymentId, billPaymentId),
      ),
    )
    .orderBy(sql`${billKeptTips}.rowid`);
  let back = [...standing, ...kept].reduce((sum, part) => sum + part.amount, 0);
  const arrived = standing.filter((r) => r.lateRefundOf || r.source === "payment_check");
  const holds = arrived.length > 0 ? await standsAtCents(tx, target) : Infinity;
  for (const late of arrived) {
    const original = late.lateRefundOf
      ? tx.select().from(refunds).where(eq(refunds.id, late.lateRefundOf)).get()
      : undefined;
    const opened = late.submissionId === request.submissionId;
    const asked = opened ? request.gross : late.amount;
    if (
      (late.lateRefundOf !== null &&
        (original?.appliedAmount !== late.amount ||
          original.authorizedBy !== late.authorizedBy ||
          standing.some(({ id }) => id === original.id))) ||
      late.method !== "card" ||
      late.providerStatus !== "completed" ||
      !(late.ref ?? original?.providerRefundRef) ||
      late.sale !== request.originalSaleId ||
      asked !== Math.min(late.amount, holds) ||
      (opened && request.authorizedBy !== late.authorizedBy)
    )
      throw new AppError("sale.correction_approval_invalid", {
        invoiceCorrectionId,
        reason: "no_advance_refund",
      });
    back -= late.amount - asked;
  }
  const last = kept.at(-1) ?? standing.at(-1);
  if (
    last === undefined ||
    back > holds ||
    request.authorizedBy === null ||
    last.authorizedBy === null ||
    standing.some(
      ({ state, advanceId }) => state !== "completed" || advanceId !== request.originalSaleId,
    ) ||
    back !== -stringToCents(total) ||
    (await correctionTargetFor(tx, brandSaleId(request.originalSaleId))) !== target
  )
    throw new AppError("sale.correction_approval_invalid", {
      invoiceCorrectionId,
      reason: "no_advance_refund",
    });
  return { authorizedBy: last.authorizedBy };
}
