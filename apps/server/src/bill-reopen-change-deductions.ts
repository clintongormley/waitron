import { restate } from "@waitron/core";
import {
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  negateDecimal,
} from "@waitron/shared";
import type { AdvanceCredit, DeductionLine } from "./advance-deduction.js";
import type { ChargedRow, Draft } from "./bill-reopen-change.js";
import { reversedLines } from "./cancel-credit.js";
import type { PricedInvoice } from "./working-order-invoice.js";

/** The lines a reopened bill's correction holds for its advances, and the bill as priced with them:
 * each of the `previous` deductions whose advance now takes another amount off reversed, and taken
 * off again at that amount; and each advance no `previous` deduction stands for, taken off. */
export function changedDeductions(
  previous: readonly ChargedRow[],
  invoice: PricedInvoice,
  credits: readonly AdvanceCredit[],
) {
  const deductions: Draft[] = [];
  let priced = invoice.priced;
  // A corrected advance keeps the split actually filed, even when rounding the
  // meal less the advance to zero would move a cent between base and tax.
  const takeOff = (next: DeductionLine) => {
    const rate = decimalToBasisPoints(decimal(next.vatRate));
    const credit = credits.find((c) => c.saleId === next.deductsSaleId)!;
    const base = negateDecimal(
      credit.groups.find((group) => decimalToBasisPoints(group.rate) === rate)!.base,
    );
    deductions.push({
      rate,
      gross: decimalToCents(next.lineGross),
      base: decimalToCents(base),
      source: credit.saleId,
      parent: null,
      dishLineIds: [],
      line: { ...next, unitPrice: base },
    });
    const moved = decimalToCents(base) - decimalToCents(decimal(next.lineTotal));
    priced = {
      ...priced,
      ...restate(priced, figuresOf({ row: { vatRate: rate }, gross: 0, base: moved })),
    };
  };
  for (const { row, gross, base } of previous) {
    const credit = credits.find((c) => c.saleId === row.deductsSaleId);
    if (!credit || decimalToCents(credit.gross) === -gross) continue;
    deductions.push({
      rate: row.vatRate,
      gross: -gross,
      base: -base,
      source: row.id,
      parent: null,
      dishLineIds: [],
      line: reversedLines([row])[0]!,
    });
    const next = invoice.deductionLines.find((line) => line.deductsSaleId === credit.saleId);
    if (next) takeOff(next);
  }
  const stoodFor = new Set(previous.map(({ row }) => row.deductsSaleId));
  for (const line of invoice.deductionLines) if (!stoodFor.has(line.deductsSaleId)) takeOff(line);
  return { priced, deductions };
}

/** One row's own figures. */
export function figuresOf({
  row,
  gross,
  base,
}: {
  row: Pick<ChargedRow["row"], "vatRate">;
  gross: number;
  base: number;
}) {
  return {
    total: centsToDecimal(gross),
    vatBreakdown: [
      {
        rate: basisPointsToDecimal(row.vatRate),
        base: centsToDecimal(base),
        tax: centsToDecimal(gross - base),
      },
    ],
  };
}
