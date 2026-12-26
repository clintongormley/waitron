import { sql } from "drizzle-orm";
import { receivedBeforeTip, tenders, type Transaction } from "@waitron/db";
import { tendersOfPayments } from "./bill-payment-tenders.js";

export type RefundParent =
  { kind: "payment" } | { kind: "tender"; saleId: string; tenderId: string };

// A Keep after day close belongs to the payment if the money left
// after direct refunds exceeds what went into the sale.
export async function refundParentOf(
  tx: Transaction,
  paymentId: string,
  keptTip = false,
): Promise<RefundParent> {
  const [tender] = keptTip
    ? await tx
        .select({ saleId: tenders.saleId, tenderId: tenders.id })
        .from(tenders)
        .where(
          sql`${tenders.billPaymentId} = ${paymentId} and ${tenders.amount} >= (
      select ${receivedBeforeTip(sql`bp`)} + bp.tip - coalesce((
        select sum(r.applied_amount + r.tip_amount) from refunds r
        where r.bill_payment_id = bp.id and r.state = 'completed'), 0)
      from bill_payments bp where bp.id = ${paymentId})`,
        )
    : await tendersOfPayments(tx, [paymentId]);
  return tender === undefined
    ? { kind: "payment" }
    : { kind: "tender", saleId: tender.saleId, tenderId: tender.tenderId };
}
