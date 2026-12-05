import type { VatBreakdownLine } from "@waitron/fiscal";
import { decimal, negateDecimal, type Decimal, type SaleId } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { readStored, type StoredHistory } from "./correction-history.js";
import { latestVersionOf } from "./correction-target.js";
import type { RecordSaleLine } from "./record-sale.js";
import { receiptStandingAndLines } from "./receipt-standing.js";
import { latestVersionFigures } from "./restatement-figures.js";
import "./errors.js";

export interface StandingCredit {
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
  /** Each invoice line refunds did not take to nothing, a line taking an advance off left out,
   * reversed by what is left of it and naming it in
   * `correctsLineId`, numbered from 1 in the invoice's order. */
  lines: RecordSaleLine[];
}

/**
 * The credit that takes the correction target `targetId` (`correctionTargetFor`) to zero: minus its
 * stored figures and every corrective's change (`correctivesOf`), per rate in whole cents, and its
 * lines, a line taking an advance off or one refunds took to nothing left out
 * (`receiptStandingAndLines` without `keepDeductions` or `keepGivenBack`). Refused as that read
 * refuses, and
 * as `latestVersionFigures` refuses the history. `known`, when given, stands for what `readStored`
 * and `latestVersionOf` would read of `targetId` in this transaction.
 */
export async function standingCredit(
  tx: Transaction,
  targetId: SaleId,
  known?: { stored: StoredHistory; latest: SaleId },
): Promise<StandingCredit> {
  const stored = known?.stored ?? (await readStored(tx, targetId));
  const { standing, invoiceLines } = await receiptStandingAndLines(tx, targetId, stored);
  await latestVersionFigures(
    tx,
    known?.latest ?? (await latestVersionOf(tx, targetId)),
    stored.sale,
    stored.corrections,
  );

  const idOf = new Map(invoiceLines.map((row) => [row.lineNo, row.id]));
  const numberOf = new Map(standing.lines.map((line, index) => [line.lineNo, index + 1]));
  const negate = (value: string) => negateDecimal(decimal(value));
  return {
    total: negateDecimal(standing.total),
    vatBreakdown: standing.vatBreakdown.map((group) => ({
      rate: group.rate,
      base: negateDecimal(group.base),
      tax: negateDecimal(group.tax),
    })),
    lines: standing.lines.map((line, index) => ({
      ...line,
      lineNo: index + 1,
      quantity: negate(line.quantity),
      lineTotal: negate(line.lineTotal),
      lineGross: negate(line.lineGross!),
      listGross: null,
      parentLineNo: line.parentLineNo == null ? null : numberOf.get(line.parentLineNo)!,
      correctsLineId: idOf.get(line.lineNo)!,
      setMenuPart: line.setMenuPart == null ? null : negate(line.setMenuPart),
    })),
  };
}
