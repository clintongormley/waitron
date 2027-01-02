import {
  canRetryCollection,
  emergencyRefundTenders,
  returnedElsewhere,
  usedByPayment,
} from "./closed-bill-money.js";
import { advanceExcessesOnce } from "./closed-money-counted-once.js";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  billAdvances,
  receivedBeforeTip,
  isTipUsed,
  refunds,
  billPayments,
  saleSettlements,
  saleVoids,
  tenders,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { MANUAL_PROVIDER, payments, type PaymentRow } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import type { RefundableTender } from "./tender-refund-types.js";
import { keptOfPaymentSql } from "./bill-advances.js";
import { matchTenderRefundCapture } from "./tender-refund-capture.js";
import "./errors.js";

const ZERO = decimal("0.00");
const maximum = (left: Decimal, right: Decimal) =>
  compareDecimal(left, right) >= 0 ? left : right;
const minimum = (left: Decimal, right: Decimal) =>
  compareDecimal(left, right) <= 0 ? left : right;

type BillAmount = Pick<typeof billPayments.$inferSelect, "applied" | "tip" | "held">;

function providerReturnsAlreadyRetained(captured: Decimal, original?: BillAmount): Decimal {
  if (original === undefined) return ZERO;
  // Retention records the amount left after provider refunds.
  return maximum(
    ZERO,
    subtractDecimal(captured, centsToDecimal(receivedBeforeTip(original) + original.tip)),
  );
}

function subtractUnmatchedProviderReturns(
  applied: Decimal,
  tip: Decimal,
  provided: Decimal,
  accounted: Decimal,
): [applied: Decimal, tip: Decimal] {
  const extra = maximum(ZERO, subtractDecimal(provided, accounted));
  const appliedExtra = minimum(applied, extra);
  return [
    subtractDecimal(applied, appliedExtra),
    maximum(ZERO, subtractDecimal(tip, subtractDecimal(extra, appliedExtra))),
  ];
}

export async function billCardRefundRemaining(
  tx: Transaction,
  original: BillAmount & { id: string },
  capture: Pick<PaymentRow, "id" | "state" | "amount">,
  applied: Decimal,
  tip: Decimal,
): Promise<[applied: Decimal, tip: Decimal]> {
  const providerReturns = await tx
    .select({ amount: paymentRefunds.amount })
    .from(paymentRefunds)
    .where(and(eq(paymentRefunds.paymentId, capture.id), eq(paymentRefunds.state, "succeeded")));
  const cardReturns = await tx
    .select({ appliedAmount: refunds.appliedAmount, tipAmount: refunds.tipAmount })
    .from(refunds)
    .leftJoin(tenders, eq(tenders.id, refunds.tenderId))
    .where(
      and(
        or(eq(refunds.billPaymentId, original.id), eq(tenders.billPaymentId, original.id)),
        eq(refunds.state, "completed"),
        eq(refunds.method, "card"),
      ),
    );
  return subtractUnmatchedProviderReturns(
    applied,
    tip,
    capture.state === "refunded"
      ? decimal(capture.amount)
      : sumDecimals(providerReturns.map((refund) => centsToDecimal(refund.amount))),
    addDecimal(
      providerReturnsAlreadyRetained(decimal(capture.amount), original),
      sumDecimals(
        cardReturns.map((refund) => centsToDecimal(refund.appliedAmount + refund.tipAmount)),
      ),
    ),
  );
}

/** `invoice_correction.refund_pending` for the sale `saleId`, naming the first of `tenders`
 * ({@link readRefundableTenders}) with a card refund pending; null when none has. */
export function pendingRefundRefusal(
  saleId: string,
  tenders: readonly Pick<RefundableTender, "pendingRefundId">[],
): AppError | null {
  for (const { pendingRefundId } of tenders)
    if (pendingRefundId !== null)
      return new AppError("invoice_correction.refund_pending", {
        saleId,
        refundId: pendingRefundId,
      });
  return null;
}

/** Whether the payment a booking made as the sale `saleId` can be given back: once taken off a bill
 * not yet closed, or while its receipts say more than a closed bill takes off. */
async function bookingPaymentRefundable(
  tx: Transaction,
  saleId: string,
  closed: boolean,
): Promise<boolean> {
  const [onBill] = await tx
    .select({
      id: billPayments.id,
      billId: billPayments.workingOrderId,
      status: workingOrders.status,
    })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(
      and(
        eq(billAdvances.advanceSaleId, saleId),
        inArray(workingOrders.status, ["open", "placed", "settled"]),
      ),
    );
  return (
    onBill !== undefined &&
    (onBill.status !== "settled" ||
      (closed &&
        (await advanceExcessesOnce(tx, onBill.billId)).some(
          ({ paymentId }) => paymentId === onBill.id,
        )))
  );
}

export async function readRefundableTenders(
  tx: Transaction,
  saleId: string,
  {
    /** Whether to list a booking's payment once the bill that took it off is closed. */
    closedBooking = true,
    /** Whether a tip is to pay its bill: no money goes out, so another box's refund holds none back. */
    tipUsed = false,
  } = {},
): Promise<RefundableTender[]> {
  await resolveTransactionScope(tx, saleId);
  const [settlement] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, saleId));
  const [voided] = await tx
    .select({ id: saleVoids.id })
    .from(saleVoids)
    .where(eq(saleVoids.saleId, saleId));
  if (settlement === undefined || voided !== undefined) return [];
  const rows = (
    await tx
      .select()
      .from(tenders)
      .where(eq(tenders.saleId, saleId))
      .orderBy(tenders.settledAt, tenders.id)
  ).map((row) => ({
    ...row,
    amount: centsToDecimal(row.amount),
    tipAmount: centsToDecimal(row.tipAmount),
  }));
  if (rows.length === 0) return [];
  const billIds = rows.flatMap((row) => (row.billPaymentId === null ? [] : [row.billPaymentId]));
  const captures = rows.every((row) => row.method !== "card")
    ? []
    : await tx
        .select()
        .from(payments)
        .where(
          or(
            eq(payments.saleId, saleId),
            billIds.length === 0 ? undefined : inArray(payments.billPaymentId, billIds),
          ),
        );
  const ledger = (
    await tx
      .select()
      .from(refunds)
      .where(
        inArray(
          refunds.tenderId,
          rows.map((row) => row.id),
        ),
      )
  ).map((row) => ({
    ...row,
    appliedAmount: centsToDecimal(row.appliedAmount),
    tipAmount: centsToDecimal(row.tipAmount),
  }));
  const priorBill =
    billIds.length === 0
      ? []
      : (
          await tx
            .select()
            .from(refunds)
            .where(and(inArray(refunds.billPaymentId, billIds), eq(refunds.state, "completed")))
        ).map((row) => ({
          ...row,
          appliedAmount: centsToDecimal(row.appliedAmount),
          tipAmount: centsToDecimal(row.tipAmount),
        }));
  const originalBills =
    billIds.length === 0
      ? []
      : await tx
          .select({
            id: billPayments.id,
            applied: billPayments.applied,
            held: billPayments.held,
            workingOrderId: billPayments.workingOrderId,
            tip: billPayments.tip,
            fingerprint: billPayments.fingerprint,
            bookingId: billPayments.bookingId,
          })
          .from(billPayments)
          .where(inArray(billPayments.id, billIds));
  const providerReturns =
    captures.length === 0
      ? []
      : (
          await tx
            .select()
            .from(paymentRefunds)
            .where(
              and(
                inArray(
                  paymentRefunds.paymentId,
                  captures.map((row) => row.id),
                ),
                eq(paymentRefunds.state, "succeeded"),
              ),
            )
        ).map((row) => ({ ...row, amount: centsToDecimal(row.amount) }));

  // A tip used for the bill goes back after the money guests paid.
  const tipsUsed = new Set(originalBills.filter(isTipUsed).map(({ id }) => id));
  const last = (row: (typeof rows)[number]) => Number(tipsUsed.has(row.billPaymentId ?? ""));
  rows.sort((a, b) => last(a) - last(b));
  const used = usedByPayment(tx, originalBills);
  const blocked = tipUsed ? new Set<string>() : emergencyRefundTenders(tx, [saleId]);
  const result: RefundableTender[] = [];
  for (const row of rows) {
    const original = originalBills.find((bill) => bill.id === row.billPaymentId);
    const booking =
      row.method === "other" || (original !== undefined && original.bookingId !== null);
    if (!booking && row.method !== "cash" && row.method !== "card") continue;
    // A booking's tender names no bill payment: its kept tip is found through the bill that took it off.
    const [booked] =
      row.billPaymentId === null
        ? await tx
            .select({ kept: keptOfPaymentSql })
            .from(billAdvances)
            .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
            .where(eq(billAdvances.advanceSaleId, saleId))
        : [];
    const keptTip = centsToDecimal(booked?.kept ?? 0);
    const refundable = !booking || (await bookingPaymentRefundable(tx, saleId, closedBooking));
    if (!refundable && (!closedBooking || (original === undefined && !booked?.kept))) continue;
    const returns = ledger.filter(
      (refund) => refund.tenderId === row.id && refund.state !== "failed",
    );
    const pending = returns.find((refund) => refund.state === "pending");
    // A reopened bill can move meal money into tips. A Keep from outside
    // the tender cannot reduce the meal or add a tip to that tender.
    const amount = addDecimal(row.amount, centsToDecimal(used.get(row.billPaymentId ?? "") ?? 0));
    let meal = subtractDecimal(subtractDecimal(amount, row.tipAmount), keptTip);
    if (original) {
      const returned = sumDecimals(
        priorBill
          .filter((refund) => refund.billPaymentId === row.billPaymentId)
          .map((refund) => refund.appliedAmount),
      );
      meal = minimum(meal, subtractDecimal(centsToDecimal(receivedBeforeTip(original)), returned));
    }
    let tipAtRefund = subtractDecimal(amount, meal);
    if (original) {
      // One payment can have Keeps both before and after the close. A direct
      // refund of both must also use up the tip that was on the sale.
      const returned = sumDecimals(
        priorBill.filter((r) => r.billPaymentId === row.billPaymentId).map((r) => r.tipAmount),
      );
      tipAtRefund = minimum(tipAtRefund, subtractDecimal(centsToDecimal(original.tip), returned));
    }
    let applied = maximum(
      ZERO,
      subtractDecimal(meal, sumDecimals(returns.map((refund) => refund.appliedAmount))),
    );
    let tip = maximum(
      ZERO,
      subtractDecimal(tipAtRefund, sumDecimals(returns.map((refund) => refund.tipAmount))),
    );
    let last4: string | null = null;
    let manual = false;
    if (row.method === "card") {
      const payment = matchTenderRefundCapture(
        row,
        captures,
        rows.filter((tender) => tender.method === "card" && tender.billPaymentId === null).length,
      );
      if (payment === undefined) continue;
      last4 = payment.cardLast4;
      manual = payment.provider === MANUAL_PROVIDER;
      const preInvoice = sumDecimals(
        priorBill
          .filter(
            (refund) => refund.billPaymentId === row.billPaymentId && refund.method === "card",
          )
          .map((refund) => addDecimal(refund.appliedAmount, refund.tipAmount)),
      );

      const retainedReturns = providerReturnsAlreadyRetained(
        centsToDecimal(payment.amount),
        original,
      );
      const accounted = addDecimal(
        addDecimal(preInvoice, retainedReturns),
        sumDecimals(
          returns
            .filter((refund) => refund.state === "completed" && refund.method === "card")
            .map((refund) => addDecimal(refund.appliedAmount, refund.tipAmount)),
        ),
      );
      // Bill tenders already exclude pre-invoice returns. Provider evidence mirrors those and completed ledger returns.
      const provided =
        payment.state === "refunded"
          ? centsToDecimal(payment.amount)
          : sumDecimals(
              providerReturns
                .filter((refund) => refund.paymentId === payment.id)
                .map((refund) => refund.amount),
            );
      [applied, tip] = subtractUnmatchedProviderReturns(applied, tip, provided, accounted);
    }
    if (!refundable) applied = ZERO;
    const cardOnly = blocked.has(row.id) && (await canRetryCollection(tx, row.id));
    if (blocked.has(row.id) && !cardOnly) applied = tip = ZERO;
    if (compareDecimal(addDecimal(applied, tip), ZERO) === 0 && pending === undefined) continue;
    result.push({
      tenderId: row.id,
      method: row.method,
      last4,
      appliedRemaining: applied,
      tipRemaining: tip,
      pendingRefundId: pending?.id ?? null,
      manual,
      ...(booking && { booking: true }),
      ...(cardOnly && { cardOnly: true }),
      ...(captures[0] && returnedElsewhere(tx, sql`paid.id = ${row.id}`) && { returned: true }),
    });
  }
  return result;
}
