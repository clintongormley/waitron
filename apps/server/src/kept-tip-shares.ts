import { desc, eq, inArray, sql } from "drizzle-orm";
import { billKeptTips, billPayments, type Transaction } from "@waitron/db";
import { refundsOfPayments, type PaymentRefund } from "./closed-bill-money.js";

export async function keptTipShares(tx: Transaction, billIds: string[]) {
  if (!billIds.length) return [];
  const shares = await tx
    .select({
      id: billPayments.workingOrderId,
      paymentId: billPayments.id,
      amount: billKeptTips.amount,
      keptAt: billKeptTips.keptAt,
      keptBy: billKeptTips.keptBy,
    })
    .from(billPayments)
    .innerJoin(billKeptTips, eq(billPayments.id, billKeptTips.billPaymentId))
    .where(inArray(billPayments.workingOrderId, billIds))
    .orderBy(desc(billKeptTips.keptAt), desc(sql`${billKeptTips}.rowid`));
  const refunds = await refundsOfPayments(tx, [...new Set(shares.map((s) => s.paymentId))]);
  const result = shares.map((share) => ({
    ...share,
    remaining: share.amount,
    pending: 0,
    reversals: [] as { refund: PaymentRefund; amount: number }[],
  }));
  // Use the newest eligible Keep first. An ordinary tip refunded before a
  // later Keep cannot reduce it. Finish still counts money awaiting payout.
  for (const refund of refunds) {
    if (refund.state === "failed") continue;
    let left = refund.tipAmount;
    for (const share of result) {
      if (!left) break;
      if (
        share.paymentId !== refund.paymentId ||
        share.keptAt > (refund.completedAt ?? refund.createdAt)
      )
        continue;
      const amount = Math.min(left, share.remaining - share.pending);
      if (!amount) continue;
      left -= amount;
      if (refund.state === "pending") share.pending += amount;
      else {
        share.remaining -= amount;
        share.reversals.push({ refund, amount });
      }
    }
  }
  return result;
}
