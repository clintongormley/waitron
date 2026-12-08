import type { CorrectionPreview, RecordCorrectionInput } from "@waitron/core";
import type { InvoiceCorrectionCustomer } from "@waitron/db";
import type { Counterparty } from "@waitron/fiscal";
import {
  centsToDecimal,
  decimal,
  decimalToCents,
  negateDecimal,
  type Decimal,
} from "@waitron/shared";

/**
 * The change filing `preview` files, rate by rate, as money off: the dishes' split less each
 * deduction line it reverses whole (`CorrectionSelection.backOut`): the dishes' rates in their order,
 * then any rate only a reversed deduction holds.
 */
export function splitOf(
  preview: Pick<CorrectionPreview, "vatBreakdown" | "lines">,
): { rate: Decimal; base: Decimal; tax: Decimal }[] {
  const byRate = new Map<number, { rate: Decimal; base: number; tax: number }>();
  const add = (rate: Decimal, base: number, tax: number) => {
    const key = decimalToCents(rate);
    const was = byRate.get(key) ?? { rate, base: 0, tax: 0 };
    byRate.set(key, { rate: was.rate, base: was.base + base, tax: was.tax + tax });
  };
  for (const { rate, base, tax } of preview.vatBreakdown)
    add(rate, decimalToCents(base), decimalToCents(tax));
  for (const line of preview.lines) {
    if (line.advanceRole !== "deduction") continue;
    const base = decimalToCents(decimal(line.lineTotal));
    add(decimal(line.vatRate), -base, base - decimalToCents(decimal(line.lineGross!)));
  }
  return [...byRate.values()].map(({ rate, base, tax }) => ({
    rate,
    base: centsToDecimal(base),
    tax: centsToDecimal(tax),
  }));
}

/** What a correction hands core's `recordCorrection` as its change. */
export type CorrectionChange = Pick<
  RecordCorrectionInput,
  "total" | "lines" | "partialVatBreakdown"
>;

/** The change core's `recordCorrection` files for `preview`: its total and lines, and its split
 * (`splitOf`) signed as filed. */
export function correctionChangeOf(
  preview: Pick<CorrectionPreview, "total" | "vatBreakdown" | "lines">,
): CorrectionChange {
  return {
    total: preview.total,
    lines: preview.lines,
    partialVatBreakdown: splitOf(preview).map(({ rate, base, tax }) => ({
      rate,
      base: negateDecimal(base),
      tax: negateDecimal(tax),
    })),
  };
}

/**
 * What core's `recordCorrection` takes of a correction's stored corrected `customer`: nothing for
 * none; else them, carried only by a corrective that restates the invoice
 * (`counterpartyIfRestating`). One filed by differences, as when the money back is not what was
 * planned, names the latest version's customer rather than being refused for good.
 */
export function filedCustomerInput(
  customer: InvoiceCorrectionCustomer | null,
): Pick<RecordCorrectionInput, "counterparty" | "recipientAddress" | "counterpartyIfRestating"> {
  if (customer === null) return {};
  const { address, ...counterparty } = customer;
  // Core checks the identifier type the column stores as plain text (`checkedCounterparty`).
  return {
    counterparty: counterparty as Counterparty,
    recipientAddress: address,
    counterpartyIfRestating: true,
  };
}
