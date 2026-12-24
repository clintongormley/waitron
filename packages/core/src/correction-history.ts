import { eq } from "drizzle-orm";
import { saleLines, sales, type Transaction } from "@waitron/db";
import type { CorrectionAdmission, FiledFigures, FiscalBackend } from "@waitron/fiscal";
import {
  AppError,
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  rawCentsToDecimal,
  thousandthsToDecimal,
  type Decimal,
  type NodeId,
  type SaleId,
} from "@waitron/shared";
import {
  allocateCorrectionAmounts,
  type CorrectionAmountAllocation,
  type CorrectionAmountHistory,
  type CorrectionAmountPreview,
  type CorrectionSelection,
  remainingLines,
} from "./correction-allocation.js";
import {
  refuseCreditCorrection,
  requireFullInvoiceCorrection,
  requireSupportedCorrection,
  requireTaxpayerDomicile,
} from "./correction-eligibility.js";
import {
  correctionTargetFor,
  earlierCorrectionsOf,
  rowsAddedBy,
  type EarlierCorrections,
} from "./correction-target.js";
import { deductionsTaken, type EarlierRowCents, type TakenCents } from "./deductions-taken.js";
import type { RecordSaleLine } from "./record-sale.js";
import {
  filedVersionOf,
  sameFigures,
  storedFigures,
  versionFigureColumns,
  type StoredSplit,
  type VersionFigures,
} from "./restatement-figures.js";
import { storedLineFacts } from "./sale-line-rows.js";
import "./errors.js";

type InvoiceLine = typeof saleLines.$inferSelect;

export type CorrectionPreview = CorrectionAmountPreview &
  Omit<Extract<CorrectionAdmission, { eligible: true }>, "eligible"> & {
    /** The dishes' money only: the reversal rows in `lines` are left out. */
    vatBreakdown: CorrectionAmountPreview["vatBreakdown"];
    lines: RecordSaleLine[];
    /** The correction's total as filed: minus `gross`, plus each deduction line it reverses. */
    total: Decimal;
  };

/** Asks for a full invoice's corrective, which only a caller that files one may do; with
 * `"as_admitted"`, for whichever kind the regime's admission says the invoice takes. */
export interface FullInvoiceCorrection {
  fullInvoice?: true | "as_admitted";
  /** Told whether it is a full invoice's correction once the admission is read, before any refusal
   * of it: a refusal Correct invoice waits out carries no kind. */
  kindSeen?: (fullInvoice: boolean) => void;
  /** The regime's admission of this invoice's correction, as {@link readCorrectionAdmission} read
   * it earlier in the same transaction; read again when absent. */
  admission?: CorrectionAdmission;
}

/**
 * What a correction of `selection.gross` from the invoice `saleId`, issued by `issuingNodeId`, would
 * file, as the lines and split `recordCorrection` takes, read from the invoice a correction is filed
 * against (`correctionTargetFor`), as `recordCorrection` files it. Refused with
 * `sale.correction_not_admitted` when its regime does not admit a correction of it, or the
 * regime's newest filed figures of it or of an earlier correction cannot be read or differ from the
 * stored ones (a restatement's restated ones); refused with
 * `sale.correction_unsupported`, as `recordCorrection` is, when the invoice names a customer.
 * With `fullInvoice: true`, or `"as_admitted"` where the admission marks a full invoice, it is a
 * full invoice's correction instead: refused with
 * `sale.correction_unsupported` unless the invoice names a customer and the regime's admission
 * says it is a full invoice, and with `fiscal.taxpayer_domicile_missing` when the business has no
 * registered address. The answer carries `fullInvoice` when it is a full invoice's correction.
 */
export async function previewCorrectionAmounts(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  issuingNodeId: NodeId,
  selection: CorrectionSelection,
  kind: FullInvoiceCorrection = {},
): Promise<CorrectionPreview> {
  const { admission, full, history, invoiceLines, partsTaken, standingDeductions } =
    await admittedHistory(tx, backend, saleId, issuingNodeId, kind, selection.backOut === true);
  if (selection.backOut && standingDeductions.length === 0) {
    throw new AppError("sale.correction_scope_invalid", { reason: "nothing_to_reverse" });
  }
  const preview = allocateCorrectionAmounts(history, selection);
  const dishes = correctionLinesFor(invoiceLines, preview.allocations, partsTaken);
  const reversals = selection.backOut
    ? standingDeductions.map((line, index) => reversalOf(line, dishes.length + index + 1))
    : [];
  return {
    ...preview,
    original: admission.original,
    lines: [...dishes, ...reversals],
    total: centsToDecimal(
      reversals.reduce(
        (sum, line) => sum + decimalToCents(decimal(line.lineGross!)),
        -decimalToCents(preview.gross),
      ),
    ),
    ...(full && { fullInvoice: true as const }),
  };
}

export interface CorrectableLine {
  id: string;
  descriptions: Record<string, string>;
  rate: Decimal;
  gross: Decimal;
  left: Decimal;
  /** Money recorded on earlier corrective lines. Advance deductions also reduce `left`. */
  credited?: Decimal;
}

/** The invoice's lines, then those earlier corrections added, with what is left to correct of each,
 * refused as
 * `previewCorrectionAmounts` refuses the invoice; with `backOut`, as a correction backing its
 * advances out reads them (`CorrectionSelection.backOut`). */
export async function readCorrectableLines(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  issuingNodeId: NodeId,
  kind: FullInvoiceCorrection = {},
  backOut = false,
): Promise<CorrectableLine[]> {
  const { history, invoiceLines, earlierLines } = await admittedHistory(
    tx,
    backend,
    saleId,
    issuingNodeId,
    kind,
    backOut,
  );
  const left = new Map(remainingLines(history).map((line) => [line.id, line.gross]));
  const byId = new Map(invoiceLines.map((line) => [line.id, line]));
  const creditById = new Map<string, number>();
  for (const line of earlierLines) {
    const id = line.correctsLineId!;
    creditById.set(id, (creditById.get(id) ?? 0) - line.lineGross!);
  }
  return history.lines.map((line) => {
    const credit = creditById.get(line.id) ?? 0;
    return {
      id: line.id,
      descriptions: byId.get(line.id)!.descriptions,
      rate: line.rate,
      gross: line.gross,
      left: left.get(line.id)!,
      ...(credit > 0 ? { credited: centsToDecimal(credit) } : {}),
    };
  });
}

/** {@link readCorrectionAdmission} read from `saleId`, the invoice a correction is filed against. */
export async function readTargetAdmission(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  issuingNodeId: NodeId,
): Promise<CorrectionAdmission> {
  return backend.correctionAdmissionFor
    ? backend.correctionAdmissionFor(tx, saleId, issuingNodeId)
    : { eligible: false, reason: "unsupported" };
}

const isFullInvoiceCorrection = (kind: FullInvoiceCorrection, admission: CorrectionAdmission) =>
  kind.fullInvoice === true ||
  (kind.fullInvoice === "as_admitted" && admission.fullInvoice === true);

/** The regime's admission of a correction of the invoice `saleId`, read from the invoice a
 * correction is filed against (`correctionTargetFor`). */
export async function readCorrectionAdmission(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  issuingNodeId: NodeId,
): Promise<CorrectionAdmission> {
  return readTargetAdmission(tx, backend, await correctionTargetFor(tx, saleId), issuingNodeId);
}

/** Whether a correction of the invoice `saleId` asked for as `kind` is a full invoice's, as
 * {@link previewCorrectionAmounts} decides it, reading the regime's admission alone: none of the
 * preview's refusals is checked. */
export async function admittedAsFullInvoice(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  issuingNodeId: NodeId,
  kind: FullInvoiceCorrection,
): Promise<boolean> {
  return isFullInvoiceCorrection(
    kind,
    kind.admission ?? (await readCorrectionAdmission(tx, backend, saleId, issuingNodeId)),
  );
}

/** Whether the invoice a correction of `saleId` is filed against (`correctionTargetFor`) names a
 * customer. A cheap pre-check of {@link admittedAsFullInvoice}: an invoice that names no customer
 * cannot be a full invoice's correction (`requireFullInvoiceCorrection`). */
export async function correctionTargetNamesACustomer(
  tx: Transaction,
  saleId: SaleId,
): Promise<boolean> {
  return targetNamesACustomer(tx, await correctionTargetFor(tx, saleId));
}

/** {@link correctionTargetNamesACustomer} read from `target`, the invoice a correction is filed
 * against. */
export async function targetNamesACustomer(tx: Transaction, target: SaleId): Promise<boolean> {
  const [row] = await tx
    .select({ taxId: sales.counterpartyTaxId })
    .from(sales)
    .where(eq(sales.id, target));
  return row?.taxId != null;
}

async function admittedHistory(
  tx: Transaction,
  backend: FiscalBackend,
  invoiceId: SaleId,
  issuingNodeId: NodeId,
  kind: FullInvoiceCorrection,
  backOut = false,
) {
  await refuseCreditCorrection(tx, invoiceId);
  const saleId = await correctionTargetFor(tx, invoiceId);
  const admission =
    kind.admission ?? (await readTargetAdmission(tx, backend, saleId, issuingNodeId));
  const full = isFullInvoiceCorrection(kind, admission);
  kind.kindSeen?.(full);
  if (admission.fullInvoice && !full) {
    throw new AppError("sale.correction_not_admitted", { reason: "not_simplified" });
  }
  if (!admission.eligible) {
    throw new AppError("sale.correction_not_admitted", { reason: admission.reason });
  }
  const stored = await readStored(tx, saleId);
  if (full) {
    requireFullInvoiceCorrection(
      admission.fullInvoice === true ? stored.sale.counterpartyTaxId : null,
      saleId,
    );
    await requireTaxpayerDomicile(tx);
  } else {
    requireSupportedCorrection(stored.sale.counterpartyTaxId, saleId);
  }
  await refuseMovedFigures(tx, backend, [stored.sale, ...stored.corrections]);
  return {
    admission,
    full,
    ...(await readCorrectionHistorySources(tx, saleId, stored, backOut)),
  };
}

/**
 * What a paid invoice holds and what every earlier correction of it took, whatever that
 * correction's filing state, for `allocateCorrectionAmounts`. Refused with
 * `sale.correction_history_unusable` when what is stored cannot be read as amounts: the sale is
 * itself a correction other than a replacement, a line has no stored gross, an earlier correction's line names no invoice
 * line and adds none (`rowsAddedBy`), an earlier correction's lines disagree with its own stored
 * split, which the writer would later check a new split against, or an earlier correction's line names a deduction line
 * without reversing it whole or after another has. A line of 0.00, base 0.00, at a rate that
 * split leaves out agrees with it.
 */
export async function readCorrectionAmountHistory(
  tx: Transaction,
  saleId: SaleId,
): Promise<CorrectionAmountHistory> {
  return (await readCorrectionHistorySources(tx, saleId)).history;
}

/** What {@link readStored} reads. */
export interface StoredHistory {
  sale: VersionFigures & Pick<typeof sales.$inferSelect, "counterpartyTaxId">;
  corrections: EarlierCorrections["corrections"];
  earlierLines: EarlierCorrections["lines"];
}

/** The invoice's and its earlier corrections' stored figures and lines (`earlierCorrectionsOf`);
 * refused when the sale is unknown or is itself a correction other than a replacement. */
export async function readStored(tx: Transaction, saleId: SaleId): Promise<StoredHistory> {
  const [sale] = await tx
    .select({
      ...versionFigureColumns,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      counterpartyTaxId: sales.counterpartyTaxId,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (sale === undefined) throw new AppError("sale.not_found", { saleId });
  if (sale.correctsSaleId !== null && !sale.replacesOriginal) unusable();
  const { corrections, lines } = await earlierCorrectionsOf(tx, saleId);
  return { sale, corrections, earlierLines: lines };
}

/**
 * Refuses unless the regime reads each sale's newest filed figures and they equal the stored
 * ones (a restatement's restated ones): the same total, and at each rate, the same base and VAT.
 */
export async function refuseMovedFigures(
  tx: Transaction,
  backend: FiscalBackend,
  stored: readonly VersionFigures[],
): Promise<void> {
  const ids = stored.map((sale) => sale.id as SaleId);
  const filed = backend.filedFiguresFor ? await backend.filedFiguresFor(tx, ids) : new Map();
  for (const sale of stored) {
    // A repeat by differences files the refused correction's change, which only that one's row stores.
    if (sale.repeatsSaleId !== null && sale.restatedTotal === null) continue;
    const figures: FiledFigures | undefined = filed.get(sale.id as SaleId);
    if (figures === undefined || !figures.readable) {
      throw new AppError("sale.correction_not_admitted", { reason: "filed_figures_unreadable" });
    }
    if (!sameFigures(storedFigures(filedVersionOf(sale)), figures.newest)) {
      throw new AppError("sale.correction_not_admitted", { reason: "filed_figures_changed" });
    }
  }
}

/**
 * {@link readCorrectionAmountHistory}'s history, refused as it is, with what it was read from: the
 * invoice's stored lines, then those its earlier corrections added, numbered on from its own; its
 * and its earlier corrections' stored figures; and, by invoice line, the cents those corrections took off a divided set menu's part. `taken` holds the pieces of
 * `history.consumed` that its deduction lines took off the meal. `stored`, when given, is what
 * `readStored` read of `saleId` in this transaction. A deduction line an earlier correction reversed
 * takes nothing; with `backOut`, neither does any other, and those are `standingDeductions`.
 */
export async function readCorrectionHistorySources(
  tx: Transaction,
  saleId: SaleId,
  stored?: StoredHistory,
  backOut = false,
): Promise<{
  history: CorrectionAmountHistory;
  invoiceLines: InvoiceLine[];
  earlierLines: Pick<InvoiceLine, "correctsLineId" | "lineGross">[];
  partsTaken: Map<string, number>;
  figures: VersionFigures[];
  taken: CorrectionAmountHistory["consumed"];
  standingDeductions: InvoiceLine[];
}> {
  const { sale, corrections, earlierLines } = stored ?? (await readStored(tx, saleId));

  const own = await tx
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  const added = await rowsAddedBy(tx, { corrections, lines: earlierLines });
  const lastLineNo = own.at(-1)?.lineNo ?? 0;
  const lines = [
    ...own,
    ...added.map((line, index) => ({ ...line, lineNo: lastLineNo + index + 1 })),
  ];
  if ([...lines, ...earlierLines].some((line) => line.lineGross === null)) unusable();
  const takings = earlierLines.filter((line) => line.correctsLineId !== null);
  if (earlierLines.length - takings.length !== added.length) unusable();
  for (const correction of corrections) {
    const groups = new Map<number, { base: number; gross: number; money: boolean }>();
    for (const line of earlierLines.filter((entry) => entry.saleId === correction.id)) {
      const group = groups.get(line.vatRate) ?? { base: 0, gross: 0, money: false };
      groups.set(line.vatRate, {
        base: group.base + line.lineTotal,
        gross: group.gross + line.lineGross!,
        money: group.money || line.lineTotal !== 0 || line.lineGross !== 0,
      });
    }
    for (const stored of correction.vatBreakdown) {
      const rate = decimalToBasisPoints(decimal(stored.rate));
      const base = decimalToCents(decimal(stored.base));
      const group = groups.get(rate);
      if (
        group === undefined ||
        group.base !== base ||
        group.gross !== base + decimalToCents(decimal(stored.tax))
      ) {
        unusable();
      }
      groups.delete(rate);
    }
    // A whole credit of a full invoice made from a receipt copies a line given back on the receipt
    // at 0.00, at a rate it files no group for.
    if ([...groups.values()].some((group) => group.money)) unusable();
  }

  const meal = lines.filter((line) => line.advanceRole !== "deduction");
  const deductions = lines.filter((line) => line.advanceRole === "deduction");
  const reversesDeduction = (line: { correctsLineId: string | null }) =>
    deductions.some((deduction) => deduction.id === line.correctsLineId);
  for (const deduction of deductions) {
    const reversals = earlierLines.filter((line) => line.correctsLineId === deduction.id);
    if (reversals.length > 1) unusable();
    const [reversal] = reversals;
    if (
      reversal !== undefined &&
      (reversal.vatRate !== deduction.vatRate ||
        reversal.quantity !== -deduction.quantity ||
        reversal.lineTotal !== -deduction.lineTotal ||
        reversal.lineGross !== -deduction.lineGross!)
    ) {
      unusable();
    }
  }
  const standingDeductions = deductions.filter(
    (deduction) => !earlierLines.some((line) => line.correctsLineId === deduction.id),
  );
  const { vatBreakdown, taken: deducted } = mealView(
    withAdded(sale.vatBreakdown, added),
    meal,
    deductions,
    backOut ? [] : standingDeductions,
    takings,
  );
  const taken = deducted.map((piece) => ({
    saleLineId: piece.saleLineId,
    rate: basisPointsToDecimal(piece.rate),
    gross: centsToDecimal(piece.gross),
    base: centsToDecimal(piece.base),
    tax: centsToDecimal(piece.gross - piece.base),
  }));
  const history: CorrectionAmountHistory = {
    lines: meal.map((line) => ({
      id: line.id,
      lineNo: line.lineNo,
      rate: basisPointsToDecimal(line.vatRate),
      gross: centsToDecimal(line.lineGross!),
      base: centsToDecimal(line.lineTotal),
      menu: centsToDecimal(line.listGross ?? line.lineGross!),
    })),
    vatBreakdown,
    consumed: [
      ...taken,
      ...takings
        .filter((line) => !reversesDeduction(line))
        .map((line) => ({
          saleLineId: line.correctsLineId!,
          rate: basisPointsToDecimal(line.vatRate),
          gross: centsToDecimal(-line.lineGross!),
          base: centsToDecimal(-line.lineTotal),
          tax: centsToDecimal(line.lineTotal - line.lineGross!),
        })),
    ],
  };
  const partsTaken = new Map<string, number>();
  for (const line of takings) {
    if (line.setMenuPart === null) continue;
    const id = line.correctsLineId!;
    partsTaken.set(id, (partsTaken.get(id) ?? 0) - line.setMenuPart);
  }
  return {
    history,
    invoiceLines: lines,
    earlierLines: takings,
    partsTaken,
    figures: [sale, ...corrections],
    taken,
    standingDeductions,
  };
}

/** The split `stored` with the rows corrections added counted at their rates, once each. A group at
 * 0.00 stays: an advance can cover a rate whole whose dishes the split must still hold. Shared by
 * the calculator's history and the correction writer's check, which must agree. */
export function withAdded(stored: StoredSplit, added: readonly InvoiceLine[]): StoredSplit {
  if (added.length === 0) return stored;
  const rateOf = (group: StoredSplit[number]) => decimalToBasisPoints(decimal(group.rate));
  const newRates = new Set(added.map((line) => line.vatRate));
  for (const group of stored) newRates.delete(rateOf(group));
  const nothing = [...newRates].map((rate) => ({
    rate: basisPointsToDecimal(rate),
    base: "0.00",
    tax: "0.00",
  }));
  return [...stored, ...nothing].map((group, index, groups) => {
    const rate = rateOf(group);
    const first = groups.findIndex((other) => rateOf(other) === rate) === index;
    const atRate = first ? added.filter((line) => line.vatRate === rate) : [];
    const base = atRate.reduce((sum, line) => sum + line.lineTotal, 0);
    const tax = atRate.reduce((sum, line) => sum + line.lineGross! - line.lineTotal, 0);
    return {
      rate: group.rate,
      base: centsToDecimal(decimalToCents(decimal(group.base)) + base),
      tax: centsToDecimal(decimalToCents(decimal(group.tax)) + tax),
    };
  });
}

/**
 * The invoice as the allocator reads it: an invoice that takes advances off holds its meal, at
 * each rate its stored split plus what its deduction lines take off, and each deduction is
 * something already taken from what `earlier` left of the meal (`deductionsTaken`) when it is one of
 * `taking`. A rate only a deduction line holds drops out, and must then net to nothing. An invoice
 * with no deduction line reads as stored.
 */
function mealView(
  stored: StoredSplit,
  meal: readonly InvoiceLine[],
  deductions: readonly InvoiceLine[],
  taking: readonly InvoiceLine[],
  earlier: readonly EarlierRowCents[],
): { vatBreakdown: CorrectionAmountHistory["vatBreakdown"]; taken: TakenCents[] } {
  if (deductions.length === 0) {
    return {
      vatBreakdown: stored.map((group) => ({
        rate: decimal(group.rate),
        base: decimal(group.base),
        tax: decimal(group.tax),
      })),
      taken: [],
    };
  }
  const vatBreakdown: CorrectionAmountHistory["vatBreakdown"] = [];
  for (const group of stored) {
    const rate = decimalToBasisPoints(decimal(group.rate));
    const atRate = deductions.filter((line) => line.vatRate === rate);
    const base =
      decimalToCents(decimal(group.base)) - atRate.reduce((sum, line) => sum + line.lineTotal, 0);
    const tax =
      decimalToCents(decimal(group.tax)) -
      atRate.reduce((sum, line) => sum + line.lineGross! - line.lineTotal, 0);
    if (!meal.some((line) => line.vatRate === rate)) {
      if (base !== 0 || tax !== 0) unusable();
      continue;
    }
    vatBreakdown.push({
      rate: decimal(group.rate),
      base: rawCentsToDecimal(String(base)),
      tax: rawCentsToDecimal(String(tax)),
    });
  }
  const taken = deductionsTaken(
    meal.map((line) => ({
      id: line.id,
      rate: line.vatRate,
      base: line.lineTotal,
      gross: line.lineGross!,
    })),
    taking.map((line) => ({
      rate: line.vatRate,
      base: line.lineTotal,
      gross: line.lineGross!,
    })),
    earlier,
  );
  return { vatBreakdown, taken };
}

/** The deduction line `line` reversed whole: its own figures negated. */
function reversalOf(line: InvoiceLine, lineNo: number): RecordSaleLine {
  return {
    ...storedLineFacts(line),
    lineNo,
    quantity: thousandthsToDecimal(-line.quantity),
    lineTotal: centsToDecimal(-line.lineTotal),
    lineGross: centsToDecimal(-line.lineGross!),
    listGross: null,
    parentLineNo: null,
    correctsLineId: line.id,
    setMenuPart: null,
  } satisfies Required<RecordSaleLine>;
}

/**
 * The lines of a correction taking `allocations` from the invoice whose stored lines are
 * `invoiceLines`, in allocation order. The quantity is the invoice line's, negated: an amount
 * correction's quantity is the scope shown, never units returned. The list gross is a line amount,
 * not a frozen fact, so it is left out; an extra points at its dish only when the dish is corrected
 * too. An amount taken off a divided set menu's dish comes off what earlier corrections left of
 * its part (`partsTaken`, cents by invoice line) first, then off its sold amount.
 */
export function correctionLinesFor(
  invoiceLines: readonly InvoiceLine[],
  allocations: readonly CorrectionAmountAllocation[],
  partsTaken: ReadonlyMap<string, number> = new Map(),
): RecordSaleLine[] {
  const byId = new Map(invoiceLines.map((line) => [line.id, line]));
  const lineNoOf = new Map(
    allocations.map((allocation, index) => [allocation.saleLineId, index + 1]),
  );
  return allocations.map((allocation, index) => {
    const line = byId.get(allocation.saleLineId)!;
    const taken = decimalToCents(allocation.gross);
    const partLeft =
      line.setMenuPart !== null && line.setMenuPart > 0
        ? line.setMenuPart - (partsTaken.get(line.id) ?? 0)
        : 0;
    return {
      ...storedLineFacts(line),
      lineNo: index + 1,
      quantity: thousandthsToDecimal(-line.quantity),
      lineTotal: centsToDecimal(-decimalToCents(allocation.base)),
      lineGross: centsToDecimal(-taken),
      listGross: null,
      parentLineNo: line.parentLineId === null ? null : (lineNoOf.get(line.parentLineId) ?? null),
      correctsLineId: line.id,
      setMenuPart: partLeft > 0 ? centsToDecimal(-Math.min(taken, partLeft)) : null,
    } satisfies Required<RecordSaleLine>;
  });
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
