import {
  AppError,
  basisPointsToDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  decimalToThousandths,
  rawCentsToDecimal,
  toScale,
  type Decimal,
} from "@waitron/shared";
import type { VatBreakdownLine } from "@waitron/fiscal";
import { correctionBaseAtRate } from "./correction-allocation.js";
import { deductionsTaken, type TakenCents } from "./deductions-taken.js";
import type { RecordSaleLine } from "./record-sale.js";
import "./errors.js";

/** What the writer read about the invoice being corrected, at the scales its rows store. */
export interface PartialCorrectionHistory {
  invoiceBreakdown: readonly { rate: string; base: string; tax: string }[];
  /** In line order. */
  invoiceLines: ReadonlyMap<string, InvoiceLineFacts>;
  /** Each earlier correction's split; unless this one closes a reopened bill, one more entry takes
   * out what they added. */
  earlierBreakdowns: readonly (readonly { rate: string; base: string; tax: string }[])[];
  earlierLines: readonly {
    correctsLineId: string | null;
    /** In thousandths, signed as filed. */
    quantity: number;
    vatRate: number;
    lineTotal: number;
    lineGross: number | null;
  }[];
}

interface InvoiceLineFacts {
  vatRate: number;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  lineGross: number | null;
  advanceRole: string | null;
  deductsSaleId: string | null;
}

interface Group {
  rate: number;
  base: number;
  tax: number;
}

/**
 * The supplied split, checked against the correction's own total and lines, at the cent and
 * sorted by rate. Every amount is signed as filed. A line naming a line is a dish row,
 * its gross below zero and its base at or below it, or a deduction reversed: gross above zero, its
 * base at or above zero, even above that gross, and its unit price at or below zero
 * (`checkDeductionReversals` checks one naming a deduction is its exact opposite;
 * `checkPartialCorrectionHistory` refuses one naming a dish). A line naming none is a dish added,
 * its quantity, unit price and gross above zero and its base within nothing and that gross, a dish
 * row as above, or a reopened bill’s replacement deduction. The total is below zero unless the
 * correction holds a reversal or a line naming none. Only a correction closing a reopened bill may
 * hold deductions reversed and nothing else. With `closesReopening`, a line naming a line may also
 * be 0.00, base and gross, but not a deduction (a dish that left a row charged 0.00, which
 * `checkPartialCorrectionHistory` checks), and the total 0.00 when every line is one.
 */
export function checkPartialCorrectionBreakdown(
  total: string,
  lines: readonly RecordSaleLine[],
  breakdown: readonly VatBreakdownLine[],
  wholeInvoice: boolean,
  closesReopening = false,
): VatBreakdownLine[] {
  if (wholeInvoice || lines.length === 0) refuse();
  let reverses = false;
  let unnamed = false;
  let dishes = closesReopening;
  let allAtZero = true;
  const sources = new Set<string>();
  const numbers = new Set<number>();
  const lineGroups = new Map<number, { base: number; gross: number }>();
  for (const line of lines) {
    const id = line.correctsLineId ?? null;
    if (
      (id !== null && sources.has(id)) ||
      !Number.isSafeInteger(line.lineNo) ||
      line.lineNo < 1 ||
      numbers.has(line.lineNo) ||
      line.lineGross == null
    )
      refuse();
    if (id !== null) sources.add(id);
    numbers.add(line.lineNo);
    const base = cents(line.lineTotal);
    const gross = cents(line.lineGross);
    const quantity = thousandths(line.quantity);
    const raises = gross > 0;
    const deduction = id === null && line.advanceRole === "deduction";
    if (
      deduction &&
      (!closesReopening || gross >= 0 || cents(line.unitPrice) !== base || quantity !== 1000)
    )
      refuse();
    const addition = raises && id === null;
    const leftAtZero = gross === 0 && closesReopening && id !== null && !line.advanceRole;
    if (
      (raises
        ? base < 0 ||
          (addition && base > gross) ||
          (addition ? cents(line.unitPrice) <= 0 : cents(line.unitPrice) > 0)
        : base > 0 ||
          (gross === 0 && !leftAtZero) ||
          base < gross ||
          (!deduction && cents(line.unitPrice) < 0)) ||
      (addition || deduction ? quantity <= 0 : quantity >= 0) ||
      (line.priceQuantity !== undefined && thousandths(line.priceQuantity) <= 0)
    )
      refuse();
    allAtZero &&= leftAtZero;
    reverses ||= raises && id !== null;
    unnamed ||= id === null;
    dishes ||= !raises || addition;
    const rate = basisPoints(line.vatRate);
    const group = lineGroups.get(rate) ?? { base: 0, gross: 0 };
    lineGroups.set(rate, { base: group.base + base, gross: group.gross + gross });
  }
  const groups = breakdown.map((group): Group => {
    const checked = {
      rate: basisPoints(group.rate),
      base: cents(group.base),
      tax: cents(group.tax),
    };
    const atRate = lineGroups.get(checked.rate);
    // Exact: the till prices a rate's VAT as its lines' gross less their base (`rateLines`, in
    // `@waitron/menu`), so a priced split's gross at a rate is its lines'.
    if (
      atRate === undefined ||
      atRate.base !== checked.base ||
      atRate.gross !== checked.base + checked.tax
    )
      refuse();
    lineGroups.delete(checked.rate);
    return checked;
  });
  if (
    !dishes ||
    (!reverses && !unnamed && cents(total) >= 0 && !(allAtZero && cents(total) === 0)) ||
    lineGroups.size > 0 ||
    groups.reduce((sum, group) => sum + group.base + group.tax, 0) !== cents(total)
  )
    refuse();
  return groups
    .sort((left, right) => left.rate - right.rate)
    .map((group) => ({
      rate: basisPointsToDecimal(group.rate),
      base: centsToDecimal(group.base),
      tax: centsToDecimal(group.tax),
    }));
}

/**
 * Refuses with `sale.correction_breakdown_invalid` unless each of `lines` naming a deduction line of
 * the invoice (`invoiceLines`, one whose advance role is `deduction`) reverses it whole, as
 * `previewCorrectionAmounts` writes it with `backOut`: at its rate, unit price, advance role and
 * `deductsSaleId`, with its quantity, base and gross negated, and naming a deduction no other of
 * `lines` and no line of an earlier version (`earlierLines`) names.
 */
export function checkDeductionReversals(
  lines: readonly RecordSaleLine[],
  invoiceLines: ReadonlyMap<string, InvoiceLineFacts>,
  earlierLines: readonly { correctsLineId: string | null }[],
): void {
  const named = new Set(earlierLines.map((row) => row.correctsLineId));
  for (const line of lines) {
    const id = line.correctsLineId;
    const source = id == null ? undefined : invoiceLines.get(id);
    if (source === undefined || !isDeductionLine(source)) continue;
    if (
      named.has(id!) ||
      line.lineGross == null ||
      source.lineGross === null ||
      basisPoints(line.vatRate) !== source.vatRate ||
      cents(line.unitPrice) !== source.unitPrice ||
      -thousandths(line.quantity) !== source.quantity ||
      cents(line.lineTotal) !== -source.lineTotal ||
      cents(line.lineGross) !== -source.lineGross! ||
      (line.advanceRole ?? null) !== source.advanceRole ||
      (line.deductsSaleId ?? null) !== source.deductsSaleId
    )
      refuse();
    named.add(id!);
  }
}

/**
 * Refuses a checked split unless each dish row takes from an invoice line at its own rate, with a
 * stored gross nothing has yet exhausted, and no more than its quantity; and unless, at each rate
 * this correction holds a line other than a reversal, the gross this and earlier corrections take
 * off there, less what they add, stays within what the invoice charged there (nothing where it has
 * no group), and, where neither this correction nor an earlier one holds a line naming no invoice
 * line, the dish rows' base is the one `correctionBaseAtRate` gives after every earlier correction.
 * A deduction line this correction or an earlier one reverses (rows `checkDeductionReversals` has
 * passed) takes nothing from the meal; an earlier reversal counts in the running figures at its
 * rate. Refused with `sale.correction_history_unusable` instead when what is stored cannot be
 * checked: an invoice line a dish row takes from, a deduction line, or a dish line at a
 * deduction's rate, with no gross; an earlier correction of an invoice line with no gross; an
 * invoice breakdown without exactly one group at a deduction's rate or at a rate where every line
 * names an invoice line; or, at such a rate, earlier corrections and what deduction lines take from
 * the meal together took more base or VAT than the invoice holds there with its advances added
 * back. The invoice's lines here include those earlier corrections added; unless this one closes a
 * reopened bill, so does its split (`withAdded`), and they are no line of an earlier correction.
 * A replacement deduction must accompany a reversal of the same advance, or, closing a reopened
 * bill, take off one of its advances (`billAdvances`) that no deduction line stands for.
 * With `closesReopening`, for a correction closing a reopened bill, a deduction line takes nothing
 * from the meal and the dish rows' base is not compared with `correctionBaseAtRate`'s. A 0.00 dish
 * row names an invoice line charged 0.00, and with the earlier 0.00 rows naming it takes no more
 * than its quantity.
 */
export function checkPartialCorrectionHistory(
  lines: readonly RecordSaleLine[],
  breakdown: readonly VatBreakdownLine[],
  history: PartialCorrectionHistory,
  {
    closesReopening,
    billAdvances = new Set(),
  }: { closesReopening: boolean; billAdvances?: ReadonlySet<string> },
): void {
  const isDeduction = (id: string | null) => {
    const line = id === null ? undefined : history.invoiceLines.get(id);
    return line !== undefined && isDeductionLine(line);
  };
  const reversedEarlier = history.earlierLines.filter((row) => isDeduction(row.correctsLineId));
  const reversals = lines.filter((line) => isDeduction(line.correctsLineId ?? null));
  const replacements = lines.filter(
    (line) => line.correctsLineId == null && line.advanceRole === "deduction",
  );
  const free = new Set<string | null | undefined>(closesReopening ? billAdvances : []);
  const reversedIds = new Set([...reversedEarlier, ...reversals].map((row) => row.correctsLineId));
  for (const [id, line] of history.invoiceLines)
    if (isDeductionLine(line) && !reversedIds.has(id)) free.delete(line.deductsSaleId);
  for (const line of reversals) free.add(line.deductsSaleId);
  for (const line of replacements) {
    if (!line.deductsSaleId || !free.delete(line.deductsSaleId)) refuse();
  }
  const adjustments = [...reversals, ...replacements];
  const meal = mealOf(
    history,
    [
      ...reversedEarlier.map((row) => row.correctsLineId!),
      ...reversals.map((line) => line.correctsLineId!),
    ],
    // A reopened bill's advance keeps its own row (owner, 2026-12-13, A1950 rule 2: "Yes, build way 1").
    { closesReopening },
  );
  // Per invoice line, the gross earlier corrections took; null when one stored none.
  const taken = new Map<string, number | null>(
    meal.taken.map((piece) => [piece.saleLineId, piece.gross]),
  );
  const unlinkedRates = new Set<number>();
  for (const row of history.earlierLines) {
    if (row.correctsLineId === null) {
      unlinkedRates.add(row.vatRate);
      continue;
    }
    if (isDeduction(row.correctsLineId)) continue;
    const sum = taken.get(row.correctsLineId);
    taken.set(
      row.correctsLineId,
      sum === null || row.lineGross === null ? null : (sum ?? 0) - row.lineGross,
    );
  }
  for (const line of lines) {
    if (line.correctsLineId == null) unlinkedRates.add(basisPoints(line.vatRate));
  }
  // Per invoice line, the quantity earlier 0.00 lines took: unlike an amount, a dish leaving counts.
  const leftAtZero = new Map<string, number>();
  for (const row of history.earlierLines) {
    if (row.correctsLineId === null || row.lineGross !== 0) continue;
    leftAtZero.set(row.correctsLineId, (leftAtZero.get(row.correctsLineId) ?? 0) - row.quantity);
  }
  const dishes = lines.filter((line) => line.correctsLineId != null && !reversals.includes(line));
  for (const line of dishes) {
    const source = history.invoiceLines.get(line.correctsLineId!)!;
    const earlier = taken.get(line.correctsLineId!);
    if (source.lineGross === null || earlier === null) unusable();
    if (cents(line.lineGross!) > 0) refuse();
    if (source.vatRate !== basisPoints(line.vatRate)) refuse();
    // Per correction, never cumulative: an amount correction's quantity is the scope shown, not units returned.
    if (-thousandths(line.quantity) > source.quantity) refuse();
    if (
      cents(line.lineGross!) === 0 &&
      (source.lineGross !== 0 ||
        (leftAtZero.get(line.correctsLineId!) ?? 0) - thousandths(line.quantity) > source.quantity)
    )
      refuse();
    if ((earlier ?? 0) - cents(line.lineGross!) > source.lineGross) refuse();
  }
  const invoice = new Map<number, Group[]>();
  for (const group of history.invoiceBreakdown.map(storedGroup)) {
    invoice.set(group.rate, [...(invoice.get(group.rate) ?? []), group]);
  }
  for (const [rate, off] of meal.offAtRate) {
    const atRate = invoice.get(rate);
    if (atRate?.length !== 1) unusable();
    const group = atRate[0]!;
    invoice.set(rate, [{ rate, base: group.base - off.base, tax: group.tax - off.tax }]);
  }
  const prior = new Map<number, { base: number; gross: number }>();
  for (const piece of meal.taken) {
    const sum = prior.get(piece.rate) ?? { base: 0, gross: 0 };
    prior.set(piece.rate, { base: sum.base + piece.base, gross: sum.gross + piece.gross });
  }
  for (const group of history.earlierBreakdowns.flat().map(storedGroup)) {
    const sum = prior.get(group.rate) ?? { base: 0, gross: 0 };
    prior.set(group.rate, {
      base: sum.base - group.base,
      gross: sum.gross - group.base - group.tax,
    });
  }
  // An earlier version's reversal is in its split but took nothing from the dishes.
  for (const row of reversedEarlier) {
    const sum = prior.get(row.vatRate) ?? { base: 0, gross: 0 };
    prior.set(row.vatRate, { base: sum.base + row.lineTotal, gross: sum.gross + row.lineGross! });
  }
  for (const group of breakdown) {
    const rate = basisPoints(group.rate);
    if (lines.every((line) => basisPoints(line.vatRate) !== rate || adjustments.includes(line)))
      continue;
    const atRate = invoice.get(rate) ?? [];
    const unlinked = unlinkedRates.has(rate);
    if (atRate.length !== 1 && !unlinked) unusable();
    const before = prior.get(rate) ?? { base: 0, gross: 0 };
    const reversed = adjustments.filter((line) => basisPoints(line.vatRate) === rate);
    const dishBase =
      cents(group.base) - reversed.reduce((sum, line) => sum + cents(line.lineTotal), 0);
    const gross =
      reversed.reduce((sum, line) => sum + cents(line.lineGross!), 0) -
      (cents(group.base) + cents(group.tax));
    const charged = atRate.reduce((sum, stored) => sum + stored.base + stored.tax, 0);
    if (before.gross + gross > charged) refuse();
    if (unlinked) continue;
    const original = atRate[0]!;
    // The original includes advances added back. The prior amounts sum advances and earlier corrections.
    // Called on a reopened bill too, for its refusal of a history that took more than the invoice holds.
    const expected = correctionBaseAtRate(
      basisPointsToDecimal(rate),
      {
        base: rawCentsToDecimal(String(original.base)),
        tax: rawCentsToDecimal(String(original.tax)),
      },
      {
        gross: rawCentsToDecimal(String(before.gross)),
        base: rawCentsToDecimal(String(before.base)),
      },
      centsToDecimal(gross),
    );
    // Not for a reopened bill (owner, 2026-12-13, A1950 rule 1: "drop the check for reopened bills").
    if (closesReopening) continue;
    if (compareDecimal(expected, centsToDecimal(-dishBase)) !== 0) refuse();
  }
}

/**
 * The invoice read as its meal, as `readCorrectionHistorySources` reads it for the calculator: what
 * a deduction line takes off at its rate is added back to the invoice's split, and what it takes
 * from what earlier corrections left of the meal counts as taken already (`deductionsTaken`), unless
 * it is one of `reversed`. On a correction closing a reopened bill no deduction line takes anything.
 */
function mealOf(
  history: PartialCorrectionHistory,
  reversed: readonly string[],
  { closesReopening }: { closesReopening: boolean },
): {
  offAtRate: Map<number, { base: number; tax: number }>;
  taken: TakenCents[];
} {
  const lines = [...history.invoiceLines];
  const deductions = lines.filter(([, line]) => isDeductionLine(line));
  const offAtRate = new Map<number, { base: number; tax: number }>();
  if (deductions.length === 0) return { offAtRate, taken: [] };
  if (deductions.some(([, line]) => line.lineGross === null)) unusable();
  for (const [, line] of deductions) {
    const sum = offAtRate.get(line.vatRate) ?? { base: 0, tax: 0 };
    offAtRate.set(line.vatRate, {
      base: sum.base + line.lineTotal,
      tax: sum.tax + line.lineGross! - line.lineTotal,
    });
  }
  const meal = lines.filter(([, line]) => !isDeductionLine(line));
  if (meal.some(([, line]) => line.lineGross === null && offAtRate.has(line.vatRate))) unusable();
  if (closesReopening) return { offAtRate, taken: [] };
  return {
    offAtRate,
    taken: deductionsTaken(
      meal
        .filter(([, line]) => line.lineGross !== null)
        .map(([id, line]) => ({
          id,
          rate: line.vatRate,
          base: line.lineTotal,
          gross: line.lineGross!,
        })),
      deductions
        .filter(([id]) => !reversed.includes(id))
        .map(([, line]) => ({
          rate: line.vatRate,
          base: line.lineTotal,
          gross: line.lineGross!,
        })),
      history.earlierLines,
    ),
  };
}

function isDeductionLine(line: { advanceRole: string | null }): boolean {
  return line.advanceRole === "deduction";
}

function storedGroup(group: { rate: string; base: string; tax: string }): Group {
  return { rate: basisPoints(group.rate), base: cents(group.base), tax: cents(group.tax) };
}

function basisPoints(value: string): number {
  const rate = exact(value, 2, decimalToBasisPoints);
  if (rate < 0 || rate > 10_000) refuse();
  return rate;
}

function cents(value: string): number {
  return exact(value, 2, decimalToCents);
}

function thousandths(value: string): number {
  return exact(value, 3, decimalToThousandths);
}

function exact(value: string, scale: number, count: (value: Decimal) => number): number {
  try {
    const amount = decimal(value);
    if (compareDecimal(amount, toScale(amount, scale)) === 0) return count(amount);
  } catch {
    refuse();
  }
  refuse();
}

function refuse(): never {
  throw new AppError("sale.correction_breakdown_invalid", {});
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
