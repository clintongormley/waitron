import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { billAdvances, billPayments, tenders, type Transaction } from "@waitron/db";

/** Joins `billPayments`, left-joined to its `billAdvances`, to its stored tender. A booking's
 * payment is settled before any bill exists, so its tender names no bill payment: only
 * `bill_advances` joins the two. */
export const tenderOfPayment = or(
  eq(tenders.billPaymentId, billPayments.id),
  and(isNull(tenders.billPaymentId), eq(tenders.saleId, billAdvances.advanceSaleId)),
);

/** The stored tender of each of these bill payments that has one. */
export async function tendersOfPayments(
  tx: Transaction,
  paymentIds: readonly string[],
): Promise<{ paymentId: string; saleId: string; tenderId: string }[]> {
  if (paymentIds.length === 0) return [];
  return tx
    .select({ paymentId: billPayments.id, saleId: tenders.saleId, tenderId: tenders.id })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(tenders, tenderOfPayment)
    .where(inArray(billPayments.id, [...paymentIds]));
}
