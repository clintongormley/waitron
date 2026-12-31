import { arrivedLate, countedOpen, week } from "./counted-refunds.js";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  billAdvances,
  billPayments,
  receivedBeforeTip,
  refunds,
  tenders,
  type Transaction,
} from "@waitron/db";
import { payments, recordedRefundRefs, recordRefund } from "@waitron/payments";
import { AppError, decimalToCents, jobOrigin, type Decimal } from "@waitron/shared";
import { raiseRefundFound } from "./bill-refund-alerts.js";
import { refundsOfPayments } from "./closed-bill-money.js";
import { remainingKeptTip } from "./kept-tip-shares.js";
import { refundParentOf } from "./refund-parent.js";
import "./errors.js";

/** A completed refund as the payment's provider lists it, with the provider's own id and time. */
export interface ListedRefund {
  providerRefundRef: string;
  amount: Decimal;
  at: Date;
}

/** A provider's list of one payment's refunds by their ids; refused when it cannot be right. */
export function listedRefundsById<T extends Pick<ListedRefund, "providerRefundRef" | "amount">>(
  paymentId: string,
  listed: readonly T[],
): Map<string, T> {
  const byRef = new Map(listed.map((refund) => [refund.providerRefundRef, refund]));
  if (
    byRef.size !== listed.length ||
    listed.some((refund) => !refund.providerRefundRef || decimalToCents(refund.amount) <= 0)
  )
    throw new AppError("payment.outcome_unknown", { paymentId, reason: "ambiguous" });
  return byRef;
}

/** Those of `listed` this box did not send and has not recorded; none while a card refund of its
 * own waits for its answer, except the attempt we know has not been sent. A refund confirmed by hand
 * has no provider id, so ours is told from an equal one by when it was sent. So is one staff made in
 * the provider's app and recorded as Outside Waitron. */
export async function newProviderRefunds(
  tx: Transaction,
  payment: Pick<typeof payments.$inferSelect, "id" | "provider" | "paymentRef" | "billPaymentId">,
  listed: readonly ListedRefund[],
  now: Date,
  unsentId?: string,
): Promise<ListedRefund[]> {
  const fresh = listedRefundsById(payment.id, listed);
  const ours = await tx
    .select()
    .from(refunds)
    .where(
      and(
        eq(refunds.provider, payment.provider),
        eq(refunds.providerPaymentRef, payment.paymentRef),
      ),
    )
    .orderBy(refunds.sentAt);
  if (ours.some((refund) => refund.state === "pending" && refund.id !== unsentId)) return [];
  // Leave late matches to recovery, but let them stop a new send.
  for (const row of unsentId === undefined ? ours : []) {
    if (!countedOpen(row) || now.getTime() - Date.parse(row.sentAt!) >= week) continue;
    if (arrivedLate(ours, row)) continue;
    for (const [id, event] of fresh)
      if (
        decimalToCents(event.amount) === row.appliedAmount + row.tipAmount &&
        !row.refsBeforeSend?.includes(id)
      )
        fresh.delete(id);
  }
  const unlisted = ours.filter((refund) => {
    if (refund.state !== "completed") return false;
    const ref =
      refund.providerRefundRef ?? ours.find((r) => r.id === refund.lateRefundOf)?.providerRefundRef;
    return !ref || !fresh.has(ref);
  });
  for (const refund of ours) fresh.delete(refund.providerRefundRef ?? "");
  if (payment.billPaymentId === null) return [...fresh.values()];
  for (const ref of await recordedRefundRefs(tx, payment.billPaymentId)) fresh.delete(ref);
  const outside = (await refundsOfPayments(tx, [payment.billPaymentId])).filter(
    (refund) => refund.method === "outside_waitron" && refund.state === "completed",
  );
  for (const own of [...unlisted, ...outside]) {
    const equal = [...fresh.values()]
      .filter(
        (refund) =>
          decimalToCents(refund.amount) === own.appliedAmount + own.tipAmount &&
          !own.refsBeforeSend?.includes(refund.providerRefundRef),
      )
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    // The provider's clock can run behind the box's, so one just before the send can be ours.
    const mine =
      equal.find((refund) => refund.at.toISOString() >= (own.sentAt ?? own.createdAt)) ??
      equal.at(-1);
    if (mine) fresh.delete(mine.providerRefundRef);
  }
  return [...fresh.values()];
}

/** Stores each new refund the provider lists for a payment a bill received, as an ordinary completed
 * card refund with no person, and raises its alert; the ids stored. It files and issues nothing.
 * The caller has checked that this box may record money now. */
export async function storeFoundRefunds(
  tx: Transaction,
  box: { nodeId: string; now: Date },
  paymentId: string,
  listed: readonly ListedRefund[],
): Promise<string[]> {
  const [found] = await tx
    .select({ payment: payments, bill: billPayments })
    .from(payments)
    .innerJoin(billPayments, eq(billPayments.id, payments.billPaymentId))
    .where(and(eq(payments.id, paymentId), eq(billPayments.state, "received")));
  if (found === undefined) return [];
  const { payment } = found;
  const bill = await paymentOnMeal(tx, found.bill);
  const stored: string[] = [];
  for (const refund of await newProviderRefunds(tx, payment, listed, box.now)) {
    // Reports count it when it entered Waitron, so a day already over never changes. When the
    // money went back is kept beside it in `payment_refunds`, which refuses a later correction.
    const reportedAt = box.now.toISOString();
    const operationAt = refund.at > box.now ? box.now : refund.at;
    const parent = await refundParentOf(tx, bill.id);
    const [row] = await tx
      .insert(refunds)
      .values({
        ...(parent.kind === "tender"
          ? { saleId: parent.saleId, tenderId: parent.tenderId }
          : { billPaymentId: bill.id }),
        ...(await receiptThenTip(tx, bill, decimalToCents(refund.amount))),
        ...jobOrigin("payment_check"),
        submissionId: randomUUID(),
        fingerprint: `found:${refund.providerRefundRef}`,
        reason: "Refund made at the card provider",
        nodeId: box.nodeId,
        method: "card",
        provider: payment.provider,
        providerPaymentRef: payment.paymentRef,
        providerRefundRef: refund.providerRefundRef,
        providerStatus: "completed",
        state: "completed",
        createdAt: reportedAt,
        completedAt: reportedAt,
      })
      .returning();
    await recordRefund(tx, {
      provider: payment.provider,
      paymentRef: payment.paymentRef,
      amount: refund.amount,
      providerRefundRef: refund.providerRefundRef,
      at: operationAt,
    });
    await raiseRefundFound(tx, row!, bill.workingOrderId, box.now);
    stored.push(row!.id);
  }
  return stored;
}

/** `charge`, or the payment on the meal's bill where it took a booking. What went back before the
 * booking came to that bill is off the amount there, so its amounts are the whole charge's. */
async function paymentOnMeal(tx: Transaction, charge: typeof billPayments.$inferSelect) {
  const [booked] = await tx
    .select({ meal: billPayments, tender: tenders })
    .from(tenders)
    .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, tenders.saleId))
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .where(and(eq(tenders.billPaymentId, charge.id), eq(billPayments.method, "booking_advance")));
  if (booked === undefined) return charge;
  const { meal, tender } = booked;
  const tip = meal.tip + tender.tipAmount;
  return { ...meal, applied: tender.amount - tip, held: 0, tip };
}

export async function receiptThenTip(
  tx: Transaction,
  bill: typeof billPayments.$inferSelect,
  cents: number,
  requestedTip = 0,
) {
  const earlier = (await refundsOfPayments(tx, [bill.id])).filter((row) => row.state !== "failed");
  const left = (paid: number, pick: (row: (typeof earlier)[number]) => number) =>
    Math.max(
      0,
      earlier.reduce((sum, row) => sum - pick(row), paid),
    );
  const receipt = left(receivedBeforeTip(bill), (row) => row.appliedAmount);
  const tipAmount = Math.min(
    Math.max(requestedTip, cents - receipt),
    cents,
    left(bill.tip, (row) => row.tipAmount),
  );
  return {
    appliedAmount: cents - tipAmount,
    tipAmount,
    keptTipAmount: Math.min(tipAmount, await remainingKeptTip(tx, bill.id)),
  };
}
