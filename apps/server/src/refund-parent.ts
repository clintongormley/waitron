import { eq } from "drizzle-orm";
import { tenders, type Transaction } from "@waitron/db";

export type RefundParent =
  { kind: "payment" } | { kind: "tender"; saleId: string; tenderId: string };

/** What a refund of the bill payment `paymentId` names as its parent: the payment while no tender
 * names it, else the sale and tender its bill's settlement made of it (`refunds_parent_ck`). */
export async function refundParentOf(tx: Transaction, paymentId: string): Promise<RefundParent> {
  const [tender] = await tx
    .select({ saleId: tenders.saleId, tenderId: tenders.id })
    .from(tenders)
    .where(eq(tenders.billPaymentId, paymentId));
  return tender === undefined ? { kind: "payment" } : { kind: "tender", ...tender };
}
