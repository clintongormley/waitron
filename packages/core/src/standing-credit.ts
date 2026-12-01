import { eq } from "drizzle-orm";
import { saleLines, type Transaction } from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import { AppError, decimal, negateDecimal, type Decimal, type SaleId } from "@waitron/shared";
import { earlierCorrectionsOf, latestVersionOf } from "./correction-target.js";
import type { RecordSaleLine } from "./record-sale.js";
import { receiptStandingOf } from "./receipt-standing.js";
import {
  figuresOfVersion,
  restate,
  sameFigures,
  storedFigures,
  type Figures,
} from "./restatement-figures.js";
import "./errors.js";

export interface StandingCredit {
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
  /** Each invoice line with something left, reversed by what is left of it and naming it in
   * `correctsLineId`, numbered from 1 in the invoice's order. */
  lines: RecordSaleLine[];
}

/**
 * The credit that takes the correction target `targetId` (`correctionTargetFor`) to zero: minus its
 * stored figures and every corrective's change (`correctivesOf`), per rate in whole cents, and its
 * lines, read as `receiptStandingOf` reads what is left of each. Refused as that read refuses, and
 * with `sale.correction_history_unusable` unless those figures are the latest version's
 * (`latestVersionOf`, `figuresOfVersion`) plus every correction by differences.
 */
export async function standingCredit(tx: Transaction, targetId: SaleId): Promise<StandingCredit> {
  const standing = await receiptStandingOf(tx, targetId);
  const { corrections } = await earlierCorrectionsOf(tx, targetId);
  const none: Figures = { total: decimal("0.00"), vatBreakdown: [] };
  const expected = corrections
    .filter((row) => row.restatesSaleId === null)
    .reduce(
      (sum, row) => restate(sum, storedFigures(row)),
      await figuresOfVersion(tx, await latestVersionOf(tx, targetId)),
    );
  if (!sameFigures(restate(standing, none), restate(expected, none))) {
    throw new AppError("sale.correction_history_unusable", {});
  }

  const idOf = new Map(
    (
      await tx
        .select({ id: saleLines.id, lineNo: saleLines.lineNo })
        .from(saleLines)
        .where(eq(saleLines.saleId, targetId))
    ).map((row) => [row.lineNo, row.id]),
  );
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
