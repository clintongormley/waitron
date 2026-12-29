import { saleLineRows } from "./sale-line-rows.js";
// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { eq } from "drizzle-orm";
import {
  allocateInvoiceNumber,
  billAdvances,
  billPayments,
  billReopenings,
  insertInChunks,
  saleLines,
  saleVoids,
  sales,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  addDecimal,
  basisPointsToDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  divideDecimal,
  localCalendarDate,
  multiplyDecimal,
  negateDecimal,
  stringToCents,
  sumDecimals,
} from "@waitron/shared";
import type { Decimal, NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type {
  FiscalBackend,
  FiscalRecordRef,
  TrustedClock,
  VatBreakdownLine,
} from "@waitron/fiscal";
import { authorize, authorizeManager, type AuthzInput } from "@waitron/identity";
import { insertSale } from "./insert-sale.js";
import { requireCorrectiveSeries } from "./corrective-series.js";
import { recordIncident } from "./incidents.js";
import type { IncidentSeverity } from "./incidents.js";
import { assertSumsTo } from "./record-sale.js";
import {
  refuseCorrectiveTarget,
  refuseCreditCorrection,
  requireFullInvoiceCorrection,
  requireWholeCreditReason,
  requireFullInvoiceOriginal,
  requireSupportedCorrection,
  requireTaxpayerDomicile,
} from "./correction-eligibility.js";
import { customerOfVersion, storedCounterparty, storedCustomerOf } from "./counterparty.js";
import { authorizeCorrectionApproval } from "./correction-approval.js";
import { authorizeAdvanceRefund, authorizeReopenedCredit } from "./correction-reopen.js";
import { authorizeReopening } from "./correction-reopening.js";
import {
  correctionTargetFor,
  earlierCorrectionsOf,
  firstOfRepeats,
  latestVersionOf,
  replacementOrSelf,
  rowsAddedBy,
} from "./correction-target.js";
import {
  storedFigures,
  restate,
  reversed,
  versionFigureColumns,
  type Figures,
} from "./restatement-figures.js";
import {
  readStored,
  refuseMovedFigures,
  withAdded,
  type StoredHistory,
} from "./correction-history.js";
import { correctionSplit, restatementFor, type Restatement } from "./correction-restatement.js";
import {
  checkDeductionReversals,
  checkPartialCorrectionHistory,
} from "./partial-correction-breakdown.js";
import type { RecordSaleLine } from "./record-sale.js";
import { authorizeWaitingCustomer, readWaitingCustomers } from "./waiting-customer.js";
import {
  linesMismatch,
  returnedCredit,
  standingCredit,
  type StandingCredit,
} from "./standing-credit.js";

const ZERO = decimal("0");

export interface RecordCorrectionInput {
  /** Where the sale came from, written to `sales.source` and `sales.device_id`. */
  origin: SaleOrigin;
  operationDescription: string;
  /**
   * The node that issues this corrective invoice and whose chain it extends. Checked against the
   * corrective series (`sale.series_wrong_node`) but deliberately NOT against the original sale's
   * node: a corrective invoice references the original only by identity (`FacturasRectificadas`),
   * from which we infer that the issuing SIF need not be the original's. AEAT's developer FAQ
   * (4-Dec-2025) allows this for the remedy and annulment records — «se [podría] generar y
   * conservar o remitir a la AEAT desde un SIF distinto al que expidió la factura original» — but
   * extending it to a corrective invoice is our reading, not the FAQ's words. The owner
   * asked for it on 26 Nov 2026 (A1614); docs/compliance/asesor-questions.md R4 puts it to the asesor.
   */
  nodeId: NodeId;
  /** Must name a `corrective` series, or with `fullInvoice` a `full_corrective` one
   * (`sale.series_wrong_purpose`); none is provisioned here. */
  seriesId: SeriesId;
  /** The earlier sale being corrected; the correction is filed against the invoice
   * `correctionTargetFor` answers. */
  correctsSaleId: SaleId;
  /**
   * The corrective invoice's own, already-signed total: negative for a reversal, which
   * `sales_total_ck` allows only because `corrects_sale_id` is set.
   */
  total: string;
  /** The already-signed delta lines (negative for a reversal). Same shape as an ordinary sale's. */
  lines: RecordSaleLine[];
  /**
   * Credits the whole invoice: the corrective's VAT breakdown is the original's stored one,
   * negated, instead of one derived from `lines`, whose per-rate tax can differ from the invoice's
   * by a cent. Refused with `sale.correction_not_whole` unless `total` is minus the original's;
   * with `sale.total_mismatch` unless the copy sums to `total`;
   * and with `sale.correction_lines_mismatch` unless, rate by rate, the lines' totals are the
   * copy's base and the gross amounts they state are its base plus tax. Its lines must also
   * reverse the invoice line for line (`sale.correction_line_not_reversed`): each names, in
   * `correctsLineId`, a different invoice line, with that line's product, minus its quantity and
   * minus its line total, and every invoice line is named. An invoice that corrections already
   * correct is credited at what it stands at instead (`standingFor`): `standingCredit`'s breakdown,
   * or `returnedCredit`'s when it closes a reopening and that answers, is stored and filed, and its
   * lines stored; it is refused with `sale.correction_not_admitted`,
   * before the number, when the regime's newest filed figures of the invoice or of a correction
   * cannot be read or differ from the stored ones.
   */
  wholeInvoice?: boolean;
  /**
   * With `wholeInvoice`, an invoice corrections already correct is credited at `standingCredit`'s
   * reading that keeps each line taking an advance off that no corrective reversed as filed. Only
   * `recordCustomerReissue` passes it; every other whole credit of an invoice that corrections already
   * correct leaves those lines out unless `standingCredit` finds they are needed.
   */
  keepDeductions?: true;
  /**
   * The exact VAT split of a partial correction, signed as filed, stored and filed in place of
   * one derived from `lines`. Each line must then state its gross, and each that names a
   * line names a different one, which it takes from; a line naming none adds a dish or takes money
   * off. Refused together with `wholeInvoice`.
   */
  partialVatBreakdown?: readonly VatBreakdownLine[];
  /**
   * Files a full invoice's corrective: it names the customer the invoice's latest version names, as
   * stored, and the business's registered address as it is now. One restating, as its bill closes, an invoice the
   * authority holds nothing of names the customer waiting there, if any, with the reason "other", on that change's approval. Refused with
   * `sale.correction_unsupported` when the invoice names nobody, is itself a correction other than a replacement, or beside
   * `wholeInvoice` with no `reason`, and with `fiscal.taxpayer_domicile_missing` when the
   * business has no registered address. Without it, an invoice naming a customer is refused with
   * `sale.correction_unsupported`. The write does not
   * itself ask the regime whether the invoice is a full invoice: the caller first runs the preview
   * or the lines read, which ask admission, in the same transaction, as the server does for
   * receipts.
   */
  fullInvoice?: true;
  /**
   * Why the corrective is issued, stored on `sales.correction_reason` and passed to the fiscal
   * backend. A whole credit of a full invoice must state it; "other" on a receipt's corrective, and
   * any other value present (`null` included), is refused with `sale.correction_unsupported`, as is
   * "other" on a full invoice's corrective other than a whole credit that files no restatement.
   * "other_if_restated" files "other" when the corrective files a restatement and "article_80"
   * otherwise, and is refused as "other" is on a receipt's corrective. Absent, "article_80".
   */
  reason?: "article_80" | "other" | "other_if_restated";
  /** Checked by `recordCorrection` itself; the authorizer is recorded on `sales.authorized_by`.
   * A till or management session must hold `sale.rectify`, or a till session's override must. An
   * `invoiceCorrectionId` files on the approval given when that correction was opened, whose
   * staff approver must still hold it (`authorizeCorrectionApproval`), with nobody signed in.
   * A customer request requires its matching refund. A `reopenedBillId` files a whole credit for the open session's person without `sale.rectify`
   * (`authorizeReopenedCredit`). A `reopeningId` files the correction closing that open reopening,
   * with nobody signed in (`authorizeReopening`). An `advanceCorrectionId` files on the
   * approval of the open correction's completed refunds of the named advance payment, whose sum is
   * exactly what it files; their authorizer needs no separate `sale.rectify` permission
   * (`authorizeAdvanceRefund`). `asFirstAuthorised`, only beside `repeats`, files for whoever
   * authorised the refused correction, or for nobody when the day close filed it so. */
  authz:
    | AuthzInput
    | { managementSessionId: string }
    | { invoiceCorrectionId: string }
    | { advanceCorrectionId: string; billPaymentId: string }
    | { reopenedBillId: string; tillSessionId: string }
    | { reopeningId: string }
    | { asFirstAuthorised: true };
  /** The correction the authority refused that this one issues again, dated now, beside its own
   * `correctsSaleId`, `reason` and `fullInvoice`, a `total` of zero and no `lines`: the refused one
   * still carries the change here. It restates the invoice as it stands, or files the change by
   * differences where no restatement can. Issued again once (`sale.replacement_not_first`). */
  repeats?: SaleId;
  clock: TrustedClock;
}

/**
 * Records a corrective invoice for a prior sale: a new record with its own number that corrects the
 * invoice (`correctsSaleId`), and tells the backend the invoice's latest version (`rectifiesSaleId`,
 * `latestVersionOf`) as the one it rectifies, or with `repeats` the refused correction. It settles nothing; a refund is a separate payments
 * action.
 *
 * It files a restatement of that latest version, the record stating the invoice's figures after
 * the change while `total`, `lines` and the stored breakdown stay the change, when every earlier
 * correction is a restatement correcting the target itself, the invoice stays above zero after it
 * (a `wholeInvoice` credit never does), its lines with the versions before it take off each
 * invoice line between nothing and its price, and each deduction line nothing or all of it
 * (`restatesWithinLines`), which is all the restated bill can print, and its figures pass the
 * record checks a restatement must (`restatementFor`); otherwise it files by differences.
 *
 * A credit as the sale to correct is refused (`sale.correction_not_admitted`, `credit`), then
 * (`sale.correction_unsupported`) a `reason` present but none of "article_80", "other" and
 * "other_if_restated", `fullInvoice` beside `wholeInvoice` with no `reason`, or "other" or
 * "other_if_restated" without `fullInvoice`. The
 * authorization gate runs after the sale and series checks, so those still report their own
 * codes, and before the number is allocated, so a correction it refuses burns no number. A target
 * that is itself a corrective, other than a replacement, is refused with
 * `sale.correction_not_admitted` (`not_simplified`) after the gate and the full-invoice checks. A
 * derived breakdown's `sale.total_mismatch` refusal comes before all three; a whole-invoice
 * credit's refusals come after the gate and `sale.correction_exceeds_total`, because they read
 * what is on the invoice, and before the number, a line value the converters refuse (overflow,
 * or not a decimal) included. A line naming, as the line it reverses, one neither on the
 * invoice being corrected nor added by an earlier correction is refused with
 * `sale.correction_line_not_on_invoice` after all of those
 * and before the number (on a whole credit of an invoice already holding corrections, with
 * `sale.correction_not_whole` instead); then a whole-invoice credit of an invoice nothing corrects yet whose
 * lines do not reverse it line for line is refused with `sale.correction_line_not_reversed`, also
 * before the number; any other correction with a line naming a deduction line that does not reverse
 * it whole, once, with `sale.correction_breakdown_invalid` (`checkDeductionReversals`). A
 * `partialVatBreakdown` is refused with `sale.correction_breakdown_invalid` first when it disagrees
 * with the correction's own total or lines, and after `sale.correction_line_not_on_invoice`, before
 * the number, with the same code when it disagrees with the invoice or the corrections already
 * recorded against it (including a replacement deduction differing from its advance, or, for a
 * booking's payment, from the part of it the reopened bill took, and, closing a
 * reopened bill, a deduction reversed and not replaced while its advance stands above zero; the day
 * close may take off less, or none, where that brings the reopened bill to exactly 0.00),
 * or with `sale.correction_history_unusable` when what is stored about them
 * cannot be checked (`checkPartialCorrectionHistory`). A partial correction's lines may name a line
 * or not; without `partialVatBreakdown` they may name the same one, but none that an earlier
 * correction added (`sale.correction_breakdown_invalid`), and with it each that names one names a
 * different line. A restatement whose earlier versions already take an invoice line past
 * its price is refused with `sale.correction_history_unusable` after all of those and before the
 * number; then one whose
 * invoice's corrections do not add up to its latest version's figures is refused with
 * `sale.correction_history_unusable`, before the number; then a restatement whose split would not
 * add up to its restated total with `sale.correction_breakdown_invalid`, also before the number;
 * then "other" on a full invoice's corrective, other than a whole credit, that would file by
 * differences with `sale.correction_unsupported`, also before the number. A failed integrity check
 * records an incident and the correction proceeds anyway.
 */
export async function recordCorrection(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCorrectionInput,
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  return recordApprovedCorrection(tx, backend, input);
}

type CorrectionAuthz = RecordCorrectionInput["authz"] | { approvedBy: string };

/** {@link recordCorrection}, which can also file on an approval its caller has already checked in
 * this transaction (`approvedBy`). Not exported from this package's index. */
export async function recordApprovedCorrection(
  tx: Transaction,
  backend: FiscalBackend,
  input: Omit<RecordCorrectionInput, "authz"> & { authz: CorrectionAuthz },
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  await refuseCreditCorrection(tx, input.correctsSaleId);
  requireWholeCreditReason(
    input.fullInvoice === true,
    input.wholeInvoice === true,
    input.reason,
    input.correctsSaleId,
  );
  const derived = correctionSplit(input);
  const partial = input.partialVatBreakdown === undefined ? undefined : derived;

  const repeated =
    input.repeats === undefined ? undefined : await firstOfRepeats(tx, input.repeats);
  // A repeat stays on the refused one's invoice, never a full invoice made from it since.
  const correctsSaleId = repeated
    ? await replacementOrSelf(tx, input.correctsSaleId)
    : await correctionTargetFor(tx, input.correctsSaleId);

  // The corrective inherits the original's `locale` and `invoiceLocales`.
  const [original] = await tx
    .select({
      locale: sales.locale,
      invoiceLocales: sales.invoiceLocales,
      ...versionFigureColumns,
      counterpartyTaxId: sales.counterpartyTaxId,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      supplyDay: sales.supplyDay,
      issuedAt: sales.issuedAt,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
    })
    .from(sales)
    .where(eq(sales.id, correctsSaleId));

  if (original === undefined) {
    throw new AppError("sale.not_found", { saleId: correctsSaleId });
  }

  const [voided] = await tx
    .select({ saleId: saleVoids.saleId })
    .from(saleVoids)
    .where(eq(saleVoids.saleId, correctsSaleId));

  if (voided !== undefined) {
    throw new AppError("sale.voided", { saleId: correctsSaleId });
  }

  const fullInvoice = input.fullInvoice === true;
  const series = await requireCorrectiveSeries(
    tx,
    input.seriesId,
    input.nodeId,
    fullInvoice ? "full_corrective" : "corrective",
  );

  let authorization: { authorizedBy: string | null; billId?: string } =
    "advanceCorrectionId" in input.authz
      ? await authorizeAdvanceRefund(tx, input.authz, correctsSaleId, input.total)
      : "reopeningId" in input.authz
        ? await authorizeReopening(tx, {
            reopeningId: input.authz.reopeningId,
            correctsSaleId,
            wholeInvoice: input.wholeInvoice === true,
          })
        : "reopenedBillId" in input.authz
          ? await authorizeReopenedCredit(tx, {
              saleId: correctsSaleId,
              reopenedBillId: input.authz.reopenedBillId,
              sessionId: input.authz.tillSessionId,
              wholeInvoice: input.wholeInvoice === true,
            })
          : "invoiceCorrectionId" in input.authz
            ? await authorizeCorrectionApproval(tx, {
                invoiceCorrectionId: input.authz.invoiceCorrectionId,
                customer: input.origin.source === "customer",
                correctsSaleId,
                total: input.total,
              })
            : "managementSessionId" in input.authz
              ? await authorizeManager(tx, {
                  managementSessionId: input.authz.managementSessionId,
                  permission: "sale.rectify",
                })
              : "asFirstAuthorised" in input.authz
                ? authorizedAtFirst(repeated)
                : "approvedBy" in input.authz
                  ? { authorizedBy: input.authz.approvedBy }
                  : await authorize(tx, {
                      sessionId: input.authz.sessionId,
                      permission: "sale.rectify",
                      override: input.authz.override,
                    });

  let taxpayerDomicile: string | null = null;
  if (fullInvoice) {
    requireFullInvoiceCorrection(original.counterpartyTaxId, correctsSaleId);
    requireFullInvoiceOriginal(original, correctsSaleId);
    taxpayerDomicile = await requireTaxpayerDomicile(tx);
  } else {
    requireSupportedCorrection(original.counterpartyTaxId, correctsSaleId);
  }
  refuseCorrectiveTarget(original);
  if (input.repeats !== undefined) await refuseRepeatedAgain(tx, input.repeats);

  // After the gate, so a session that may not correct is not told what is left on the invoice.
  // Compared, stored and filed at the cent amount the row stores, not the unrounded input.
  const totalCents = stringToCents(input.total);
  const correction = centsToDecimal(totalCents);
  const earlier = await earlierCorrectionsOf(tx, correctsSaleId);
  const standsAt = earlier.corrections.reduce((sum, row) => sum + row.total, original.total);
  const remaining = centsToDecimal(standsAt);
  if (
    compareDecimal(correction, ZERO) < 0 &&
    compareDecimal(sumDecimals([remaining, correction]), ZERO) < 0
  ) {
    throw new AppError("sale.correction_exceeds_total", {
      saleId: correctsSaleId,
      remaining,
      correction,
    });
  }

  const rectifiesSaleId = await latestVersionOf(tx, correctsSaleId);
  // A correction of the customer's details restates the invoice, so the latest version names them.
  let customer = fullInvoice ? await customerOfVersion(tx, rectifiesSaleId) : null;
  const standing =
    derived === undefined
      ? await standingFor(tx, backend, correctsSaleId, {
          stored: { sale: original, corrections: earlier.corrections, earlierLines: earlier.lines },
          latest: rectifiesSaleId,
          standsAt,
          totalCents,
          lines: input.lines,
          keepDeductions: input.keepDeductions === true,
          closesReopening: "reopeningId" in input.authz,
        })
      : null;
  const lines = standing?.lines ?? input.lines;
  const vatBreakdown =
    derived ??
    wholeInvoiceBreakdown(
      correctsSaleId,
      original,
      standing?.vatBreakdown ?? null,
      totalCents,
      lines,
    );
  // A whole-invoice credit converts its lines before a number is allocated, so a line value the
  // converters refuse (overflow, or not a decimal) is refused with nothing written; the sale's id
  // is filled in once it exists.
  const wholeLineRows =
    input.wholeInvoice === true ? saleLineRows("", lines, { corrective: true }) : undefined;

  const added = standing === null ? await rowsAddedBy(tx, earlier) : [];
  // standingCredit's lines name the invoice's own lines or ones earlier corrections added;
  // returnedCredit's name none.
  const onInvoice =
    standing === null &&
    (wholeLineRows !== undefined ||
      partial !== undefined ||
      lines.some((line) => line.correctsLineId != null))
      ? new Map(
          [
            ...(await tx
              .select({
                id: saleLines.id,
                quantity: saleLines.quantity,
                lineTotal: saleLines.lineTotal,
                productId: saleLines.productId,
                vatRate: saleLines.vatRate,
                unitPrice: saleLines.unitPrice,
                lineGross: saleLines.lineGross,
                advanceRole: saleLines.advanceRole,
                deductsSaleId: saleLines.deductsSaleId,
              })
              .from(saleLines)
              .where(eq(saleLines.saleId, correctsSaleId))
              .orderBy(saleLines.lineNo)),
            ...added,
          ].map((row) => [row.id, row]),
        )
      : undefined;
  if (onInvoice !== undefined) {
    for (const line of lines) {
      if (line.correctsLineId != null && !onInvoice.has(line.correctsLineId)) {
        throw new AppError("sale.correction_line_not_on_invoice", {
          saleId: correctsSaleId,
          lineNo: line.lineNo,
          correctsLineId: line.correctsLineId,
        });
      }
      // Only a checked split caps what is taken off a row an earlier correction added.
      if (partial === undefined && added.some((row) => row.id === line.correctsLineId)) {
        throw new AppError("sale.correction_breakdown_invalid", {});
      }
    }
    if (wholeLineRows !== undefined) {
      assertReversesLineForLine(correctsSaleId, wholeLineRows, onInvoice);
    } else {
      checkDeductionReversals(lines, onInvoice, earlier.lines);
    }
  }
  const ownAdvances = await advancesOfReopened(tx, input.authz);
  if (partial !== undefined) {
    const closesReopening = "reopeningId" in input.authz;
    // As the preview reads them, the rows corrections added are the invoice's, not those corrections'.
    // A close keeps added dishes as theirs: counted as the invoice's, a close after others that took more VAT
    // or base at a rate than it holds would be refused.
    const charged = closesReopening
      ? added.filter((row) => row.advanceRole === "deduction")
      : added;
    const chargedIds = new Set(charged.map((row) => row.id));
    checkPartialCorrectionHistory(
      input.lines,
      partial,
      {
        invoiceBreakdown: withAdded(original.vatBreakdown, charged),
        // Read above whenever a split is supplied.
        invoiceLines: onInvoice!,
        earlierBreakdowns: [
          ...earlier.corrections.map((row) => row.vatBreakdown),
          charged.map((row) => ({
            rate: basisPointsToDecimal(row.vatRate),
            base: centsToDecimal(-row.lineTotal),
            tax: centsToDecimal(row.lineTotal - row.lineGross!),
          })),
        ],
        earlierLines: earlier.lines.filter((line) => !chargedIds.has(line.id)),
      },
      { closesReopening, billAdvances: new Set(ownAdvances.keys()) },
    );
  }

  const replaces = (line: RecordSaleLine) =>
    line.advanceRole === "deduction" && line.correctsLineId == null;
  const replaced = new Set(lines.filter(replaces).map((line) => line.deductsSaleId));
  // The day close may take off less of an advance than it stands at, or none, only where the reopened
  // bill then comes to exactly nothing: the guest's extra stays on the advance's own receipt.
  const toNothing =
    input.origin.source === "business_day_close" &&
    "reopeningId" in input.authz &&
    standsAt + totalCents === 0;
  for (const line of lines) {
    // A partial correction closing a reopened bill otherwise stops taking an advance off only once
    // that advance stands at nothing.
    const dropped =
      partial !== undefined &&
      "reopeningId" in input.authz &&
      line.advanceRole === "deduction" &&
      !replaced.has(line.deductsSaleId);
    if (!dropped && !replaces(line)) continue;
    if (!partial || !line.deductsSaleId)
      throw new AppError("sale.correction_breakdown_invalid", {});
    // A correction by differences matches the corrected advance's filed figures. Pricing
    // the remaining gross afresh can move a cent between base and VAT.
    const { sale, corrections } = await readStored(
      tx,
      await correctionTargetFor(tx, line.deductsSaleId as SaleId),
    );
    const standing = corrections.reduce(
      (sum, row) => restate(sum, storedFigures(row)),
      storedFigures(sale),
    );
    if (dropped) {
      if (toNothing || compareDecimal(standing.total, ZERO) === 0) continue;
      throw new AppError("sale.correction_breakdown_invalid", {});
    }
    const [group] = standing.vatBreakdown;
    const gross = -stringToCents(line.lineGross!);
    const stands = decimalToCents(standing.total);
    const holds = Math.min(stands, ownAdvances.get(line.deductsSaleId) ?? stands);
    // Part of a receipt has no filed split of its own.
    const base = gross === stands ? group!.base : baseOf(gross, line.vatRate);
    if (
      standing.vatBreakdown.length !== 1 ||
      compareDecimal(group!.rate, decimal(line.vatRate)) !== 0 ||
      decimalToCents(base) !== -stringToCents(line.lineTotal) ||
      (gross !== holds && !(toNothing && gross > 0 && gross < holds))
    )
      throw new AppError("sale.correction_breakdown_invalid", {});
  }

  const change = repeated && storedFigures(repeated);
  // A receipt since made a full invoice stands at nothing, so its refused change files alone.
  const filesAlone = repeated && (await correctionTargetFor(tx, correctsSaleId)) !== correctsSaleId;
  const restated = filesAlone
    ? null
    : await restatementFor(
        tx,
        { correctsSaleId, rectifiesSaleId, invoice: original, earlier },
        { totalCents, lines: input.lines, vatBreakdown },
      );
  const restatement =
    (change && restated ? replacingWithout(change, restated) : restated) ?? undefined;
  const { billId } = authorization;
  const asked =
    billId && fullInvoice && restatement
      ? (await readWaitingCustomers(tx, [billId])).get(billId)?.customer
      : undefined;
  const waiting =
    asked && (await backend.authorityHolds?.(tx, correctsSaleId, input.nodeId)) === "nothing";
  if (billId && waiting) {
    const { address, ...counterparty } = asked;
    const theirs = { billId, target: correctsSaleId, counterparty, address };
    authorization = await authorizeWaitingCustomer(tx, theirs);
    customer = storedCustomerOf(counterparty, address);
  }
  const reason =
    waiting || input.reason === "other_if_restated"
      ? restatement === undefined
        ? "article_80"
        : "other"
      : (input.reason ?? "article_80");
  // An R4 for part of a full invoice is filed only by substitution, never by differences.
  if (
    fullInvoice &&
    reason === "other" &&
    input.wholeInvoice !== true &&
    !restatement &&
    !repeated
  ) {
    throw new AppError("sale.correction_unsupported", { saleId: correctsSaleId });
  }

  const verification = await backend.checkIntegrity(tx, input.nodeId);
  const pending: Array<{ error: AppError; severity: IncidentSeverity }> = [];
  if (verification.issues.length > 0) {
    pending.push({
      error: new AppError("chain.verification_failed", {
        deviceId: input.origin.deviceId,
        issues: verification.issues.map((issue) => ({
          issueCode: issue.code,
          recordId: issue.recordId ?? null,
          issueParams: issue.params,
        })),
      }),
      severity: "error",
    });
  }

  // One clock reading, so the corrective sale and its fiscal record carry the same timestamp.
  const now = input.clock.now();

  if (now.warning) {
    pending.push({ error: now.warning, severity: "warning" });
  }

  const operationDay =
    original.supplyDay ??
    localCalendarDate(new Date(original.issuedAt), original.issuedOffsetMinutes);
  const supplyDay =
    operationDay < localCalendarDate(now.instant, now.offsetMinutes) ? operationDay : null;

  const invoiceNumber = await allocateInvoiceNumber(tx, input.seriesId);

  // No settlement and no tenders: the refund is a separate action.
  const saleId = await insertSale(tx, {
    source: input.origin.source,
    deviceId: input.origin.deviceId,
    nodeId: input.nodeId,
    seriesId: input.seriesId,
    vatBreakdown,
    invoiceNumber,
    issuedAt: now.instant.toISOString(),
    issuedOffsetMinutes: now.offsetMinutes,
    total: totalCents,
    locale: original.locale,
    invoiceLocales: original.invoiceLocales,
    fiscalBackend: backend.id,
    fiscalState: "recorded",
    correctsSaleId,
    repeatsSaleId: input.repeats,
    correctionReason: reason,
    ...(restatement !== undefined && {
      restatesSaleId: rectifiesSaleId,
      restatedTotal: decimalToCents(restatement.restated.total),
      restatedVatBreakdown: restatement.restated.vatBreakdown,
    }),
    supplyDay,
    ...(customer !== null && { ...customer, taxpayerDomicile }),
    // Written at insert: `sales` is append-only, so the authorizer cannot be added later.
    authorizedBy: authorization.authorizedBy,
  });

  // On this same transaction, attached to the corrective sale.
  for (const incident of pending) {
    await recordIncident(tx, {
      origin: input.origin,
      saleId,
      detectedAt: now.instant,
      ...incident,
    });
  }

  await insertInChunks(
    tx,
    saleLines,
    wholeLineRows?.map((row) => ({ ...row, saleId })) ??
      saleLineRows(saleId, input.lines, { corrective: true }),
  );

  const descriptionOfOperation = input.operationDescription;
  const named = {
    correctsSaleId,
    reason,
    rectifiesSaleId: input.repeats ?? rectifiesSaleId,
    ...(input.repeats !== undefined && { repeats: input.repeats }),
    ...(supplyDay !== null && { operationDate: supplyDay }),
  };

  const fiscal = await backend.recordCorrection(
    tx,
    {
      origin: input.origin,
      nodeId: input.nodeId,
      saleId,
      seriesId: input.seriesId,
      seriesCode: series.code,
      invoiceNumber,
      issuedAt: now.instant,
      offsetMinutes: now.offsetMinutes,
      descriptionOfOperation,
      total: change?.total ?? correction,
      vatBreakdown: change?.vatBreakdown ?? vatBreakdown,
      counterparty: customer && storedCounterparty(customer),
    },
    restatement ? { ...named, restatement, ...(waiting && { customerChange: true }) } : named,
  );

  return { saleId, fiscal };
}

/** The advances whose payments are on the bill whose reopening the correction closes: Reopen bill
 * moves the payment to the new bill, not the advance's row. Each with the most, in cents, the bill
 * may take off for it, null for all its receipt stands at: a booking's payment kept under Keep the
 * difference put only its `applied` on the bill. */
async function advancesOfReopened(
  tx: Transaction,
  authz: CorrectionAuthz,
): Promise<Map<string, number | null>> {
  if (!("reopeningId" in authz)) return new Map();
  const rows = await tx
    .select({
      id: billAdvances.advanceSaleId,
      method: billPayments.method,
      applied: billPayments.applied,
    })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .innerJoin(billReopenings, eq(billReopenings.workingOrderId, billPayments.workingOrderId))
    .where(eq(billReopenings.id, authz.reopeningId));
  return new Map(
    rows.map(({ id, method, applied }) => [id, method === "booking_advance" ? applied : null]),
  );
}

/** The base of `gross` cents at `rate`, as `splitGross` in `@waitron/menu`, which this package
 * cannot import, gives it. */
function baseOf(gross: number, rate: string): Decimal {
  const hundred = decimal("100");
  return divideDecimal(
    multiplyDecimal(centsToDecimal(gross), hundred),
    addDecimal(hundred, decimal(rate)),
    2,
  );
}

/** Nobody, only for a correction the day close filed. */
function authorizedAtFirst(first: { authorizedBy: string | null; source: string } | undefined) {
  if (first === undefined || (first.authorizedBy === null && first.source !== "business_day_close"))
    throw new AppError("authorization.not_permitted", { permission: "sale.rectify" });
  return { authorizedBy: first.authorizedBy };
}

async function refuseRepeatedAgain(tx: Transaction, saleId: SaleId): Promise<void> {
  const [again] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.repeatsSaleId, saleId));
  if (again !== undefined) throw new AppError("sale.replacement_not_first", { saleId });
}

/** `restated` as replacing the invoice without `change`; null when that is below zero at a rate. */
function replacingWithout(change: Figures, { restated }: Restatement): Restatement | null {
  const replaced = restate(restated, reversed(change));
  const belowZero = replaced.vatBreakdown.some(
    ({ base, tax }) => compareDecimal(base, ZERO) < 0 || compareDecimal(tax, ZERO) < 0,
  );
  return belowZero ? null : { replaced, restated };
}

/**
 * Refuses a whole-invoice credit unless each of its lines names a different invoice line and is
 * that line reversed, and every invoice line is named. Compared at the scales the rows store, so
 * a quantity or amount the converters round to the target's is accepted. Every named line is
 * already known to be on the invoice.
 */
function assertReversesLineForLine(
  saleId: SaleId,
  credit: readonly {
    lineNo: number;
    correctsLineId: string | null;
    productId: string | null;
    quantity: number;
    lineTotal: number;
  }[],
  invoice: ReadonlyMap<string, { quantity: number; lineTotal: number; productId: string | null }>,
): void {
  const refuse = (
    reason: "names_no_line" | "names_line_twice" | "not_exact_reversal" | "leaves_line_unnamed",
    lineNo: number | null,
    correctsLineId: string | null,
  ) =>
    new AppError("sale.correction_line_not_reversed", { saleId, reason, lineNo, correctsLineId });
  const named = new Set<string>();
  for (const line of credit) {
    if (line.correctsLineId === null) {
      throw refuse("names_no_line", line.lineNo, null);
    }
    if (named.has(line.correctsLineId)) {
      throw refuse("names_line_twice", line.lineNo, line.correctsLineId);
    }
    named.add(line.correctsLineId);
    const target = invoice.get(line.correctsLineId)!;
    if (
      line.productId !== target.productId ||
      line.quantity !== -target.quantity ||
      line.lineTotal !== -target.lineTotal
    ) {
      throw refuse("not_exact_reversal", line.lineNo, line.correctsLineId);
    }
  }
  for (const id of invoice.keys()) {
    if (!named.has(id)) {
      throw refuse("leaves_line_unnamed", null, id);
    }
  }
}

/**
 * `standingCredit`'s answer for an invoice holding corrections, whose lines are stored in place of
 * the caller's; null for an invoice nothing corrects yet. Refused with
 * `sale.correction_not_whole` unless the credit's total is minus what the invoice stands at
 * (`standsAt`, in cents) and that is not zero, unless it closes a reopening and `returnedCredit`
 * answers in place of `standingCredit`; then as `standingCredit` refuses; then as
 * `refuseMovedFigures` refuses filed figures that moved from the stored ones; then with
 * `sale.correction_not_whole` unless its lines match that answer's in the fields compared below.
 */
async function standingFor(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  read: {
    stored: StoredHistory;
    latest: SaleId;
    standsAt: number;
    totalCents: number;
    lines: readonly RecordSaleLine[];
    keepDeductions: boolean;
    closesReopening: boolean;
  },
): Promise<StandingCredit | null> {
  const { stored, standsAt, totalCents } = read;
  const correctionCount = stored.corrections.length;
  if (correctionCount === 0) return null;
  const notWhole = () =>
    new AppError("sale.correction_not_whole", {
      saleId,
      invoiceTotal: centsToDecimal(stored.sale.total),
      correctionCount,
      correction: centsToDecimal(totalCents),
    });
  const returned = read.closesReopening ? await returnedCredit(tx, saleId, stored) : null;
  // Two boxes' corrections can come to nothing in all and not at each rate.
  if (totalCents !== -standsAt || (standsAt === 0 && returned === null)) throw notWhole();
  const standing =
    returned ??
    (await standingCredit(
      tx,
      saleId,
      { stored, latest: read.latest },
      { keepDeductions: read.keepDeductions },
    ));
  await refuseMovedFigures(tx, backend, [stored.sale, ...stored.corrections]);
  const facts = (rows: readonly RecordSaleLine[]) =>
    saleLineRows("", rows, { corrective: true })
      .map((row) =>
        JSON.stringify([
          row.correctsLineId,
          row.productId,
          row.vatRate,
          row.quantity,
          row.lineTotal,
          row.lineGross,
          row.setMenuPart ?? null,
        ]),
      )
      .sort()
      .join("\n");
  if (facts(read.lines) !== facts(standing.lines)) throw notWhole();
  return standing;
}

/**
 * The breakdown of a credit of the whole invoice: the original's stored one negated, or for an
 * invoice holding corrections `standing`, `standingCredit`'s. For an uncorrected invoice, refused
 * unless the credit is minus the invoice's total; then refused unless the breakdown sums to the
 * credit and the lines carry it (`linesMismatch`), so the record agrees with its own total and with
 * the lines stored beside it.
 */
function wholeInvoiceBreakdown(
  saleId: SaleId,
  original: { total: number; vatBreakdown: { rate: string; base: string; tax: string }[] },
  standing: VatBreakdownLine[] | null,
  totalCents: number,
  lines: readonly RecordSaleLine[],
): VatBreakdownLine[] {
  const correction = centsToDecimal(totalCents);
  if (standing === null && totalCents !== -original.total) {
    throw new AppError("sale.correction_not_whole", {
      saleId,
      invoiceTotal: centsToDecimal(original.total),
      correctionCount: 0,
      correction,
    });
  }
  const breakdown =
    standing ??
    original.vatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: negateDecimal(decimal(group.base)),
      tax: negateDecimal(decimal(group.tax)),
    }));
  assertSumsTo(breakdown, correction);
  const mismatch = linesMismatch(lines, breakdown);
  if (mismatch) throw new AppError("sale.correction_lines_mismatch", { saleId, ...mismatch });
  return breakdown;
}
