import type { ActingConfig } from "./acting-person.js";
import { isDeviceConfig } from "./trading-context.js";
import { handleCorrectionAlerts } from "./correction-incidents.js";
import { isReopenedIn, refuseReopenedBills } from "./reopened-party-guard.js";
import { and, asc, eq, notExists, sql } from "drizzle-orm";
import { findAdjustmentReason } from "@waitron/adjustments";
import {
  formatInvoiceNumber,
  previewCorrectionAmounts,
  readCorrectableLines,
  type CorrectableLine,
  type CorrectionPreview,
  type CorrectionSelection,
  type RecordCorrectionInput,
} from "@waitron/core";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  invoiceSeries,
  refunds,
  sales,
  saleSettlements,
  type InvoiceCorrectionAllocation,
  type Transaction,
} from "@waitron/db";
import type { CorrectionAdmission, FiscalBackend, TrustedReading } from "@waitron/fiscal";
import type { Authorization, AuthzInput } from "@waitron/identity";
import {
  addDecimal,
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  hasCode,
  isUuid,
  sumDecimals,
  type Decimal,
  type DeviceOrigin,
  type SaleId,
} from "@waitron/shared";
import { invalid, MONEY } from "./bill-allocation.js";
import {
  AS_ADMITTED,
  closableRefusal,
  correctionLeft,
  correctionSelection,
  readCorrectionLegs,
  readCorrectionLegsOf,
  readCorrectionRow,
  type CorrectionLegs,
  refuseWhileCorrectionOpen,
  type InvoiceCorrectionRow,
  waitsForRecordsCheck,
} from "./invoice-correction-legs.js";
import { linkCorrectionToCancels } from "./cancelled-lines.js";
import {
  readSentCorrective,
  readShownCorrectiveDelivery,
  storedCorrectiveDelivery,
  type CorrectiveDelivery,
  type SentCorrective,
} from "./corrective-delivery.js";
import { optionalDocument } from "./optional-document.js";
import { fingerprint } from "./parties.js";
import { pendingRefundRefusal } from "./tender-refund-balance.js";
import { returnedElsewhere } from "./closed-bill-money.js";
import type { RefundableTender } from "./tender-refund-types.js";
import { toTenderRefundView, type TenderRefundDeps } from "./tender-refunds.js";
import type { TenderRefundView } from "./tender-refund-types.js";
import { canonicaliseUuid } from "./till-session.js";
import type { CustomerRequestConfig, DeviceRequestConfig } from "./trading-context.js";
import type { OrderZoneCondition } from "./zone-access.js";
import { readSalePlaces, saleScopeInZones } from "./find-bill-transactions.js";
import type { SalePlace } from "./find-bill-types.js";
import {
  deliverPartialCorrective,
  filePartialCorrective,
  readCorrectionReceiptPrint,
  splitOf,
  type CorrectionReceiptPrint,
} from "./partial-corrective.js";
import { correctBillOfAdvance, refuseUncorrectableAdvance } from "./advance-reopening.js";
import { billOfAdvance } from "./bill-advances.js";
import { recordGivenBackOnBill } from "./booking-advance-outcome.js";
import {
  AdvanceNotStanding,
  completedRefundSales,
  correctionPaymentSales,
  correctionSelectionFor,
  creditStandingAdvances,
  readCorrectionPayments,
  withBackOut,
  type PaymentSale,
} from "./correction-payments.js";
import { issueHeldBill } from "./bill-payment-settlement.js";
import { cancelsWhatItCorrects } from "./corrective-to-zero.js";
import "./errors.js";

export interface SplitLine {
  rate: string;
  base: string;
  tax: string;
}

export interface InvoiceCorrectionAsk {
  submissionId: string;
  /** The money back, VAT included. */
  gross: Decimal;
  lineIds?: string[];
  allocation?: InvoiceCorrectionAllocation;
  reasonId: string;
  note: string | null;
  /** The split the preview answered, positive. */
  expectedSplit: SplitLine[];
  /** Where the corrective full invoice goes, as staff chose it or kept the form's (`byDefault`),
   * checked at the press; absent, the way the give-back form shows this device, worked out when the
   * correction opens. */
  delivery?: CorrectiveDelivery;
}

export interface InvoiceCorrectionView {
  id: string;
  saleId: string;
  state: "open" | "filed" | "discarded" | "closed";
  gross: string;
  moneyBack: string;
  pending: string;
  /** gross − moneyBack − pending. */
  left: string;
  /** What the provider showed returned by a refund this box has no record of, when that covers `left`. */
  returned?: string;
  reason: string;
  openedAt: string;
  correctiveSaleId: string | null;
  /** The filed corrective, when it is a full invoice's and reading it did not fail. */
  corrective?: SentCorrective;
  /** How the receipts its filing printed stand ({@link readCorrectionReceiptPrint}); absent when it
   * filed none, when each one has an email delivery that has not failed or is addressed to a named
   * customer, or when reading them failed. */
  receiptPrint?: CorrectionReceiptPrint;
  legs: TenderRefundView[];
  reopenedBill?: true;
  /** Null when a refund is pending, nothing is back, the correction has ended,
   * the advance no longer stands or its reopened bill must file both corrections together. */
  fileNow:
    | { gross: string; vatBreakdown: SplitLine[] }
    | { refusal: string; reason?: string; closable: boolean }
    | null;
}

export type InvoiceCorrectionDeps = Pick<
  TenderRefundDeps,
  "backend" | "clock" | "attendance" | "invoiceEmailAvailable"
>;

/** What filing or closing a correction needs besides, for the bill of the advance it corrects. */
export type InvoiceCorrectionEndDeps = InvoiceCorrectionDeps &
  Pick<TenderRefundDeps, "db" | "admission" | "log">;

const ZERO = decimal("0.00");

/**
 * The checks both the preview and Open run, in order, so the preview refuses what Open refuses
 * about the invoice with the same code. Answers what correcting `selection.gross` would file and
 * the money still refundable over every payment on the invoice. `reopenedAdvanceBack`, set for a
 * refund of an advance on a reopened bill, or of one being taken off, is the cents its open
 * correction has given back, which `selection.gross` counts too; 0 when it has none.
 */
export async function checkCorrectionOpenable(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Pick<DeviceRequestConfig, "nodeId">,
  reading: TrustedReading,
  saleId: SaleId,
  selection: CorrectionSelection,
  reopenedAdvanceBack?: number,
): Promise<CorrectionPreview & { moneyRefundable: Decimal }> {
  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, saleId));
  if (settled === undefined) throw new AppError("invoice_correction.not_settled", { saleId });
  if (reopenedAdvanceBack === undefined) {
    await refuseUncorrectableAdvance(tx, saleId);
    await refuseWhileCorrectionOpen(tx, saleId);
  }
  const { sales: paying, tenders: refundable } = await readCorrectionPayments(tx, saleId);
  const pending = pendingRefundRefusal(saleId, refundable);
  if (pending !== null) throw pending;
  const moneyRefundable = appliedRemainingOf(refundable);
  const preview = await previewCorrectionAmounts(
    tx,
    backend,
    saleId,
    cfg.nodeId,
    await withBackOut(tx, saleId, selection, [], paying),
    AS_ADMITTED,
  );
  const paidIn = addDecimal(moneyRefundable, centsToDecimal(reopenedAdvanceBack ?? 0));
  if (compareDecimal(paidIn, preview.gross) < 0)
    throw new AppError("invoice_correction.money_short", {
      saleId,
      moneyLeft: moneyRefundable,
      gross: preview.gross,
    });
  if ((await backend.checkIntegrity(tx, cfg.nodeId)).issues.length > 0)
    throw new AppError("invoice_correction.chain_unsound", { saleId });
  await backend.refuseUntilRecordable(tx, reading);
  return { ...preview, moneyRefundable };
}

/** Correct invoice's refusals that {@link readCorrectableNow} answers as nothing to give back rather
 * than as a wait, though some pass in time: `advance.taken_off_final_invoice` once the table's
 * bill is reopened. */
const LASTING_REFUSALS: ReadonlySet<string> = new Set([
  "invoice_correction.not_settled",
  "advance.taken_off_final_invoice",
  "sale.correction_unsupported",
]);

function refusesForGood(error: unknown): boolean {
  if (!(error instanceof AppError)) return false;
  return hasCode(error, "sale.correction_not_admitted") || LASTING_REFUSALS.has(error.code);
}

/** Whether the box's invoice records need checking, which leaves Correct invoice nothing it can
 * give back on a receipt, and makes it wait on a full invoice ({@link readCorrectableNow}). */
export async function recordsNeedChecking(
  tx: Transaction,
  backend: FiscalBackend,
  nodeId: DeviceRequestConfig["nodeId"],
): Promise<boolean> {
  return (await backend.checkIntegrity(tx, nodeId)).issues.length > 0;
}

/**
 * The payment money still on the payments a correction of invoice `saleId` pays from
 * (`readCorrectionPayments`; `refundable`, in cents) and how much of it Correct invoice could give
 * back now (`correctable`): what is left of its lines, capped by that money, or
 * 0 where it refuses the lines, for good ({@link refusesForGood}) or with a wait, and on a receipt
 * whose records need checking. Where Correct invoice waits,
 * `waiting` is why. Unlike {@link checkCorrectionOpenable}, the lines are read before the pending-refund check, so a
 * ticket Correct invoice can never take does not wait on another payment's refund; and the chain
 * and clock checks run only when `stillRefused` says the caller would refuse without them. Answers
 * the payments and the lines it read: `lines` is null where it refused them. While `paying`
 * holds an advance not yet backed out, the lines are read as a correction backing it out reads
 * them, without its deduction, since money beyond the invoice's own backs it out.
 */
export async function readCorrectableNow(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Pick<DeviceRequestConfig, "nodeId">,
  reading: TrustedReading,
  saleId: SaleId,
  stillRefused: (
    amounts: { refundable: number; correctable: number },
    fullInvoice: boolean,
  ) => boolean,
  admission?: CorrectionAdmission,
): Promise<{
  /** The payments of {@link correctionPaymentSales}, in that order. */
  tenders: (RefundableTender & { saleId: string })[];
  paying: PaymentSale[];
  lines: CorrectableLine[] | null;
  amounts: { refundable: number; correctable: number };
  waiting: AppError | null;
  /** Whether the regime's admission marks a full invoice, whose corrective is an R1; false where
   * the invoice was refused before its admission was read. */
  fullInvoice: boolean;
}> {
  const { sales: paying, tenders } = await readCorrectionPayments(tx, saleId);
  const refundable = decimalToCents(appliedRemainingOf(tenders));
  let fullInvoice = false;
  const kind = {
    ...AS_ADMITTED,
    ...(admission === undefined ? {} : { admission }),
    kindSeen: (full: boolean) => {
      fullInvoice = full;
    },
  };
  let lines: CorrectableLine[];
  try {
    const [settled] = await tx
      .select({ id: saleSettlements.id })
      .from(saleSettlements)
      .where(eq(saleSettlements.saleId, saleId));
    if (settled === undefined) throw new AppError("invoice_correction.not_settled", { saleId });
    await refuseUncorrectableAdvance(tx, saleId);
    lines = await readCorrectableLines(
      tx,
      backend,
      saleId,
      cfg.nodeId,
      kind,
      paying.some((sale) => sale.advance?.standing === true),
    );
  } catch (error) {
    const none = { refundable, correctable: 0 };
    if (refusesForGood(error))
      return { tenders, paying, lines: null, amounts: none, waiting: null, fullInvoice };
    if (error instanceof AppError)
      return { tenders, paying, lines: null, amounts: none, waiting: error, fullInvoice };
    throw error;
  }
  const left = lines.reduce((total, line) => total + decimalToCents(line.left), 0);
  const amounts = { refundable, correctable: Math.min(refundable, left) };
  const pending = pendingRefundRefusal(saleId, tenders);
  if (pending !== null)
    return {
      tenders,
      paying,
      lines,
      amounts,
      waiting: pending,
      fullInvoice,
    };
  if (!stillRefused(amounts, fullInvoice))
    return { tenders, paying, lines, amounts, waiting: null, fullInvoice };
  if (await recordsNeedChecking(tx, backend, cfg.nodeId))
    return fullInvoice
      ? {
          tenders,
          paying,
          lines,
          amounts,
          waiting: new AppError("invoice_correction.chain_unsound", { saleId }),
          fullInvoice,
        }
      : {
          tenders,
          paying,
          lines,
          amounts: { refundable, correctable: 0 },
          waiting: null,
          fullInvoice,
        };
  await backend.refuseUntilRecordable(tx, reading);
  return { tenders, paying, lines, amounts, waiting: null, fullInvoice };
}

/** What correcting `selection.gross` off the invoice would file, and the money still refundable on it. */
export async function previewInvoiceCorrection(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Pick<DeviceRequestConfig, "nodeId">,
  reading: TrustedReading,
  saleId: SaleId,
  selection: Omit<CorrectionSelection, "gross"> & { gross: string },
): Promise<CorrectionPreview & { moneyRefundable: Decimal }> {
  return checkCorrectionOpenable(tx, backend, cfg, reading, saleId, {
    ...selection,
    gross: moneyOf(selection.gross, "gross"),
  });
}

export async function openInvoiceCorrection(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  ask: InvoiceCorrectionAsk,
  actor: { personId: string; authorization: Authorization },
): Promise<{ correction: InvoiceCorrectionView; replayed: boolean }> {
  const print = fingerprint({
    gross: ask.gross,
    lineIds: ask.lineIds === undefined ? null : [...ask.lineIds].sort(),
    ...(ask.allocation === undefined ? {} : { allocation: ask.allocation }),
    reasonId: ask.reasonId,
    note: ask.note,
    expectedSplit: splitKey(ask.expectedSplit),
    ...(ask.delivery === undefined ? {} : { delivery: ask.delivery }),
  });
  const [earlier] = await tx
    .select({ id: invoiceCorrections.id, fingerprint: invoiceCorrections.fingerprint })
    .from(invoiceCorrections)
    .where(
      and(
        eq(invoiceCorrections.originalSaleId, saleId),
        eq(invoiceCorrections.submissionId, ask.submissionId),
      ),
    );
  if (earlier !== undefined) {
    if (earlier.fingerprint !== print)
      throw new AppError("submission.id_reused", { submissionId: ask.submissionId });
    return {
      correction: await readInvoiceCorrection(tx, deps.backend, cfg, earlier.id),
      replayed: true,
    };
  }
  const reason = await findAdjustmentReason(tx, ask.reasonId);
  if (reason.noteRequired && ask.note === null) throw new AppError("adjustment.note_required", {});

  const reading = deps.clock.now();
  const selection = correctionSelection(
    { lineIds: ask.lineIds ?? null, allocation: ask.allocation ?? null },
    decimalToCents(ask.gross),
  );
  const preview = await checkCorrectionOpenable(tx, deps.backend, cfg, reading, saleId, {
    ...selection,
    gross: ask.gross,
  });
  await refuseChangedSplit(tx, saleId, preview, ask.expectedSplit, preview.moneyRefundable);

  const { id } = await insertCorrection(
    tx,
    { deps, cfg, actor },
    saleId,
    ask,
    preview,
    print,
    (ask.note === null ? reason.name : `${reason.name}: ${ask.note}`).slice(0, 500),
    reading.instant.toISOString(),
  );
  return {
    correction: await readInvoiceCorrection(tx, deps.backend, cfg, id),
    replayed: false,
  };
}

/** Writes an open correction once its caller has run {@link checkCorrectionOpenable} (`preview`). */
export async function insertCorrection(
  tx: Transaction,
  caller:
    | { cfg: CustomerRequestConfig }
    | {
        deps: InvoiceCorrectionDeps;
        cfg: ActingConfig;
        actor: { personId: string; authorization: Authorization };
      },
  saleId: SaleId,
  ask: Pick<InvoiceCorrectionAsk, "submissionId" | "lineIds" | "allocation" | "delivery">,
  preview: CorrectionPreview,
  print: string,
  reason: string,
  createdAt: string,
): Promise<InvoiceCorrectionRow> {
  const actor = "actor" in caller ? caller.actor : null;
  const { cfg } = caller;
  const [row] = await tx
    .insert(invoiceCorrections)
    .values({
      originalSaleId: saleId,
      submissionId: ask.submissionId,
      fingerprint: print,
      gross: decimalToCents(preview.gross),
      lineIds: ask.lineIds ?? null,
      allocation: ask.allocation ?? null,
      delivery:
        "deps" in caller
          ? await storedCorrectiveDelivery(
              tx,
              caller.cfg,
              saleId,
              ask.delivery ??
                (preview.fullInvoice === true
                  ? await readShownCorrectiveDelivery(tx, caller.deps, caller.cfg, saleId)
                  : null),
            )
          : null,
      reason,
      requestedBy: actor?.personId ?? null,
      authorizedBy: actor?.authorization.authorizedBy ?? null,
      viaOverride: actor?.authorization.viaOverride ?? false,
      source: cfg.origin.source,
      deviceId: cfg.origin.deviceId,
      nodeId: cfg.nodeId,
      state: "open",
      createdAt,
    })
    .returning();
  return row!;
}

/** The corrective `correction` filed, as an answer shows it, marked `cancellation` when Find a bill
 * lists it as one; null when it filed none, or filed a receipt's. Read inside the caller's
 * transaction: a failed read leaves it out of the answer and never undoes the request. */
export async function readFiledCorrective(
  tx: Transaction,
  cfg: ActingConfig,
  correction: InvoiceCorrectionRow,
): Promise<SentCorrective | null> {
  const correctiveSaleId = correction.correctiveSaleId;
  if (correctiveSaleId === null) return null;
  const corrective = await optionalDocument(
    tx,
    "readSentCorrective",
    correctiveSaleId,
    async () => {
      const sent = await readSentCorrective(tx, cfg, correction, correctiveSaleId);
      return sent !== null && (await cancelsWhatItCorrects(tx, correctiveSaleId))
        ? { ...sent, cancellation: true as const }
        : sent;
    },
  );
  return corrective ?? null;
}

export async function readInvoiceCorrection(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: ActingConfig,
  correctionId: string,
): Promise<InvoiceCorrectionView> {
  const { view, row, back, pending } = await summaryOf(tx, correctionId);
  const corrective = await readFiledCorrective(tx, cfg, row);
  const receiptPrint = await readCorrectionReceiptPrint(tx, cfg, row);
  const used = view.legs.map((leg) => leg.tenderId);
  const returned = returnedElsewhere(tx, sql`paid.sale_id = ${view.saleId} or paid.id in ${used}`);
  const left = decimalToCents(decimal(view.left));
  return {
    ...view,
    ...(returned && left > 0 && left <= decimalToCents(returned) && { returned }),
    ...(corrective == null ? {} : { corrective }),
    ...(receiptPrint === undefined ? {} : { receiptPrint }),
    ...(row.state !== "open" || pending > 0 || back === 0
      ? { fileNow: null }
      : await fileNowOf(tx, backend, cfg, row, back, completedRefundSales(view.legs))),
  };
}

async function fileNowOf(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Pick<DeviceRequestConfig, "nodeId">,
  row: InvoiceCorrectionRow,
  back: number,
  refundSaleIds: readonly string[],
): Promise<Pick<InvoiceCorrectionView, "fileNow" | "reopenedBill">> {
  const advance = await billOfAdvance(tx, row.originalSaleId);
  if (advance && (await isReopenedIn(tx, null, advance.workingOrderId)))
    return { fileNow: null, reopenedBill: true };
  let selection: CorrectionSelection;
  try {
    selection = await correctionSelectionFor(tx, row, back, refundSaleIds);
  } catch (error) {
    if (error instanceof AdvanceNotStanding) return { fileNow: null };
    throw error;
  }
  return { fileNow: await fileNowFor(tx, backend, cfg, row.originalSaleId, selection) };
}

async function summaryOf(tx: Transaction, correctionId: string) {
  return summaryFrom(
    await readCorrectionRow(tx, correctionId),
    await readCorrectionLegs(tx, correctionId),
  );
}

function summaryFrom(row: InvoiceCorrectionRow, { refunds, money }: CorrectionLegs) {
  const { completed: back, pending } = money;
  const view: Omit<InvoiceCorrectionView, "fileNow"> = {
    id: row.id,
    saleId: row.originalSaleId,
    state: row.state,
    // A reopened bill's advance can have given back more than its first refund asked.
    gross: centsToDecimal(Math.max(row.gross, back + pending)),
    moneyBack: centsToDecimal(back),
    pending: centsToDecimal(pending),
    left: centsToDecimal(correctionLeft(row, money)),
    reason: row.reason,
    openedAt: row.createdAt,
    correctiveSaleId: row.correctiveSaleId,
    legs: refunds.map(toTenderRefundView),
  };
  return { view, row, back, pending };
}

/** The open corrections whose invoice `inZones` admits ({@link saleScopeInZones}), oldest first,
 * each without `fileNow`, with the number and place of the invoice it corrects: one read of the
 * corrections, then one read of their refunds per `SQL_VARIABLE_LIMIT` corrections and one of
 * their places, none when no correction is open. */
export async function listOpenInvoiceCorrections(
  tx: Transaction,
  inZones?: OrderZoneCondition,
): Promise<(Omit<InvoiceCorrectionView, "fileNow"> & { invoiceNumber: string } & SalePlace)[]> {
  const rows = await tx
    .select({ row: invoiceCorrections, code: invoiceSeries.code, number: sales.invoiceNumber })
    .from(invoiceCorrections)
    .innerJoin(sales, eq(sales.id, invoiceCorrections.originalSaleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      and(
        eq(invoiceCorrections.state, "open"),
        inZones === undefined
          ? sql`1`
          : saleScopeInZones(sql`${invoiceCorrections.originalSaleId}`, inZones),
      ),
    )
    .orderBy(asc(invoiceCorrections.createdAt), asc(invoiceCorrections.id));
  const legs = await readCorrectionLegsOf(
    tx,
    rows.map(({ row }) => row.id),
  );
  const places = await readSalePlaces(
    tx,
    rows.map(({ row }) => row.originalSaleId),
  );
  return rows.map(({ row, code, number }) => ({
    ...summaryFrom(row, legs.get(row.id)!).view,
    invoiceNumber: formatInvoiceNumber(code, number),
    ...placeOrNone(places.get(row.originalSaleId)),
  }));
}

const placeOrNone = (place: SalePlace | undefined): SalePlace =>
  place ?? { tableName: null, orderNumber: null, zoneName: null, customerName: null };

/** The connected card refunds of an invoice `inZones` admits still waiting on the card company,
 * sent or not, that no open correction lists as its leg, with the invoice's number and place;
 * oldest first. */
export async function listWaitingCardRefunds(
  tx: Transaction,
  inZones?: OrderZoneCondition,
): Promise<(TenderRefundView & { invoiceNumber: string } & SalePlace)[]> {
  const rows = await tx
    .select({ row: refunds, sale: sales.id, code: invoiceSeries.code, number: sales.invoiceNumber })
    .from(refunds)
    .innerJoin(sales, eq(sales.id, refunds.saleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      and(
        eq(refunds.state, "pending"),
        eq(refunds.method, "card"),
        eq(refunds.manual, false),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(invoiceCorrectionRefunds)
            .innerJoin(
              invoiceCorrections,
              eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
            )
            .where(
              and(
                eq(invoiceCorrectionRefunds.tenderRefundId, refunds.id),
                eq(invoiceCorrections.state, "open"),
              ),
            ),
        ),
        inZones === undefined ? sql`1` : saleScopeInZones(sql`${refunds.saleId}`, inZones),
      ),
    )
    .orderBy(asc(refunds.createdAt), asc(refunds.id));
  const places = await readSalePlaces(
    tx,
    rows.map(({ sale }) => sale),
  );
  return rows.map(({ row, sale, code, number }) => ({
    ...toTenderRefundView(row),
    invoiceNumber: formatInvoiceNumber(code, number),
    ...placeOrNone(places.get(sale)),
  }));
}

/**
 * Files the corrective of the open correction `correctionId` (an R1 in the full invoices' series
 * where the regime's admission says so, else an R5) for the money its refunds have given back,
 * after the filing checks run again, and marks the correction filed. The one place a correction's
 * corrective is filed. When its refunds took money from an advance not yet backed out
 * (`correctionSelectionFor`), every advance not yet backed out is first credited to zero
 * (`creditStandingAdvances`) in the same transaction. An R1 is sent by
 * `sendFiledCorrective`, whoever files it, the way the correction holds. An R5 goes out as
 * `deliverPartialCorrective` sends it. A printed, unpaid bill that took the corrected advance off is
 * corrected in the same transaction ({@link correctBillOfAdvance}).
 */
export async function fileCorrectionIn(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: ActingConfig | CustomerRequestConfig,
  correctionId: string,
  authz: RecordCorrectionInput["authz"],
  /** Null when filed automatically. */
  endedBy: string | null,
  /** The device of the person at a till waiting on this filing; null for a background pass. */
  askedAt: DeviceOrigin | null,
  expectedSplit?: readonly SplitLine[],
): Promise<SaleId> {
  const correction = await openCorrection(tx, correctionId);
  if (!("advanceCorrectionId" in authz)) {
    const advance = await billOfAdvance(tx, correction.originalSaleId);
    if (advance) await refuseReopenedBills(tx, [advance.workingOrderId]);
  }
  const { completed, legs } = await readSettledMoney(tx, correction);
  if (completed === 0) throw new AppError("invoice_correction.nothing_back", { correctionId });
  const saleId = correction.originalSaleId as SaleId;
  const paying = await correctionPaymentSales(tx, saleId);
  const selection = await correctionSelectionFor(
    tx,
    correction,
    completed,
    completedRefundSales(legs),
    paying,
  );
  const preview = await previewCorrectionAmounts(
    tx,
    deps.backend,
    saleId,
    cfg.nodeId,
    selection,
    AS_ADMITTED,
  );
  const fullInvoice = preview.fullInvoice === true;
  if (expectedSplit !== undefined)
    await refuseChangedSplit(tx, saleId, preview, expectedSplit, paying);
  if ((await deps.backend.checkIntegrity(tx, cfg.nodeId)).issues.length > 0)
    throw new AppError("invoice_correction.chain_unsound", { saleId });

  if (selection.backOut) {
    if (!isDeviceConfig(cfg) || correction.requestedBy === null)
      throw new AppError("origin.invalid", cfg.origin);
    await creditStandingAdvances(tx, deps, cfg, paying, authz, correction.requestedBy, askedAt);
  }
  const { saleId: correctiveSaleId, clock } = await filePartialCorrective(
    tx,
    deps,
    cfg,
    saleId,
    preview,
    authz,
  );

  const filed = await tx
    .update(invoiceCorrections)
    .set({
      state: "filed",
      correctiveSaleId,
      endedAt: clock.now().instant.toISOString(),
      endedBy,
    })
    .where(and(eq(invoiceCorrections.id, correctionId), eq(invoiceCorrections.state, "open")))
    .returning({ id: invoiceCorrections.id });
  if (filed.length !== 1)
    throw new AppError("invoice_correction.not_open", { correctionId, state: correction.state });
  await handleCorrectionAlerts(tx, correction, clock.now().instant);
  if (fullInvoice)
    await linkCorrectionToCancels(tx, saleId, legs, {
      filed: { allocations: preview.allocations, openedAt: correction.createdAt },
    });
  if (correction.requestedBy !== null)
    await recordGivenBackOnBill(tx, saleId, {
      correctiveSaleId,
      amount: completed,
      recordedBy: correction.requestedBy,
    });
  const deliveryCfg = askedAt === null ? cfg : { ...cfg, origin: askedAt };
  await deliverPartialCorrective(
    tx,
    deps,
    deliveryCfg,
    { saleId: correctiveSaleId, fullInvoice },
    {
      ...correction,
      requestedBy: correction.requestedBy ?? endedBy,
      personAsked: askedAt !== null,
    },
  );
  if (
    isDeviceConfig(deliveryCfg) &&
    correction.requestedBy !== null &&
    correction.authorizedBy !== null
  )
    await correctBillOfAdvance(tx, deps, deliveryCfg, saleId, {
      requestedBy: correction.requestedBy,
      authorizedBy: correction.authorizedBy,
    });
  return correctiveSaleId;
}

export async function fileInvoiceCorrectionNow(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: DeviceRequestConfig,
  correctionId: string,
  request: { expectedSplit: readonly SplitLine[] },
  actor: { personId: string; authz: AuthzInput },
): Promise<InvoiceCorrectionView> {
  await fileCorrectionIn(
    tx,
    deps,
    cfg,
    correctionId,
    actor.authz,
    actor.personId,
    cfg.origin,
    request.expectedSplit,
  );
  return readInvoiceCorrection(tx, deps.backend, cfg, correctionId);
}

/**
 * Ends the open correction `correctionId` without filing: discarded when nothing has gone back;
 * with money back, closed keeping its refunds only when filing it is refused for good
 * (`closableRefusal`), and otherwise refused
 * `invoice_correction.still_correctable`.
 */
export async function closeInvoiceCorrection(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: ActingConfig,
  correctionId: string,
  actor: { personId: string },
): Promise<InvoiceCorrectionView> {
  const correction = await openCorrection(tx, correctionId);
  const { completed, legs } = await readSettledMoney(tx, correction);
  let fullInvoice = false;
  if (completed > 0) {
    const filing = await previewOrRefusal(
      tx,
      deps.backend,
      cfg,
      correction.originalSaleId,
      await correctionSelectionFor(tx, correction, completed, completedRefundSales(legs)),
      (seen) => (fullInvoice = seen),
    );
    if (!("refusal" in filing) || !filing.closable)
      throw new AppError("invoice_correction.still_correctable", { correctionId });
  }
  const ended = await tx
    .update(invoiceCorrections)
    .set({
      state: completed === 0 ? "discarded" : "closed",
      endedAt: deps.clock.now().instant.toISOString(),
      endedBy: actor.personId,
    })
    .where(and(eq(invoiceCorrections.id, correctionId), eq(invoiceCorrections.state, "open")))
    .returning({ id: invoiceCorrections.id });
  if (ended.length !== 1)
    throw new AppError("invoice_correction.not_open", { correctionId, state: correction.state });
  await handleCorrectionAlerts(tx, correction, deps.clock.now().instant);
  if (fullInvoice)
    await linkCorrectionToCancels(tx, correction.originalSaleId as SaleId, legs, {
      closed: { lineIds: correction.lineIds, moneyBack: completed },
    });
  // Refused when issuing the table's invoice is refused (`clock.unconfirmed`, say); retrying once
  // that cause clears issues it.
  if (isDeviceConfig(cfg))
    await issueAdvanceBill(tx, deps, cfg, correction.originalSaleId, actor.personId);
  return readInvoiceCorrection(tx, deps.backend, cfg, correctionId);
}

/**
 * When `saleId` is an advance, issues the invoice of the bill its payment is on if that bill is
 * paid off: a payment taken while the advance's correction was open issued none, and its money
 * has already moved, so the invoice is issued as that payment's completion would have issued it
 * ({@link issueHeldBill}). A bill copied from the old box that staff have not answered stays held
 * until they answer (`answerCopiedBill`).
 * Filing needs no such step: it raises what the bill owes by the money given back.
 */
async function issueAdvanceBill(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: DeviceRequestConfig,
  saleId: string,
  operatorId: string,
): Promise<void> {
  const advance = await billOfAdvance(tx, saleId);
  if (advance === undefined) return;
  await issueHeldBill(tx, deps, cfg, advance.workingOrderId, operatorId);
}

/** The money `correction`'s refunds have given back, and its completed refunds in order; refused
 * `invoice_correction.refund_pending` while one of them is still pending. */
async function readSettledMoney(tx: Transaction, correction: InvoiceCorrectionRow) {
  const { money, refunds } = await readCorrectionLegs(tx, correction.id);
  if (money.pendingRefundId !== null)
    throw new AppError("invoice_correction.refund_pending", {
      saleId: correction.originalSaleId,
      refundId: money.pendingRefundId,
    });
  return { ...money, legs: refunds.filter((leg) => leg.state === "completed") };
}

/** The correction `correctionId`, refused unless it exists and is open. */
async function openCorrection(tx: Transaction, correctionId: string) {
  const correction = await readCorrectionRow(tx, correctionId);
  if (correction.state !== "open")
    throw new AppError("invoice_correction.not_open", { correctionId, state: correction.state });
  return correction;
}

/**
 * What filing `selection` off the sale would file, or the refusal it meets and whether Close may
 * end the correction over it (`closableRefusal`); `kindSeen` is passed to core's
 * `FullInvoiceCorrection`.
 */
export async function previewOrRefusal(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Pick<DeviceRequestConfig, "nodeId">,
  saleId: string,
  selection: CorrectionSelection,
  kindSeen?: (fullInvoice: boolean) => void,
): Promise<CorrectionPreview | { refusal: AppError; closable: boolean }> {
  try {
    return await previewCorrectionAmounts(
      tx,
      backend,
      saleId as SaleId,
      cfg.nodeId,
      selection,
      kindSeen === undefined ? AS_ADMITTED : { ...AS_ADMITTED, kindSeen },
    );
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { refusal: error, closable: closableRefusal(error) };
  }
}

async function fileNowFor(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Pick<DeviceRequestConfig, "nodeId">,
  saleId: string,
  selection: CorrectionSelection,
): Promise<InvoiceCorrectionView["fileNow"]> {
  const filing = await previewOrRefusal(tx, backend, cfg, saleId, selection);
  if ("refusal" in filing) {
    const { code, params } = filing.refusal;
    const reason = (params as { reason?: unknown }).reason;
    return {
      refusal: code,
      ...(typeof reason === "string" ? { reason } : {}),
      closable: filing.closable,
    };
  }
  if (await waitsForRecordsCheck(tx, { backend, nodeId: cfg.nodeId }, filing))
    return { refusal: "invoice_correction.chain_unsound", closable: false };
  return { gross: filing.gross, vatBreakdown: splitOf(filing) };
}

/** The money a sale's payments still hold, tips aside. */
export function appliedRemainingOf(rows: readonly { appliedRemaining: string }[]): Decimal {
  return sumDecimals([ZERO, ...rows.map((row) => decimal(row.appliedRemaining))]);
}

/**
 * Refuses `invoice_correction.split_changed`, with the fresh split and the money still refundable
 * (`refundable`, or read here from the sales the correction pays from), when `preview` splits
 * other than `expectedSplit`.
 */
async function refuseChangedSplit(
  tx: Transaction,
  saleId: SaleId,
  preview: CorrectionPreview,
  expectedSplit: readonly SplitLine[],
  refundable: Decimal | readonly PaymentSale[],
): Promise<void> {
  const split = splitOf(preview);
  if (splitKey(split) === splitKey(expectedSplit)) return;
  throw new AppError("invoice_correction.split_changed", {
    saleId,
    gross: preview.gross,
    vatBreakdown: split,
    moneyRefundable:
      typeof refundable === "string"
        ? refundable
        : appliedRemainingOf((await readCorrectionPayments(tx, saleId, refundable)).tenders),
  });
}

/** A request's id, canonical; refused by `field` unless it is one. */
export function uuidOf(value: unknown, field: string): string {
  if (typeof value !== "string" || !isUuid(value)) throw invalid(field);
  return canonicaliseUuid(value)!;
}

/** The split a request says the till showed; refused `expectedSplit` when malformed. */
export function expectedSplitOf(split: unknown): SplitLine[] {
  if (
    !Array.isArray(split) ||
    split.some(
      (line: Partial<SplitLine> | null) =>
        typeof line?.rate !== "string" ||
        !MONEY.test(line.rate) ||
        [line.base, line.tax].some(
          (value) => typeof value !== "string" || !MONEY.test(value.replace(/^-/, "")),
        ),
    )
  )
    throw invalid("expectedSplit");
  return (split as SplitLine[]).map(({ rate, base, tax }) => ({ rate, base, tax }));
}

/** The split compared by value, in rate order, whatever its order or spelling. */
function splitKey(split: readonly SplitLine[]): string {
  return split
    .map((line) => [line.rate, line.base, line.tax].map((v) => decimalToCents(decimal(v))))
    .sort((a, b) => a[0]! - b[0]!)
    .join(";");
}

/** A request's amount at money scale; refused by `field` when malformed. */
export function moneyOf(value: unknown, field: string): Decimal {
  if (typeof value !== "string" || !MONEY.test(value)) throw invalid(field);
  return centsToDecimal(decimalToCents(decimal(value)));
}
