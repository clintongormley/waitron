import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { CorrectionSelection } from "@waitron/core";
import {
  saleLines,
  sales,
  saleSettlements,
  type InvoiceCorrectionAllocation,
  type Transaction,
} from "@waitron/db";
import { decimal, decimalToCents } from "@waitron/shared";
import { advancesTakenOff } from "./advance-taken-off.js";
import { correctionSelection } from "./invoice-correction-legs.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import type { RefundableTender } from "./tender-refund-types.js";

const reversals = alias(saleLines, "reversals");

/** A sale whose payments a correction pays from. `standing`, on an advance the invoice took off,
 * says its deduction line there is reversed by no corrective, so the advance is not yet backed
 * out. */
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
  const deductions = await tx
    .select({ id: saleLines.id, advanceId: saleLines.deductsSaleId })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, saleId), isNotNull(saleLines.deductsSaleId)))
    .orderBy(asc(saleLines.lineNo));
  if (deductions.length === 0) return own;
  const reversed = new Set(
    (
      await tx
        .select({ id: reversals.correctsLineId })
        .from(reversals)
        .innerJoin(sales, eq(sales.id, reversals.saleId))
        .where(
          and(
            inArray(
              reversals.correctsLineId,
              deductions.map((line) => line.id),
            ),
            isNotNull(sales.correctsSaleId),
          ),
        )
    ).map((row) => row.id),
  );
  const takenOff = await advancesTakenOff(
    tx,
    deductions.map((line) => line.advanceId!),
  );
  const advances: PaymentSale[] = [];
  for (const line of deductions) {
    const by = takenOff.get(line.advanceId!);
    if (by?.saleId !== saleId && by?.reissuedAs !== saleId) continue;
    if (advances.some((entry) => entry.saleId === line.advanceId)) continue;
    advances.push({ saleId: line.advanceId!, advance: { standing: !reversed.has(line.id) } });
  }
  return [...own, ...advances];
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
export async function ownMoneyLeft(tx: Transaction, saleId: string): Promise<number> {
  return (await readRefundableTenders(tx, saleId)).reduce(
    (sum, row) => sum + decimalToCents(decimal(row.appliedRemaining)),
    0,
  );
}

/**
 * `selection` as core previews it for a correction of the invoice `saleId` whose refunds, given
 * back, pending or about to be made, are on the sales `refundSaleIds`: with `backOut` when those
 * include an advance not yet backed out, or, before any refund, when it asks more than the
 * invoice's own payments hold and an advance is not yet backed out.
 */
export async function withBackOut(
  tx: Transaction,
  saleId: string,
  selection: CorrectionSelection,
  refundSaleIds: readonly string[],
): Promise<CorrectionSelection> {
  const standing = (await correctionPaymentSales(tx, saleId))
    .filter((sale) => sale.advance?.standing === true)
    .map((sale) => sale.saleId);
  if (standing.length === 0) return selection;
  const backOut =
    refundSaleIds.length > 0
      ? refundSaleIds.some((id) => standing.includes(id))
      : decimalToCents(selection.gross) > (await ownMoneyLeft(tx, saleId));
  return backOut ? { ...selection, backOut: true } : selection;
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
): Promise<CorrectionSelection> {
  return withBackOut(
    tx,
    correction.originalSaleId,
    correctionSelection(correction, moneyBack),
    refundSaleIds,
  );
}
