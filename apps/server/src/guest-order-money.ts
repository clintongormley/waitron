import { and, eq, inArray, sql } from "drizzle-orm";
import {
  billPayments,
  correctivesOf,
  saleLines,
  sales,
  invoiceCorrections,
  refunds as refundRows,
  type Transaction,
} from "@waitron/db";
import { decimal, centsToDecimal, decimalToCents } from "@waitron/shared";
import { shareByMenuPrice } from "@waitron/core";
import { correctionTargetLines } from "./cancelled-lines.js";
import { alias } from "drizzle-orm/sqlite-core";
import { readBillFiling, pairFiling, filedFamilyOf } from "./cancellation-refund-value.js";
import type { BillBalance } from "./bill-balance.js";

/** What was used for the bill of the payment's tip, in cents. */
const usedOf = ({ refunds }: BillBalance["payments"][number]) =>
  refunds.reduce((sum, r) => (r.forBill ? sum + decimalToCents(r.tipAmount) : sum), 0);

/** The bill's payments, a tip used for the bill counted as bill money of the payment it came from.
 * The payment made with it is left out, and money given back from that is listed on the first of
 * those. */
function tipsWherePaid({ payments }: BillBalance): BillBalance["payments"] {
  const first = payments.find((p) => p.refunds.some((r) => r.forBill));
  if (!first) return payments;
  const made = payments.filter((p) => p.fromTip);
  const kept = made.reduce((sum, p) => sum + decimalToCents(p.tip) - usedOf(p), 0);
  const back = made
    .flatMap((p) => p.refunds.filter((r) => !r.forBill))
    .map((r) => ({ ...r, method: r.method ?? "cash" }));
  return payments.flatMap((p) => {
    if (p.fromTip) return [];
    const own = p.refunds.filter((r) => !r.forBill);
    const used = usedOf(p) - (p === first ? kept : 0);
    return {
      ...p,
      applied: centsToDecimal(decimalToCents(p.applied) + used),
      tip: centsToDecimal(decimalToCents(p.tip) - used),
      refunds: p === first ? [...own, ...back] : own,
    };
  });
}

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
  const payments = tipsWherePaid(balance).flatMap((p) => {
    if (p.state !== "received") return [];
    const visible = viewer === "collection" || own.has(p.id);
    const tip = visible ? p.tip : zero;
    if (!p.held && !decimalToCents(p.applied) && !decimalToCents(tip)) return [];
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
            (r.state === "completed" && (r.method ?? p.method) === "card"
              ? decimalToCents(r.tipAmount)
              : 0),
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
        ...(p.booking && { booking: p.booking }),
        applied: p.applied,
        ...(p.held && { held: p.held }),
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
          allocation: invoiceCorrections.allocation,
          filedId: invoiceCorrections.correctiveSaleId,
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
  // Reopening restores live prices before the refunds on the issued bill.
  let total = decimalToCents(balance.total) - decimalToCents(balance.alreadyRefunded ?? zero);
  let reduction = 0;
  for (const row of corrections) {
    if (row.state === "open") total -= row.gross;
    if (!row.lines && row.source !== "customer") reduction += row.gross;
  }
  const named = corrections.flatMap((row) => (row.lines && row.filedId ? [row.filedId] : []));
  const credits = new Map<string, number>();
  const open = corrections.find((row) => row.state === "open" && row.lines?.length);
  if (balance.saleId && (named.length || open)) {
    const original = alias(saleLines, "original");
    const rows = !named.length
      ? []
      : await tx
          .select({ lineNo: original.lineNo, gross: saleLines.lineGross })
          .from(saleLines)
          .innerJoin(sales, eq(sales.id, saleLines.saleId))
          .innerJoin(original, eq(original.id, saleLines.correctsLineId))
          .where(
            and(inArray(sales.id, named), correctivesOf(sql`${sales}`, sql`${balance.saleId}`)),
          );
    const filing = await readBillFiling(tx, balance.workingOrderId, balance.saleId);
    const pairs = pairFiling(filing);
    // Reissued invoices keep the line number. Several portions can share one filed row.
    const left = new Map<string, number>();
    for (const row of rows) {
      const id = filing.filed.find((line) => line.lineNo === row.lineNo)?.id;
      if (id) left.set(id, (left.get(id) ?? 0) - (row.gross ?? 0));
    }
    if (open) {
      const { toLine } = await correctionTargetLines(tx, balance.saleId);
      const picked = filing.filed.flatMap((line) => {
        const target = toLine(line.id);
        if (!target || !open.lines?.includes(target)) return [];
        const gross = line.lineGross ?? 0;
        return [
          {
            id: line.id,
            target,
            gross: centsToDecimal(gross - (left.get(line.id) ?? 0)),
            menu: centsToDecimal(line.listGross ?? gross),
          },
        ];
      });
      const shares = open.allocation ? [] : shareByMenuPrice(centsToDecimal(open.gross), picked);
      for (const [i, line] of picked.entries()) {
        const amount = open.allocation?.[line.target]?.cents ?? decimalToCents(shares[i] ?? zero);
        left.set(line.id, (left.get(line.id) ?? 0) + amount);
      }
    }
    for (const id of pairs.familyOf.keys()) {
      const family = filedFamilyOf(filing, pairs, id) ?? [];
      for (const [index, { rowId, sold }] of family.entries()) {
        const available = left.get(rowId) ?? 0;
        const take = Math.min(available, sold);
        if (take <= 0) continue;
        left.set(rowId, available - take);
        // Collection shows one combined price. The table shows each extra separately.
        const line = viewer === "collection" ? id : pairs.familyOf.get(id)![index]!.id;
        credits.set(line, (credits.get(line) ?? 0) + take);
      }
    }
  }
  return {
    credits,
    history: {
      timeZone: balance.timeZone,
      tips: centsToDecimal(tips),
      payments,
      ...((balance.alreadyRefunded || corrections.length) && {
        total: centsToDecimal(total),
      }),
      ...(reduction && { reduction: centsToDecimal(reduction) }),
    },
  };
}
