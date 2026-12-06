import { eq } from "drizzle-orm";
import { invoiceCorrections, tenders, type Transaction } from "@waitron/db";
import { correctionPaymentSales } from "./correction-payments.js";
import { heldAdvanceSales, type WaitReason } from "./give-back-read.js";
import { openCorrectionOf } from "./invoice-correction-legs.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { canonicaliseUuid } from "./till-session.js";
import type { RefundableTender, TenderRefundRequest } from "./tender-refund-types.js";

/** A payment of an advance the sale took off, listed with the sale's own while its correction is
 * open: the advance's sale, and why a refund on it waits ({@link heldAdvanceSales}). */
export type AdvanceRefundableTender = RefundableTender & {
  saleId: string;
  waiting: WaitReason | null;
};

/**
 * The payments `saleId`'s refunds may be made on: its own; then, while it has an open
 * correction, the payments of each advance that correction pays from
 * ({@link correctionPaymentSales}), in that order.
 */
export async function readSaleRefundableTenders(
  tx: Transaction,
  saleId: string,
): Promise<(RefundableTender | AdvanceRefundableTender)[]> {
  const own: (RefundableTender | AdvanceRefundableTender)[] = await readRefundableTenders(
    tx,
    saleId,
  );
  if ((await openCorrectionOf(tx, saleId)) === undefined) return own;
  const paying = await correctionPaymentSales(tx, saleId);
  if (paying.every((sale) => sale.advance === undefined)) return own;
  const held = await heldAdvanceSales(tx, paying);
  for (const sale of paying) {
    if (sale.advance === undefined) continue;
    for (const tender of await readRefundableTenders(tx, sale.saleId))
      own.push({ ...tender, saleId: sale.saleId, waiting: held.get(sale.saleId) ?? null });
  }
  return own;
}

/**
 * The sale a refund sent to `saleId` is made on: the advance whose payment `request.tenderId` is,
 * when the refund names a correction opened on `saleId` that pays from that advance
 * ({@link correctionPaymentSales}); otherwise `saleId`. The correction need not still be open, so
 * a request sent again after it closed finds its refund; whether a new refund may be made is
 * checked where it is reserved.
 */
export async function refundSaleOf(
  tx: Transaction,
  saleId: string,
  request: Pick<TenderRefundRequest, "tenderId" | "invoiceCorrection">,
): Promise<string> {
  const tenderId = canonicaliseUuid(request.tenderId);
  if (request.invoiceCorrection === undefined || tenderId === null) return saleId;
  const [tender] = await tx
    .select({ saleId: tenders.saleId })
    .from(tenders)
    .where(eq(tenders.id, tenderId));
  if (tender === undefined || tender.saleId === saleId) return saleId;
  const [correction] = await tx
    .select({ originalSaleId: invoiceCorrections.originalSaleId })
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.id, request.invoiceCorrection.id.toLowerCase()));
  if (correction?.originalSaleId !== saleId) return saleId;
  const paying = await correctionPaymentSales(tx, saleId);
  return paying.some((sale) => sale.advance !== undefined && sale.saleId === tender.saleId)
    ? tender.saleId
    : saleId;
}
