import { and, eq, inArray, sql } from "drizzle-orm";
import {
  adjustments,
  adjustmentRefunds,
  invoiceCorrectionRefunds,
  billPayments,
  correctivesOf,
  saleLines,
  sales,
  invoiceCorrections,
  refunds as refundRows,
  type Transaction,
} from "@waitron/db";
import { decimal, centsToDecimal, decimalToCents, stringToThousandths } from "@waitron/shared";
import { shareByMenuPrice } from "@waitron/core";
import { readLineCancellations } from "./line-service-state.js";
import type { CancelledPart } from "./order-portions.js";
import { cancelsAndFreeByLine, correctionTargetLines } from "./cancelled-lines.js";
import { alias } from "drizzle-orm/sqlite-core";
import { readBillFiling, pairFiling, filedFamilyOf } from "./cancellation-refund-value.js";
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
          id: invoiceCorrections.id,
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
  const removed = new Map<
    string,
    { dish: CancelledPart; extras: CancelledPart[]; quantity: number }
  >();
  const cancels =
    balance.saleId && viewer !== "collection"
      ? await cancelsAndFreeByLine(tx, balance.saleId, (id) => id, {
          filedLegs: true,
          includePortions: false,
        })
      : undefined;
  if (balance.saleId && (named.length || open || cancels?.cancelled.size)) {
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
    const pending = new Map<string, number>();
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
        pending.set(line.id, amount);
        left.set(line.id, (left.get(line.id) ?? 0) + amount);
      }
    }
    // Only the part of goodwill that did not pay for a cancellation is a separate reduction.
    if (reduction && cancels?.cancelled.size) {
      const goodwill = corrections.filter(
        (row) => !row.lines && row.source !== "customer" && row.state === "filed",
      );
      const links = await tx
        .select({ line: adjustments.lineId, amount: adjustmentRefunds.amount })
        .from(adjustmentRefunds)
        .innerJoin(adjustments, eq(adjustments.id, adjustmentRefunds.adjustmentId))
        .innerJoin(
          invoiceCorrectionRefunds,
          eq(invoiceCorrectionRefunds.tenderRefundId, adjustmentRefunds.refundId),
        )
        .where(
          inArray(
            invoiceCorrectionRefunds.invoiceCorrectionId,
            goodwill.map((row) => row.id),
          ),
        );
      for (const link of links) {
        const id = link.line && filedFamilyOf(filing, pairs, link.line)?.[0]?.rowId;
        if (!id) continue;
        reduction -= link.amount;
        left.set(id, (left.get(id) ?? 0) + link.amount);
      }
    }
    const quantities = new Map<string, number>();
    for (const [id, cancel] of cancels?.cancelled ?? []) {
      const members = cancels!.members.get(id)!;
      const corrected = [...members].reduce((sum, key) => sum + (left.get(key) ?? 0), 0);
      // A filed refund already reduced the receipt. An open one can cover a cancellation before its link is written.
      const linked = cancels!.filedBack.get(id) ?? 0;
      const off = decimalToCents(cancel.owed) + decimalToCents(cancel.back) - linked;
      const waiting = [...members].reduce((sum, key) => sum + (pending.get(key) ?? 0), 0);
      const extra = Math.max(0, off - waiting);
      total -= extra;
      for (const key of members) left.delete(key);
      left.set(id, corrected + extra);
      quantities.set(id, stringToThousandths(cancel.quantity));
    }
    const ids = [...pairs.familyOf.keys()];
    const stopped = quantities.size
      ? await readLineCancellations(tx, ids)
      : new Map<string, number>();
    // A single filed row can cover both the cancelled portion and one still being served.
    ids.sort((a, b) => Number(stopped.has(b)) - Number(stopped.has(a)));
    for (const id of ids) {
      const family = filedFamilyOf(filing, pairs, id) ?? [];
      const key = family[0]?.rowId;
      if (key && quantities.has(key)) {
        const quantity = Math.min(quantities.get(key)!, stopped.get(id) ?? 0);
        const [dish, ...extras] = pairs.familyOf.get(id)!;
        if (quantity) removed.set(id, { dish: dish!, extras, quantity: quantity / 1000 });
        quantities.set(key, quantities.get(key)! - quantity);
      }
      for (const [index, { rowId, sold }] of family.entries()) {
        const target = cancels?.partOf.get(rowId) ?? rowId;
        const available = left.get(target) ?? 0;
        const take = Math.min(available, sold);
        if (take <= 0) continue;
        left.set(target, available - take);
        // Collection shows one combined price. The table shows each extra separately.
        const line = viewer === "collection" ? id : pairs.familyOf.get(id)![index]!.id;
        credits.set(line, (credits.get(line) ?? 0) + take);
      }
    }
  }
  return {
    credits,
    removed,
    history: {
      timeZone: balance.timeZone,
      tips: centsToDecimal(tips),
      payments,
      ...((balance.alreadyRefunded || corrections.length || removed.size) && {
        total: centsToDecimal(total),
      }),
      ...(reduction && { reduction: centsToDecimal(reduction) }),
    },
  };
}
