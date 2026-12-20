import "./errors.js";
import { eq } from "drizzle-orm";
import { saleLines, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  AppError,
  centsToDecimal,
  decimalToBasisPoints,
  decimalToCents,
  stringToCents,
} from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import {
  correctionTargetFor,
  earlierCorrectionsOf,
  latestVersionOf,
  type EarlierCorrections,
} from "./correction-target.js";
import { checkPartialCorrectionBreakdown } from "./partial-correction-breakdown.js";
import { deriveVatBreakdown, type RecordSaleLine } from "./record-sale.js";
import {
  latestVersionFigures,
  restate,
  type Figures,
  type StoredSplit,
} from "./restatement-figures.js";
import { restatesWithinLines } from "./restatement-lines.js";
import { saleLineRows } from "./sale-line-rows.js";

/** What a restatement is decided from: the invoice a correction is filed against, as stored. */
export interface RestatementBasis {
  correctsSaleId: SaleId;
  /** The invoice's latest version (`latestVersionOf`). */
  rectifiesSaleId: SaleId;
  invoice: { total: number; vatBreakdown: StoredSplit };
  earlier: EarlierCorrections;
}

/** The corrective's own change: its total in whole cents, its lines and its VAT split. */
export interface CorrectionChange {
  totalCents: number;
  lines: readonly RecordSaleLine[];
  vatBreakdown: readonly VatBreakdownLine[];
}

export type Restatement = { replaced: Figures; restated: Figures };

/** What a correction asks for, as `recordCorrection` reads it. */
export interface RestatementRequest {
  correctsSaleId: SaleId;
  total: string;
  lines: RecordSaleLine[];
  wholeInvoice?: boolean;
  partialVatBreakdown?: readonly VatBreakdownLine[];
  authz: object;
}

/**
 * The VAT split a correction other than a whole credit stores and files: its checked
 * `partialVatBreakdown`, else one derived from its lines. Undefined for a whole credit, whose split
 * is read from the invoice.
 */
export function correctionSplit(request: RestatementRequest): VatBreakdownLine[] | undefined {
  if (request.partialVatBreakdown !== undefined) {
    return checkPartialCorrectionBreakdown(
      request.total,
      request.lines,
      request.partialVatBreakdown,
      request.wholeInvoice === true,
      "reopeningId" in request.authz,
    );
  }
  return request.wholeInvoice === true
    ? undefined
    : deriveVatBreakdown(request.total, request.lines);
}

/**
 * Whether `recordCorrection` would file `request` as a restatement: through the same
 * {@link restatementFor}, from the same stored invoice. A whole credit never is. It throws what
 * `recordCorrection` would throw on the way there: `sale.not_found`, a split it refuses, or
 * `sale.correction_history_unusable` or `sale.correction_breakdown_invalid` from the figures.
 */
export async function canRestateCorrection(
  tx: Transaction,
  request: RestatementRequest,
): Promise<boolean> {
  const vatBreakdown = correctionSplit(request);
  if (vatBreakdown === undefined) return false;
  const correctsSaleId = await correctionTargetFor(tx, request.correctsSaleId);
  const [invoice] = await tx
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, correctsSaleId));
  if (invoice === undefined) throw new AppError("sale.not_found", { saleId: correctsSaleId });
  const basis: RestatementBasis = {
    correctsSaleId,
    rectifiesSaleId: await latestVersionOf(tx, correctsSaleId),
    invoice,
    earlier: await earlierCorrectionsOf(tx, correctsSaleId),
  };
  const change = { totalCents: stringToCents(request.total), lines: request.lines, vatBreakdown };
  return (await restatementFor(tx, basis, change)) !== null;
}

/**
 * The restatement a correction files, or null when it files by differences. It restates when every
 * earlier correction is a restatement correcting the target itself (a correction of the invoice a
 * replacement replaced is not a version of the replacement), the invoice stays above zero after it,
 * its lines with the versions before it stay within each invoice line (`restatesWithinLines`), and
 * {@link restatementFigures} returns figures rather than null.
 */
export async function restatementFor(
  tx: Transaction,
  basis: RestatementBasis,
  change: CorrectionChange,
): Promise<Restatement | null> {
  const { correctsSaleId, earlier } = basis;
  const standsAt = earlier.corrections.reduce((sum, row) => sum + row.total, basis.invoice.total);
  const restating =
    earlier.corrections.every(
      (row) => row.restatesSaleId !== null && row.correctsSaleId === correctsSaleId,
    ) &&
    standsAt + change.totalCents > 0 &&
    restatesWithinLines(
      {
        rows: await tx
          .select()
          .from(saleLines)
          .where(eq(saleLines.saleId, correctsSaleId))
          .orderBy(saleLines.lineNo),
        vatBreakdown: basis.invoice.vatBreakdown,
      },
      earlier.corrections.map((row) => ({
        rows: earlier.lines.filter((line) => line.saleId === row.id),
        vatBreakdown: row.vatBreakdown,
      })),
      // In line order, as stored rows are read back, since order decides which rows take rounding.
      {
        rows: saleLineRows("", change.lines, { corrective: true }).sort(
          (a, b) => a.lineNo - b.lineNo,
        ),
        vatBreakdown: change.vatBreakdown,
      },
    );
  if (!restating) return null;
  return restatementFigures(tx, basis.rectifiesSaleId, basis.invoice, earlier.corrections, {
    total: centsToDecimal(change.totalCents),
    vatBreakdown: [...change.vatBreakdown],
  });
}

/**
 * The figures a restatement replaces, those of the invoice's latest version, and those it files.
 * Refused with `sale.correction_history_unusable` unless the replaced figures are the invoice's
 * own plus every correction of it, total and rate by rate, and with
 * `sale.correction_breakdown_invalid` when its split does not add up to the restated total; a
 * plain `Error` when the restated total is not above zero. Null, so the change files by
 * differences, in the cases the comment above its `return null` lists.
 */
async function restatementFigures(
  tx: Transaction,
  latest: SaleId,
  invoice: { total: number; vatBreakdown: StoredSplit },
  corrections: EarlierCorrections["corrections"],
  change: Figures,
): Promise<Restatement | null> {
  const replaced = await latestVersionFigures(tx, latest, invoice, corrections);
  const restated = restate(replaced, change);
  const restatedCents = decimalToCents(restated.total);
  if (restatedCents <= 0) {
    throw new Error("recordCorrection: a restatement must leave the invoice above zero");
  }
  const splitCents = restated.vatBreakdown.reduce(
    (sum, group) => sum + decimalToCents(group.base) + decimalToCents(group.tax),
    0,
  );
  if (splitCents !== restatedCents) {
    throw new AppError("sale.correction_breakdown_invalid", {});
  }
  const cents = restated.vatBreakdown.map((group) => ({
    base: decimalToCents(group.base),
    tax: decimalToCents(group.tax),
    rate: decimalToBasisPoints(group.rate),
  }));
  // The rest mirrors record checks a change filed by differences escapes: `MACRODATO_REQUIRED` (a
  // total of 100,000,000.00 or more, without the flag no record of ours carries) and
  // `S1_CUOTA_REPERCUTIDA_FORMULA` (VAT more than 10.00 from base times rate, compared there in
  // floating-point euros, so exactly 10.00 counts as refused here). A base or VAT below zero at a
  // rate files by differences too, as do VAT on no base and no VAT on a base whose VAT rounds to a
  // cent or more, which the record check accepts (owner, 2026-12-11: "land without substitution").
  if (
    restatedCents >= 10_000_000_000 ||
    cents.some(
      ({ base, tax, rate }) =>
        base < 0 ||
        tax < 0 ||
        (tax === 0 ? Math.abs(base * rate) >= 5_000 : base === 0) ||
        absolute(BigInt(tax) * 10_000n - BigInt(base) * BigInt(rate)) >= 10_000_000n,
    )
  ) {
    return null;
  }
  return { replaced, restated };
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}
