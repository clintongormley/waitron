import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { correctionTargetFor, earlierCorrectionsOf, type CorrectionSelection } from "@waitron/core";
import {
  correctivesOf,
  invoiceCorrections,
  saleLines,
  sales,
  saleSettlements,
  type InvoiceCorrectionAllocation,
  type Transaction,
} from "@waitron/db";
import type { RecordCorrectionInput } from "@waitron/core";
import { centsToDecimal, decimal, decimalToCents, saleId as brandSaleId } from "@waitron/shared";
import { advancesTakenOff } from "./advance-taken-off.js";
import { creditToZero } from "./cancel-credit.js";
import { correctionOpenedOn } from "./correction-opened-on.js";
import { correctionSelection } from "./invoice-correction-legs.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { RefundableTender } from "./tender-refund-types.js";

/** A sale whose payments a correction pays from. `standing`, on an advance the invoice took off,
 * says the invoice a correction is filed against (`correctionTargetFor`) holds a deduction line
 * for it that none of that invoice's correctives reverses, as core reads them
 * (`earlierCorrectionsOf`), so it is not yet backed out. */
export interface PaymentSale {
  saleId: string;
  advance?: { standing: boolean };
}

/**
 * The sales whose payments a correction of the invoice `saleId` pays from: its own; then, once it
 * is settled, each advance it took off ({@link advancesTakenOff}), in its deduction lines' order,
 * backed out or not.
 */
export async function correctionPaymentSales(
  tx: Transaction,
  saleId: string,
): Promise<PaymentSale[]> {
  const own: PaymentSale[] = [{ saleId }];
  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, saleId));
  if (settled === undefined) return own;
  const deductions = await deductionLinesOf(tx, saleId);
  if (deductions.length === 0) return own;
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const reversed = new Set(
    (await earlierCorrectionsOf(tx, target)).lines.map((line) => line.correctsLineId),
  );
  const standing = new Set(
    (target === saleId ? deductions : await deductionLinesOf(tx, target))
      .filter((line) => !reversed.has(line.id))
      .map((line) => line.advanceId),
  );
  const takenOff = await advancesTakenOff(
    tx,
    deductions.map((line) => line.advanceId),
  );
  const advances: PaymentSale[] = [];
  for (const { advanceId } of deductions) {
    const by = takenOff.get(advanceId);
    if (by?.saleId !== saleId && by?.reissuedAs !== saleId) continue;
    if (advances.some((entry) => entry.saleId === advanceId)) continue;
    advances.push({ saleId: advanceId, advance: { standing: standing.has(advanceId) } });
  }
  return [...own, ...advances];
}

async function deductionLinesOf(
  tx: Transaction,
  saleId: string,
): Promise<{ id: string; advanceId: string }[]> {
  const lines = await tx
    .select({ id: saleLines.id, advanceId: saleLines.deductsSaleId })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, saleId), isNotNull(saleLines.deductsSaleId)))
    .orderBy(asc(saleLines.lineNo));
  return lines.map((line) => ({ id: line.id, advanceId: line.advanceId! }));
}

/** The payments of each of {@link correctionPaymentSales}, in that order, each with its sale. */
export async function readCorrectionPayments(
  tx: Transaction,
  saleId: string,
): Promise<{ sales: PaymentSale[]; tenders: (RefundableTender & { saleId: string })[] }> {
  const paying = await correctionPaymentSales(tx, saleId);
  const tenders: (RefundableTender & { saleId: string })[] = [];
  for (const sale of paying)
    for (const tender of await readRefundableTenders(tx, sale.saleId))
      tenders.push({ ...tender, saleId: sale.saleId });
  return { sales: paying, tenders };
}

/** The payment money still on the payments of `saleId` alone, tips aside, in cents. */
export async function paymentMoneyLeft(tx: Transaction, saleId: string): Promise<number> {
  return (await readRefundableTenders(tx, saleId)).reduce(
    (sum, row) => sum + decimalToCents(decimal(row.appliedRemaining)),
    0,
  );
}

/**
 * What holds a refund on the advance at `paying[at]` back (DA7): the first sale before it in
 * `paying` whose payments still hold money (`moneyLeft`, by default {@link paymentMoneyLeft}),
 * the invoice's own (`invoiceNumber` absent) or an advance taken off earlier; null when none does.
 */
export async function earlierPaymentHolding(
  tx: Transaction,
  paying: readonly PaymentSale[],
  at: number,
  moneyLeft: (saleId: string) => number | Promise<number> = (saleId) =>
    paymentMoneyLeft(tx, saleId),
): Promise<{ money: string; invoiceNumber?: string } | null> {
  for (const earlier of paying.slice(0, at)) {
    const money = await moneyLeft(earlier.saleId);
    if (money === 0) continue;
    if (earlier.advance === undefined) return { money: centsToDecimal(money) };
    return {
      money: centsToDecimal(money),
      invoiceNumber: await readInvoiceNumber(tx, brandSaleId(earlier.saleId)),
    };
  }
  return null;
}

/**
 * `selection` as core previews it for a correction of the invoice `saleId` whose refunds, given
 * back, pending or about to be made, are on the sales `refundSaleIds`: with `backOut` when those
 * include an advance not yet backed out, or, before any refund, when it asks more than the
 * invoice's own payments hold and an advance is not yet backed out. `paying`, when given, is
 * {@link correctionPaymentSales} as the caller read it in this transaction. A back-out throws
 * while an advance it would back out has a corrective of its own or an open correction
 * ({@link refuseCorrectedAdvances}).
 */
export async function withBackOut(
  tx: Transaction,
  saleId: string,
  selection: CorrectionSelection,
  refundSaleIds: readonly string[],
  paying?: readonly PaymentSale[],
): Promise<CorrectionSelection> {
  const standing = (paying ?? (await correctionPaymentSales(tx, saleId)))
    .filter((sale) => sale.advance?.standing === true)
    .map((sale) => sale.saleId);
  if (standing.length === 0) return selection;
  const backOut =
    refundSaleIds.length > 0
      ? refundSaleIds.some((id) => standing.includes(id))
      : decimalToCents(selection.gross) > (await paymentMoneyLeft(tx, saleId));
  if (!backOut) return selection;
  await refuseCorrectedAdvances(tx, standing);
  return { ...selection, backOut: true };
}

/**
 * Throws a plain error, answered as a failure with no known cause, when one of the advances
 * `advanceIds` has a corrective of its own (`correctivesOf`) or an open correction: a back-out
 * credits each to zero from its deduction line, so it would credit again what that corrective
 * took.
 */
async function refuseCorrectedAdvances(
  tx: Transaction,
  advanceIds: readonly string[],
): Promise<void> {
  for (const advanceId of advanceIds) {
    const [corrective] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(correctivesOf(sql`${sales}`, sql`${advanceId}`))
      .limit(1);
    const [open] = await tx
      .select({ id: invoiceCorrections.id })
      .from(invoiceCorrections)
      .where(
        and(
          eq(invoiceCorrections.state, "open"),
          inArray(
            invoiceCorrections.originalSaleId,
            correctionOpenedOn(await correctionTargetFor(tx, brandSaleId(advanceId))),
          ),
        ),
      )
      .limit(1);
    if (corrective !== undefined || open !== undefined)
      throw new Error(
        `advance ${advanceId} no longer stands at its deduction line, so it cannot be backed out`,
      );
  }
}

/** {@link withBackOut} of the selection of `correction` for `moneyBack` cents. */
export function correctionSelectionFor(
  tx: Transaction,
  correction: {
    originalSaleId: string;
    lineIds: readonly string[] | null;
    allocation: InvoiceCorrectionAllocation | null;
  },
  moneyBack: number,
  refundSaleIds: readonly string[],
  paying?: readonly PaymentSale[],
): Promise<CorrectionSelection> {
  return withBackOut(
    tx,
    correction.originalSaleId,
    correctionSelection(correction, moneyBack),
    refundSaleIds,
    paying,
  );
}

/** The sales of `refunds` that completed, in order. */
export function completedRefundSales(
  refunds: readonly { saleId: string | null; state: string }[],
): string[] {
  return refunds.flatMap((refund) =>
    refund.state === "completed" && refund.saleId !== null ? [refund.saleId] : [],
  );
}

/**
 * Credits to zero ({@link creditToZero}) each advance in `paying` not yet backed out, in order,
 * under `authz`: a back-out reverses every such deduction line at once (DA2), so each advance is
 * credited before the invoice's corrective is filed. A full invoice made from one is credited with
 * reason "other", sent the way it was set to go, under `personId`.
 */
export async function creditStandingAdvances(
  tx: Transaction,
  deps: Parameters<typeof creditToZero>[1],
  cfg: DeviceRequestConfig,
  paying: readonly PaymentSale[],
  authz: RecordCorrectionInput["authz"],
  personId: string,
): Promise<void> {
  for (const sale of paying) {
    if (sale.advance?.standing !== true) continue;
    const [advance] = await tx
      .select({ total: sales.total })
      .from(sales)
      .where(eq(sales.id, sale.saleId));
    await creditToZero(
      tx,
      deps,
      cfg,
      { id: brandSaleId(sale.saleId), total: advance!.total },
      authz,
      { reason: "other", personId },
    );
  }
}
