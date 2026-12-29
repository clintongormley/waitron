import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  compareDecimal,
  decimal,
  negateDecimal,
  sumDecimals,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { eq } from "drizzle-orm";
import { invoiceSeries, sales, type Transaction } from "@waitron/db";
import { readStored, type StoredHistory } from "./correction-history.js";
import { latestVersionOf } from "./correction-target.js";
import { atCents, formatInvoiceNumber, type RecordSaleLine } from "./record-sale.js";
import { receiptStandingAndLines, type ReceiptStanding } from "./receipt-standing.js";
import { latestVersionFigures, restate, reversed, storedFigures } from "./restatement-figures.js";
import "./errors.js";

export interface StandingCredit {
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
  /** Each line refunds did not take to nothing, a line taking an advance off left out
   * as {@link standingCredit} says, reversed by what is left of it and naming it in
   * `correctsLineId`, numbered from 1 in the invoice's order. {@link returnedCredit}'s are one for
   * each rate and name none. */
  lines: RecordSaleLine[];
}

/**
 * The credit that takes the correction target `targetId` (`correctionTargetFor`) to zero: minus its
 * stored figures and every corrective's change (`correctivesOf`), per rate in whole cents, and its
 * lines, a line taking an advance off or one refunds took to nothing left out
 * (`receiptStandingAndLines` without `keepGivenBack` or `keepDeductions`). Those lines taking an
 * advance off that no corrective reversed stay when `options` asks for them, as only `recordCustomerReissue` and
 * `previewCustomerReissue` do, or when `recordCorrection` would refuse the lines without them
 * (`linesMismatch`): an advance can take off more at its rate than the dishes hold there. Refused as
 * that read refuses, and as `latestVersionFigures` refuses the history. `known`, when given, stands
 * for what `readStored` and `latestVersionOf` would read of `targetId` in this transaction.
 */
export async function standingCredit(
  tx: Transaction,
  targetId: SaleId,
  known?: { stored: StoredHistory; latest: SaleId },
  options?: { keepDeductions?: boolean },
): Promise<StandingCredit> {
  return (await standingCreditAndLines(tx, targetId, known, options)).credit;
}

const leftOf = ({ sale, corrections }: Pick<StoredHistory, "sale" | "corrections">) =>
  corrections.map(storedFigures).reduce(restate, storedFigures(sale));

/** What the sale `saleId` and every correction of it come to at each rate, whichever box filed them. */
export async function leftAtEachRate(tx: Transaction, saleId: SaleId) {
  return leftOf(await readStored(tx, saleId));
}

/**
 * The credit that takes the correction target `targetId` to zero when another box corrected it too,
 * whose corrections come back without their lines, so what is left of each dish is not known: minus
 * the sum of its own figures and every correction's at each rate, as one line for each rate under
 * the invoice's number. A rate already at nothing has none. Null when every correction of it that
 * moved money has its lines here.
 */
export async function returnedCredit(
  tx: Transaction,
  targetId: SaleId,
  known?: StoredHistory,
): Promise<StandingCredit | null> {
  const { sale, corrections, earlierLines } = known ?? (await readStored(tx, targetId));
  const withLines = new Set(earlierLines.map(({ saleId }) => saleId));
  if (corrections.every(({ id, vatBreakdown }) => vatBreakdown.length === 0 || withLines.has(id)))
    return null;
  const { total, vatBreakdown } = reversed(leftOf({ sale, corrections }));
  const [invoice] = await tx
    .select({ code: invoiceSeries.code, number: sales.invoiceNumber })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, targetId));
  const lines = vatBreakdown.map(({ rate, base, tax }, index) => ({
    lineNo: index + 1,
    name: formatInvoiceNumber(invoice!.code, invoice!.number),
    descriptions: {},
    quantity: "-1",
    unitPrice: negateDecimal(base),
    vatRate: rate,
    lineTotal: base,
    lineGross: sumDecimals([base, tax]),
  }));
  return { total, vatBreakdown, lines };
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
    !keepDeductions && linesMismatch(asked.standing.lines, asked.standing.vatBreakdown)
      ? await read(true)
      : asked;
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

/**
 * The first rate at which `lines` do not carry `breakdown`'s base or, where they state one, its
 * gross. A line stating no gross counts as none at its rate; a rate where no line states one is not
 * compared, so an invoice whose lines were written without one can still be credited.
 */
export function linesMismatch(
  lines: readonly RecordSaleLine[],
  breakdown: readonly VatBreakdownLine[],
) {
  for (const rate of [...breakdown.map((g) => g.rate), ...lines.map((l) => decimal(l.vatRate))]) {
    const atRate = (other: Decimal) => compareDecimal(other, rate) === 0;
    const linesAtRate = lines.filter((l) => atRate(decimal(l.vatRate)));
    const groupsAtRate = breakdown.filter((g) => atRate(g.rate));
    const linesBase = sumDecimals(linesAtRate.map((l) => atCents(l.lineTotal)));
    const breakdownBase = sumDecimals(groupsAtRate.map((g) => g.base));
    // `rateLines` (`@waitron/menu`) files tax as gross − base per rate, so a priced invoice's
    // line grosses sum to base + tax there.
    const statedGross = linesAtRate.flatMap((l) =>
      l.lineGross == null ? [] : [atCents(l.lineGross)],
    );
    const linesGross = statedGross.length === 0 ? null : sumDecimals(statedGross);
    const breakdownGross = sumDecimals(groupsAtRate.flatMap((g) => [g.base, g.tax]));
    if (
      compareDecimal(linesBase, breakdownBase) !== 0 ||
      (linesGross !== null && compareDecimal(linesGross, breakdownGross) !== 0)
    ) {
      return { rate, linesBase, breakdownBase, linesGross, breakdownGross };
    }
  }
  return undefined;
}
