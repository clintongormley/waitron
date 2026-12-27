import { and, eq, inArray } from "drizzle-orm";
import {
  billPayments,
  invoiceCorrections,
  refunds as refundRows,
  type Transaction,
} from "@waitron/db";
import { decimal, centsToDecimal, decimalToCents } from "@waitron/shared";
import type { BillBalance } from "./bill-balance.js";

export async function guestHistory(
  tx: Transaction,
  balance: BillBalance,
  viewer: { phoneId?: string } | "collection",
) {
  const own = new Set(
    viewer !== "collection" && viewer.phoneId
      ? (
          await tx
            .select({ id: billPayments.id })
            .from(billPayments)
            .where(
              and(
                eq(billPayments.workingOrderId, balance.workingOrderId),
                eq(billPayments.phoneId, viewer.phoneId),
              ),
            )
        ).map((row) => row.id)
      : [],
  );
  const marked = balance.payments.flatMap((p) =>
    p.refunds.filter((r) => r.returned).map((r) => r.id),
  );
  const confirmations = marked.length
    ? await tx
        .select({ id: refundRows.id, at: refundRows.failedAt })
        .from(refundRows)
        .where(and(inArray(refundRows.id, marked), eq(refundRows.providerStatus, "completed")))
        .orderBy(refundRows.failedAt)
    : [];
  let tips = 0;
  const zero = centsToDecimal(0);
  const payments = balance.payments.flatMap((p) => {
    if (p.state !== "received") return [];
    const visible = viewer === "collection" || own.has(p.id);
    const tip = visible ? p.tip : zero;
    if (!decimalToCents(p.applied) && !decimalToCents(tip)) return [];
    tips += decimalToCents(tip);
    const refunds = p.refunds.flatMap((r) => {
      if (r.state === "failed") return [];
      const tipAmount = visible ? r.tipAmount : zero;
      if (!decimalToCents(r.appliedAmount) && !decimalToCents(tipAmount)) return [];
      if (r.state === "completed") tips -= decimalToCents(tipAmount);
      return [
        {
          state: r.state,
          method: r.method,
          appliedAmount: r.appliedAmount,
          tipAmount,
          createdAt: r.createdAt,
          completedAt: r.completedAt,
        },
      ];
    });
    // A provider confirmation can appear on several attempts for the same card payment.
    const confirmation = confirmations.find((c) => p.refunds.some((r) => r.id === c.id));
    if (confirmation?.at) {
      const amount = p.refunds.find((r) => r.id === confirmation.id)!.returned!;
      const returnedTip =
        decimalToCents(p.tip) -
        p.refunds.reduce(
          (sum, r) =>
            sum +
            (r.state === "completed" && r.method !== "cash" ? decimalToCents(r.tipAmount) : 0),
          0,
        );
      const appliedAmount = centsToDecimal(decimalToCents(decimal(amount)) - returnedTip);
      if (visible || decimalToCents(appliedAmount)) {
        if (visible) tips -= returnedTip;
        refunds.push({
          state: "completed",
          method: "card",
          appliedAmount,
          tipAmount: visible ? centsToDecimal(returnedTip) : zero,
          createdAt: confirmation.at,
          completedAt: confirmation.at,
        });
      }
    }
    return [
      {
        state: p.state,
        method: p.method,
        applied: p.applied,
        tip,
        ...(visible && p.cardLast4 && { cardLast4: p.cardLast4 }),
        createdAt: p.createdAt,
        receivedAt: p.receivedAt,
        refunds,
      },
    ];
  });
  const corrections = balance.saleId
    ? await tx
        .select({
          gross: invoiceCorrections.gross,
          state: invoiceCorrections.state,
          lines: invoiceCorrections.lineIds,
          source: invoiceCorrections.source,
        })
        .from(invoiceCorrections)
        .where(
          and(
            eq(invoiceCorrections.originalSaleId, balance.saleId),
            inArray(invoiceCorrections.state, ["open", "filed"]),
          ),
        )
    : [];
  // The issued bill already includes filed corrections.
  let total = decimalToCents(balance.total);
  let reduction = 0;
  for (const row of corrections) {
    if (row.state === "open") total -= row.gross;
    if (!row.lines && row.source !== "customer") reduction += row.gross;
  }
  return {
    timeZone: balance.timeZone,
    tips: centsToDecimal(tips),
    payments,
    ...(corrections.length && { total: centsToDecimal(total) }),
    ...(reduction && { reduction: centsToDecimal(reduction) }),
  };
}
