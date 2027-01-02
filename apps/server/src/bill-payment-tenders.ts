import { eq, inArray } from "drizzle-orm";
import { billPayments, tenders, type Transaction } from "@waitron/db";

/** The stored tender of each of these bill payments that has one. */
export async function tendersOfPayments(
  tx: Transaction,
  paymentIds: readonly string[],
): Promise<{ paymentId: string; saleId: string; tenderId: string }[]> {
  if (paymentIds.length === 0) return [];
  return tx
    .select({ paymentId: billPayments.id, saleId: tenders.saleId, tenderId: tenders.id })
    .from(billPayments)
    .innerJoin(tenders, eq(tenders.billPaymentId, billPayments.id))
    .where(inArray(billPayments.id, [...paymentIds]));
}
