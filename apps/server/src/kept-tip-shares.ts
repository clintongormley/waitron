import { eq, inArray } from "drizzle-orm";
import { billKeptTips, billPayments, persons, type Transaction } from "@waitron/db";
import { refundsOfPayments, type PaymentRefund } from "./closed-bill-money.js";

export async function billStaffNames(tx: Transaction, people: string[]) {
  if (!people.length) return new Map<string, string>();
  return new Map(
    (
      await tx
        .select({ id: persons.id, name: persons.displayName })
        .from(persons)
        .where(inArray(persons.id, [...new Set(people)]))
    ).map((p) => [p.id, p.name]),
  );
}

export async function readKeeps(tx: Transaction, billIds: string[] | string) {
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
    .where(
      typeof billIds === "string"
        ? eq(billPayments.id, billIds)
        : inArray(billPayments.workingOrderId, billIds),
    );
  return shares;
}

export async function keptTipShares(tx: Transaction, billIds: string[] | string) {
  const shares = await readKeeps(tx, billIds);
  const refunds = await refundsOfPayments(tx, [...new Set(shares.map((s) => s.paymentId))]);
  const blocked = new Set(refunds.filter((r) => r.emergencySource).map((r) => r.paymentId));
  const result = shares.map((share) => ({
    ...share,
    blocked: blocked.has(share.paymentId),
    remaining: share.amount,
    pending: 0,
    reversals: [] as { refund: PaymentRefund; amount: number }[],
  }));
  // Refunds belong to the payment. Keep the individual entries for display.
  for (const refund of refunds) {
    if (refund.state === "failed") continue;
    let left = refund.keptTipAmount;
    for (const share of result) {
      if (!left) break;
      if (share.paymentId !== refund.paymentId) continue;
      const amount = Math.min(left, share.remaining);
      if (!amount) continue;
      left -= amount;
      share.remaining -= amount;
      if (refund.state === "pending") share.pending += amount;
      else share.reversals.push({ refund, amount });
    }
  }
  return result;
}

export async function remainingKeptTip(tx: Transaction, paymentId: string) {
  return (await keptTipShares(tx, paymentId)).reduce((sum, share) => sum + share.remaining, 0);
}
