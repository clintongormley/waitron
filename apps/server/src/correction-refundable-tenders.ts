import type { Transaction } from "@waitron/db";
import { readCorrectionPayments } from "./correction-payments.js";
import { heldAdvanceSales, type WaitReason } from "./give-back-read.js";
import { openCorrectionOf } from "./invoice-correction-legs.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import type { RefundableTender } from "./tender-refund-types.js";

/** A payment of an advance the sale took off, listed with the sale's own for its open correction:
 * the advance's sale, whose refund address a refund on it is sent to, and why such a refund waits
 * ({@link heldAdvanceSales}). */
export type AdvanceRefundableTender = RefundableTender & {
  saleId: string;
  waiting: WaitReason | null;
};

/**
 * The payments `saleId`'s refunds may be made on: its own; then, when `correctionId` names its
 * open correction, the payments of each advance that correction pays from
 * (`correctionPaymentSales`), in that order.
 */
export async function readSaleRefundableTenders(
  tx: Transaction,
  saleId: string,
  correctionId: string | undefined,
): Promise<(RefundableTender | AdvanceRefundableTender)[]> {
  if (
    correctionId === undefined ||
    (await openCorrectionOf(tx, saleId)) !== correctionId.toLowerCase()
  )
    return readRefundableTenders(tx, saleId, { closedBooking: false });
  const { sales: paying, tenders } = await readCorrectionPayments(tx, saleId);
  const held = await heldAdvanceSales(tx, paying, tenders);
  return tenders.map(({ saleId: paidOn, ...tender }) =>
    paidOn === saleId ? tender : { ...tender, saleId: paidOn, waiting: held.get(paidOn) ?? null },
  );
}
