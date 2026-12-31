import { and, eq, inArray, or, sql } from "drizzle-orm";
import { AppError, centsToDecimal, decimalToCents, payoutParts } from "@waitron/shared";
import { billAdvances, billPayments, refunds, type Transaction } from "@waitron/db";
import { money } from "./bill-allocation.js";
import { readBillBalance, refundableOverpaid } from "./bill-balance.js";
import type { BillRefundRequest } from "./bill-refunds.js";
import { partSubmissionId } from "./give-back-press.js";
import { readRefundReceipt } from "./refund-receipt-way.js";

/** The payments one request gives `total` cents back from, the first repaid first. */
export async function refundSplitShares(
  tx: Transaction,
  workingOrderId: string,
  paymentId: string,
  req: BillRefundRequest,
  total: number,
  now: Date,
) {
  const balance = await readBillBalance(tx, workingOrderId, { now });
  const offer = balance.refundDestinations?.[req.keptTip ? "keptTip" : "overpaid"].find(
    (choice) => choice.method === (req.outside ? "outside_waitron" : "cash") && choice.available,
  );
  // A till that names no drawer shows its staff cash first; a named drawer keeps the offer's order.
  const order = req.drawer === undefined && !req.outside ? "cash-first" : "as-offered";
  const parts = offer?.shares
    ? payoutParts(balance.payments, offer, centsToDecimal(total), order)
    : [];
  if (parts[0]?.payment.id !== paymentId || total > decimalToCents(offer!.maximum))
    throw new AppError("bill.overpaid_changed", {
      workingOrderId,
      overpaid: money(refundableOverpaid(balance)),
    });
  return parts;
}

/** The first undelivered document among those the split request `submissionId` filed after its
 * first payment. */
export async function laterListedReceipt(
  tx: Transaction,
  workingOrderId: string,
  submissionId: string,
) {
  const onBill = eq(billPayments.workingOrderId, workingOrderId);
  const payments = await tx.$count(billPayments, onBill);
  const ids = Array.from({ length: Math.max(payments - 1, 0) }, (_, i) =>
    partSubmissionId(submissionId, i + 1),
  );
  const rows = await tx
    .select({ refund: refunds, method: billPayments.method })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(
      refunds,
      or(
        eq(refunds.billPaymentId, billPayments.id),
        eq(refunds.saleId, billAdvances.advanceSaleId),
      ),
    )
    .where(and(onBill, inArray(refunds.submissionId, ids)))
    .orderBy(sql`${refunds}.rowid`);
  for (const { refund, method } of rows) {
    const receipt = await readRefundReceipt(tx, workingOrderId, refund, method);
    if (receipt?.way === "listed") return receipt;
  }
  return undefined;
}
