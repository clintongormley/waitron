import "./errors.js";
import { and, eq, not, sql } from "drizzle-orm";
import {
  billAdvances,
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
import { correctionTargetFor } from "./correction-target.js";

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

// The caller must check the bill state and mark the request filed in this transaction.
// Late completion needs no session. The refund's authorizer stands for this amount alone.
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
  const [refund] = await tx
    .select({ authorizedBy: refunds.authorizedBy })
    .from(invoiceCorrectionRefunds)
    .innerJoin(refunds, eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId))
    .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
    .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, tenders.saleId))
    .where(
      and(
        eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrectionId),
        eq(billAdvances.billPaymentId, billPaymentId),
        eq(tenders.billPaymentId, billPaymentId),
        eq(tenders.saleId, request.originalSaleId),
        eq(refunds.state, "completed"),
        eq(refunds.appliedAmount, request.gross),
      ),
    );
  if (
    !refund ||
    -stringToCents(total) !== request.gross ||
    (await correctionTargetFor(tx, brandSaleId(request.originalSaleId))) !== target
  )
    throw new AppError("sale.correction_approval_invalid", {
      invoiceCorrectionId,
      reason: "no_advance_refund",
    });
  return refund;
}
