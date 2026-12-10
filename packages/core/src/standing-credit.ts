import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  negateDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { readStored, type StoredHistory } from "./correction-history.js";
import { latestVersionOf } from "./correction-target.js";
import type { RecordSaleLine } from "./record-sale.js";
import { receiptStandingAndLines, type ReceiptStanding } from "./receipt-standing.js";
import { latestVersionFigures } from "./restatement-figures.js";
import "./errors.js";

export interface StandingCredit {
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
  /** Each invoice line refunds did not take to nothing, a line taking an advance off left out
   * as {@link standingCredit} says, reversed by what is left of it and naming it in
   * `correctsLineId`, numbered from 1 in the invoice's order. */
  lines: RecordSaleLine[];
}

/**
 * The credit that takes the correction target `targetId` (`correctionTargetFor`) to zero: minus its
 * stored figures and every corrective's change (`correctivesOf`), per rate in whole cents, and its
 * lines, a line taking an advance off or one refunds took to nothing left out
 * (`receiptStandingAndLines` without `keepGivenBack` or `keepDeductions`). The lines taking an
 * advance off stay when `options` asks for them, as only `recordCustomerReissue` and
 * `previewCustomerReissue` do, or when the lines without them do not come to the figures at every
 * rate: an advance can take off more at its rate than the dishes hold there. Refused as that read
 * refuses, and as `latestVersionFigures` refuses the history. `known`, when given, stands for what
 * `readStored` and `latestVersionOf` would read of `targetId` in this transaction.
 */
export async function standingCredit(
  tx: Transaction,
  targetId: SaleId,
  known?: { stored: StoredHistory; latest: SaleId },
  options?: { keepDeductions?: boolean },
): Promise<StandingCredit> {
  return (await standingCreditAndLines(tx, targetId, known, options)).credit;
}

/** {@link standingCredit}'s answer with what it was read from. */
export interface StandingCreditRead {
  credit: StandingCredit;
  standing: ReceiptStanding;
  /** `latestVersionOf`'s answer for the target. */
  latest: SaleId;
  /** The credit's lines before they are negated, each naming no line. */
  lines: RecordSaleLine[];
}

export async function standingCreditAndLines(
  tx: Transaction,
  targetId: SaleId,
  known?: { stored: StoredHistory; latest: SaleId },
  { keepDeductions = false }: { keepDeductions?: boolean } = {},
): Promise<StandingCreditRead> {
  const stored = known?.stored ?? (await readStored(tx, targetId));
  const read = (keep: boolean) =>
    receiptStandingAndLines(tx, targetId, stored, { keepDeductions: keep });
  const asked = await read(keepDeductions);
  const { standing, invoiceLines } =
    keepDeductions || linesComeToSplit(asked.standing) ? asked : await read(true);
  const latest = known?.latest ?? (await latestVersionOf(tx, targetId));
  await latestVersionFigures(tx, latest, stored.sale, stored.corrections);

  const idOf = new Map(invoiceLines.map((row) => [row.lineNo, row.id]));
  const numberOf = new Map(standing.lines.map((line, index) => [line.lineNo, index + 1]));
  const lines = standing.lines.map((line, index) => ({
    ...line,
    lineNo: index + 1,
    parentLineNo: line.parentLineNo == null ? null : numberOf.get(line.parentLineNo)!,
    correctsLineId: null,
  }));
  const negate = (value: string) => negateDecimal(decimal(value));
  const credit = {
    total: negateDecimal(standing.total),
    vatBreakdown: standing.vatBreakdown.map((group) => ({
      rate: group.rate,
      base: negateDecimal(group.base),
      tax: negateDecimal(group.tax),
    })),
    lines: lines.map((line, index) => ({
      ...line,
      quantity: negate(line.quantity),
      lineTotal: negate(line.lineTotal),
      lineGross: negate(line.lineGross!),
      listGross: null,
      correctsLineId: idOf.get(standing.lines[index]!.lineNo)!,
      setMenuPart: line.setMenuPart == null ? null : negate(line.setMenuPart),
    })),
  };
  return { credit, standing, latest, lines };
}

function linesComeToSplit({ lines, vatBreakdown }: ReceiptStanding): boolean {
  const left = new Map<number, { base: number; gross: number }>();
  const add = (rate: string, base: number, gross: number) => {
    const key = decimalToBasisPoints(decimal(rate));
    const was = left.get(key) ?? { base: 0, gross: 0 };
    left.set(key, { base: was.base + base, gross: was.gross + gross });
  };
  for (const group of vatBreakdown) {
    const base = decimalToCents(group.base);
    add(group.rate, base, base + decimalToCents(group.tax));
  }
  for (const line of lines)
    add(
      line.vatRate,
      -decimalToCents(decimal(line.lineTotal)),
      -decimalToCents(decimal(line.lineGross!)),
    );
  return [...left.values()].every(({ base, gross }) => base === 0 && gross === 0);
}
