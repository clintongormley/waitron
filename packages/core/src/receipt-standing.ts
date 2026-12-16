import { eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { invoiceSeries, saleLines, sales, type Transaction } from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  shareByWeight,
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import {
  remainingLines,
  type CorrectionAmountHistory,
  type CorrectionAmountLine,
} from "./correction-allocation.js";
import { readCorrectionHistorySources, type StoredHistory } from "./correction-history.js";
import { replacementOrSelf } from "./correction-target.js";
import { formatInvoiceNumber, type RecordSaleLine } from "./record-sale.js";
import { storedLineFacts } from "./sale-line-rows.js";
import "./errors.js";

type InvoiceLine = typeof saleLines.$inferSelect;

const ZERO = decimal("0.00");

export interface ReceiptStanding {
  /** The receipt as AEAT holds it: the receipt, or its replacement. A restatement is never
   * `standsAs`: its change is counted in `total` through `correctivesOf`. */
  standsAs: SaleId;
  number: string;
  issuedAt: string;
  issuedOffsetMinutes: number;
  /** The replacement's `supply_day`, else the receipt's, else the receipt's filed date. */
  operationDay: string;
  /** What `standsAs` and every corrective of it (`correctivesOf`) total. */
  total: Decimal;
  /** At each rate, what the same sales' stored splits sum to; a rate netting to nothing drops
   * unless a line with something left or a line taking an advance off stands at it, or a line at
   * 0.00 that refunds did not take to nothing does where `standsAs` filed a 0.00 group. */
  vatBreakdown: VatBreakdownLine[];
  /** The lines with what is left of each, at their own line numbers, one an earlier correction added
   * numbered on from the receipt's. With `keepDeductions` a line
   * taking an advance off that no corrective reversed is kept as filed and the lines sum to
   * `vatBreakdown` at each rate; without it that line is left out and the lines need not sum to
   * it. A line refunds took to nothing (a priced line, or a divided set menu's row whose dishes'
   * shares of its price were all given back) stays at 0.00 under its list price with `keepGivenBack` and drops without it; any
   * other line filed at 0.00 stays. A line whose parent dropped stands on its own. */
  lines: RecordSaleLine[];
}

/**
 * What the receipt `receiptId` stands at once every corrective of it is counted: what a full
 * invoice issued in its place repeats, and its credit negates, each line taking an advance off
 * that no corrective reversed as filed. Refused as `readCorrectionAmountHistory` refuses its
 * history, and with `sale.correction_history_unusable` when a stored split carries a surcharge or a divided set
 * menu's own row, filed with a part below 0.00, would be left with a part above 0.00.
 * For a receipt already made a full invoice it answers the receipt as it stood before the swap;
 * `previewReissue` refuses that receipt.
 */
export async function readReceiptStanding(
  tx: Transaction,
  receiptId: SaleId,
): Promise<ReceiptStanding> {
  return receiptStandingOf(tx, await replacementOrSelf(tx, receiptId));
}

/** {@link readReceiptStanding} for a receipt whose `standsAs` the caller has already read. */
export async function receiptStandingOf(
  tx: Transaction,
  standsAs: SaleId,
): Promise<ReceiptStanding> {
  return (
    await receiptStandingAndLines(tx, standsAs, undefined, {
      keepDeductions: true,
      keepGivenBack: true,
    })
  ).standing;
}

/** {@link receiptStandingOf}'s answer with the stored lines it was read from. `stored`,
 * when given, stands for what `readStored` would read of `standsAs` in this transaction. Without
 * `keepDeductions`, a line taking an advance off is left out and, unless a corrective reversed it,
 * what it took off is counted as taken from the meal's lines, as refunds read it. Without `keepGivenBack`, a line refunds took to
 * nothing is left out, as `standingCredit` reads it. */
export async function receiptStandingAndLines(
  tx: Transaction,
  standsAs: SaleId,
  stored?: StoredHistory,
  {
    keepDeductions = false,
    keepGivenBack = false,
  }: { keepDeductions?: boolean; keepGivenBack?: boolean } = {},
): Promise<{ standing: ReceiptStanding; invoiceLines: InvoiceLine[] }> {
  const sources = await readCorrectionHistorySources(tx, standsAs, stored);
  const { invoiceLines, figures, partsTaken, taken } = sources;
  const history = keepDeductions
    ? {
        ...sources.history,
        consumed: sources.history.consumed.filter((piece) => !taken.includes(piece)),
      }
    : sources.history;
  const remaining = remainingLines(history);

  const receipt = alias(sales, "receipt");
  const filedDate = sql<string>`date(${receipt.issuedAt}, printf('%+d minutes', ${receipt.issuedOffsetMinutes}))`;
  // readCorrectionHistorySources has already refused an unknown sale.
  const [sale] = await tx
    .select({
      code: invoiceSeries.code,
      invoiceNumber: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
      operationDay: sql<string>`coalesce(
        case when ${sales.replacesOriginal} = 1 then ${sales.supplyDay} end,
        ${receipt.supplyDay},
        ${filedDate})`,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .innerJoin(
      receipt,
      eq(
        receipt.id,
        sql`case when ${sales.replacesOriginal} = 1 then ${sales.correctsSaleId} else ${sales.id} end`,
      ),
    )
    .where(eq(sales.id, standsAs));

  const rowById = new Map(invoiceLines.map((row) => [row.id, row]));
  const partLeft = setMenuPartsLeft(invoiceLines, partsTaken);
  const givenBackWhole = (line: CorrectionAmountLine) => {
    const row = rowById.get(line.id)!;
    if (row.lineGross! > 0) return compareDecimal(line.gross, ZERO) === 0;
    return (
      row.setMenuRole === "set_menu" &&
      // A row this invoice filed with a 0.00 part put no price on its dishes to give back.
      row.setMenuPart !== null &&
      row.setMenuPart < 0 &&
      partLeft.get(row.id)! === 0
    );
  };
  const kept = keepGivenBack ? remaining : remaining.filter((line) => !givenBackWhole(line));
  const baseLeft = basesLeft(history, kept);
  const keptIds = new Set(kept.map((line) => line.id));

  const meal = kept.map((line): RecordSaleLine => {
    const row = rowById.get(line.id)!;
    const parent =
      row.parentLineId !== null && keptIds.has(row.parentLineId)
        ? rowById.get(row.parentLineId)
        : undefined;
    const part = partLeft.get(row.id);
    return {
      ...storedLineFacts(row),
      lineNo: row.lineNo,
      quantity: thousandthsToDecimal(row.quantity),
      lineTotal: baseLeft.get(line.id)!,
      lineGross: line.gross,
      listGross: centsToDecimal(row.listGross ?? row.lineGross!),
      parentLineNo: parent?.lineNo ?? null,
      correctsLineId: null,
      setMenuPart: part === undefined ? null : centsToDecimal(part),
    } satisfies Required<RecordSaleLine>;
  });
  const deductions = keepDeductions
    ? sources.standingDeductions.map(
        (row): RecordSaleLine =>
          ({
            ...storedLineFacts(row),
            lineNo: row.lineNo,
            quantity: thousandthsToDecimal(row.quantity),
            lineTotal: centsToDecimal(row.lineTotal),
            lineGross: centsToDecimal(row.lineGross!),
            listGross: centsToDecimal(row.listGross ?? row.lineGross!),
            parentLineNo: null,
            correctsLineId: null,
            setMenuPart: null,
          }) satisfies Required<RecordSaleLine>,
      )
    : [];
  const lines = [...meal, ...deductions];
  // A line at 0.00 holds its rate only where this invoice's own split filed a 0.00 group there.
  const filedAtNothing = new Set(
    figures[0]!.vatBreakdown
      .filter(
        (group) =>
          compareDecimal(decimal(group.base), ZERO) === 0 &&
          compareDecimal(decimal(group.tax), ZERO) === 0,
      )
      .map((group) => decimalToBasisPoints(decimal(group.rate))),
  );
  const ratesHeld = new Set(
    [
      ...kept
        .filter(
          (line) =>
            compareDecimal(line.gross, ZERO) > 0 ||
            (!givenBackWhole(line) && filedAtNothing.has(decimalToBasisPoints(line.rate))),
        )
        .map((line) => line.rate),
      ...deductions.map((line) => decimal(line.vatRate)),
    ].map(decimalToBasisPoints),
  );

  const split = new Map<number, { rate: string; base: number; tax: number }>();
  for (const group of figures.flatMap((entry) => entry.vatBreakdown)) {
    if ("surchargeRate" in group || "surcharge" in group) unusable();
    const rate = decimalToBasisPoints(decimal(group.rate));
    const sum = split.get(rate) ?? { rate: group.rate, base: 0, tax: 0 };
    sum.base += decimalToCents(decimal(group.base));
    sum.tax += decimalToCents(decimal(group.tax));
    split.set(rate, sum);
  }

  const standing: ReceiptStanding = {
    standsAs,
    number: formatInvoiceNumber(sale!.code, sale!.invoiceNumber),
    issuedAt: sale!.issuedAt,
    issuedOffsetMinutes: sale!.issuedOffsetMinutes,
    operationDay: sale!.operationDay,
    total: centsToDecimal(figures.reduce((sum, entry) => sum + entry.total, 0)),
    vatBreakdown: [...split.entries()]
      .filter(([rate, group]) => group.base !== 0 || group.tax !== 0 || ratesHeld.has(rate))
      .map(([, group]) => ({
        rate: decimal(group.rate),
        base: centsToDecimal(group.base),
        tax: centsToDecimal(group.tax),
      })),
    lines,
  };
  return { standing, invoiceLines };
}

/**
 * Each kept line's base, by line id. At a rate nothing was taken from, or with no group (a line
 * given back whole before its receipt was made a full invoice), each line keeps its own;
 * at any other, what the split has left at that rate is shared over the kept lines by what is left
 * of them, as the allocator shares a correction's base, so the bases sum to the split.
 */
function basesLeft(
  history: CorrectionAmountHistory,
  kept: readonly CorrectionAmountLine[],
): Map<string, Decimal> {
  const bases = new Map<string, Decimal>(kept.map((line) => [line.id, line.base]));
  for (const group of history.vatBreakdown) {
    const atRate = (rate: Decimal) => compareDecimal(rate, group.rate) === 0;
    const lines = kept.filter((line) => atRate(line.rate));
    const taken = history.consumed.filter((allocation) => atRate(allocation.rate));
    if (taken.length === 0) continue;
    const left = subtractDecimal(group.base, sumDecimals(taken.map((piece) => piece.base)));
    // `left` lies within 0..the gross left at the rate, or `remainingLines` would have refused, so
    // every share lies within 0..its own line's gross.
    const shares = shareByWeight(
      left,
      lines.map((line) => line.gross),
    );
    for (const [index, line] of lines.entries()) bases.set(line.id, shares[index]!);
  }
  return bases;
}

/**
 * Each divided set menu row's part left, in cents by line id. A dish keeps its part less what
 * corrections took of it; as dish rows name no set menu, what was taken is shared over the set
 * menus' own rows by their price, as reporting shares it, so the parts net as they did.
 */
export function setMenuPartsLeft(
  rows: readonly Pick<InvoiceLine, "id" | "setMenuRole" | "setMenuPart">[],
  partsTaken: ReadonlyMap<string, number>,
): Map<string, number> {
  const left = new Map<string, number>();
  for (const row of rows) {
    if (row.setMenuPart !== null) left.set(row.id, row.setMenuPart - (partsTaken.get(row.id) ?? 0));
  }
  const menus = rows.filter(
    (row) => row.setMenuRole === "set_menu" && row.setMenuPart !== null && row.setMenuPart < 0,
  );
  if (menus.length === 0) return left;
  const taken = [...partsTaken.values()].reduce((sum, cents) => sum + cents, 0);
  const shares = shareByWeight(
    centsToDecimal(taken),
    menus.map((row) => centsToDecimal(-row.setMenuPart!)),
  );
  for (const [index, row] of menus.entries()) {
    const part = row.setMenuPart! + decimalToCents(shares[index]!);
    if (part > 0) unusable();
    left.set(row.id, part);
  }
  return left;
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
