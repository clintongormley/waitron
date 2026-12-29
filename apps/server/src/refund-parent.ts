import { eq, sql } from "drizzle-orm";
import {
  billPayments,
  billAdvances,
  receivedBeforeTip,
  tenders,
  type Transaction,
} from "@waitron/db";
import { tenderOfPayment, tendersOfPayments } from "./bill-payment-tenders.js";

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
        .from(billPayments)
        .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
        .innerJoin(tenders, tenderOfPayment)
        .where(
          sql`${billPayments.id} = ${paymentId} and ${tenders.amount} >= (
      ${receivedBeforeTip(sql`bill_payments`)} + ${billPayments.tip} - coalesce((
        select sum(r.applied_amount + r.tip_amount) from refunds r
        where r.bill_payment_id = ${billPayments.id} and r.state = 'completed'), 0))`,
        )
    : await tendersOfPayments(tx, [paymentId]);
  return tender === undefined
    ? { kind: "payment" }
    : { kind: "tender", saleId: tender.saleId, tenderId: tender.tenderId };
}
