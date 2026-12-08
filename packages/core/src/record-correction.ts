import { saleLineRows } from "./sale-line-rows.js";
// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { eq } from "drizzle-orm";
import { insertInChunks, allocateInvoiceNumber, saleLines, saleVoids, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  localCalendarDate,
  negateDecimal,
  stringToCents,
  sumDecimals,
} from "@waitron/shared";
import type { Decimal, NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type {
  Counterparty,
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
import { assertSumsTo, atCents, deriveVatBreakdown } from "./record-sale.js";
import {
  refuseCorrectiveTarget,
  refuseCreditCorrection,
  requireFullInvoiceCorrection,
  requireWholeCreditReason,
  requireFullInvoiceOriginal,
  requireSupportedCorrection,
  requireTaxpayerDomicile,
} from "./correction-eligibility.js";
import {
  checkedCustomer,
  customerOfVersion,
  sameStoredCustomer,
  storedCounterparty,
  type StoredCustomer,
} from "./counterparty.js";
import { sameCustomer } from "@waitron/country-packs";
import { authorizeCorrectionApproval } from "./correction-approval.js";
import { authorizeReopenedCredit } from "./correction-reopen.js";
import {
  correctionTargetFor,
  earlierCorrectionsOf,
  latestVersionOf,
  type EarlierCorrections,
} from "./correction-target.js";
import {
  latestVersionFigures,
  restate,
  versionFigureColumns,
  type Figures,
  type StoredSplit,
} from "./restatement-figures.js";
import { refuseMovedFigures, type StoredHistory } from "./correction-history.js";
import { restatesWithinLines } from "./restatement-lines.js";
import {
  checkPartialCorrectionBreakdown,
  checkDeductionReversals,
  checkPartialCorrectionHistory,
} from "./partial-correction-breakdown.js";
import type { RecordSaleLine } from "./record-sale.js";
import { standingCredit, type StandingCredit } from "./standing-credit.js";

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
   * `correctionTargetFor` answers, whose lines `correctsLineId` then names. */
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
   * correct is credited at what it stands at instead (`standingFor`): `standingCredit`'s breakdown
   * is stored and filed, and its lines stored; it is refused with `sale.correction_not_admitted`,
   * before the number, when the regime's newest filed figures of the invoice or of a correction
   * cannot be read or differ from the stored ones.
   */
  wholeInvoice?: boolean;
  /**
   * The exact VAT split of a partial correction, signed as filed, stored and filed in place of
   * one derived from `lines`. Each line must then name a different invoice line it takes from and
   * state its gross. Refused together with `wholeInvoice`.
   */
  partialVatBreakdown?: readonly VatBreakdownLine[];
  /**
   * Files a full invoice's corrective: it names the customer the invoice's latest version names, as
   * stored, and the business's registered address as it is now. Refused with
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
   * With `fullInvoice`, the customer as corrected, at `recipientAddress`: stored and filed in place
   * of the latest version's, with the change marked to the regime unless they store exactly as the
   * latest version does. Refused with `sale.correction_unsupported` without `fullInvoice` or when
   * the corrective would not restate the invoice, and with `sale.customer_different` unless
   * `sameCustomer` with the latest version's.
   */
  counterparty?: Counterparty;
  recipientAddress?: string;
  /** With `counterparty`: a corrective that would not restate the invoice is filed by differences
   * naming the latest version's customer instead of being refused. */
  counterpartyIfRestating?: true;
  /**
   * Why the corrective is issued, stored on `sales.correction_reason` and passed to the fiscal
   * backend. A whole credit of a full invoice must state it; "other" on anything else, and any other value present (`null` included), is refused
   * with `sale.correction_unsupported`. Absent, "article_80".
   */
  reason?: "article_80" | "other";
  /** Checked by `recordCorrection` itself; the authorizer is recorded on `sales.authorized_by`.
   * A till or management session must hold `sale.rectify`, or a till session's override must. An
   * `invoiceCorrectionId` files on the approval given when that correction was opened, whose
   * approver must still hold it (`authorizeCorrectionApproval`), with nobody signed in. A
   * `reopenedBillId` files a whole credit for the open session's person without `sale.rectify`
   * (`authorizeReopenedCredit`). */
  authz:
    | AuthzInput
    | { managementSessionId: string }
    | { invoiceCorrectionId: string }
    | { reopenedBillId: string; tillSessionId: string };
  clock: TrustedClock;
}

/**
 * Records a corrective invoice for a prior sale: a new record with its own number that corrects the
 * invoice (`correctsSaleId`), and tells the backend the invoice's latest version (`rectifiesSaleId`,
 * `latestVersionOf`) as the one it rectifies. It settles nothing; a refund is a separate payments
 * action.
 *
 * It files a restatement of that latest version, the record stating the invoice's figures after
 * the change while `total`, `lines` and the stored breakdown stay the change, when every earlier
 * correction is a restatement correcting the target itself, the invoice stays above zero after it
 * (a `wholeInvoice` credit never does), its lines with the versions before it take off each
 * invoice line between nothing and its price, and each deduction line nothing or all of it
 * (`restatesWithinLines`), which is all the restated bill can print, every restated rate is one the
 * invoice was sold at, and the record check would not refuse the restated figures it would accept
 * filed by differences (`restatementFigures`); otherwise it files by differences.
 *
 * A credit as the sale to correct is refused (`sale.correction_not_admitted`, `credit`), then
 * a `reason` present but neither "article_80" nor "other", `fullInvoice` beside `wholeInvoice` with no
 * `reason`, or "other" on anything else. The
 * authorization gate runs after the sale and series checks, so those still report their own
 * codes, and before the number is allocated, so a correction it refuses burns no number. A target
 * that is itself a corrective, other than a replacement, is refused with
 * `sale.correction_not_admitted` (`not_simplified`) after the gate and the full-invoice checks. A
 * derived breakdown's `sale.total_mismatch` refusal comes before all three; a whole-invoice
 * credit's refusals come after the gate and `sale.correction_exceeds_total`, because they read
 * what is on the invoice, and before the number, a line value the converters refuse (overflow,
 * or not a decimal) included. A line naming, as the line it reverses, one that is not on the
 * invoice being corrected is refused with `sale.correction_line_not_on_invoice` after all of those
 * and before the number (on a whole credit of an invoice already holding corrections, with
 * `sale.correction_not_whole` instead); then a whole-invoice credit of an invoice nothing corrects yet whose
 * lines do not reverse it line for line is refused with `sale.correction_line_not_reversed`, also
 * before the number; any other correction with a line naming a deduction line that does not reverse
 * it whole, once, with `sale.correction_breakdown_invalid` (`checkDeductionReversals`). A
 * `partialVatBreakdown` is refused with `sale.correction_breakdown_invalid` first when it disagrees
 * with the correction's own total or lines, and after `sale.correction_line_not_on_invoice`, before
 * the number, with the same code when it disagrees with the invoice or the corrections already
 * recorded against it, or with `sale.correction_history_unusable` when what is stored about them
 * cannot be checked (`checkPartialCorrectionHistory`). Without `partialVatBreakdown`, a partial
 * correction's lines may name a line or not, and may name the same one; with it, each names a
 * different invoice line. A restatement whose earlier versions already take an invoice line past
 * its price is refused with `sale.correction_history_unusable` after all of those and before the
 * number; then one whose
 * invoice's corrections do not add up to its latest version's figures is refused with
 * `sale.correction_history_unusable`, before the number; then a restatement whose split would not
 * add up to its restated total with `sale.correction_breakdown_invalid`, also before the number. A failed integrity check records an incident and the correction proceeds
 * anyway.
 */
export async function recordCorrection(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCorrectionInput,
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  await refuseCreditCorrection(tx, input.correctsSaleId);
  requireWholeCreditReason(
    input.fullInvoice === true,
    input.wholeInvoice === true,
    input.reason,
    input.correctsSaleId,
  );
  const reason = input.reason === undefined ? "article_80" : input.reason;
  const partial =
    input.partialVatBreakdown === undefined
      ? undefined
      : checkPartialCorrectionBreakdown(
          input.total,
          input.lines,
          input.partialVatBreakdown,
          input.wholeInvoice === true,
        );
  const derived =
    partial ??
    (input.wholeInvoice === true ? undefined : deriveVatBreakdown(input.total, input.lines));

  const correctsSaleId = await correctionTargetFor(tx, input.correctsSaleId);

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
  if (input.counterparty !== undefined && !fullInvoice) {
    throw new AppError("sale.correction_unsupported", { saleId: correctsSaleId });
  }
  const series = await requireCorrectiveSeries(
    tx,
    input.seriesId,
    input.nodeId,
    fullInvoice ? "full_corrective" : "corrective",
  );

  const authorization =
    "reopenedBillId" in input.authz
      ? await authorizeReopenedCredit(tx, {
          saleId: correctsSaleId,
          reopenedBillId: input.authz.reopenedBillId,
          sessionId: input.authz.tillSessionId,
          wholeInvoice: input.wholeInvoice === true,
        })
      : "invoiceCorrectionId" in input.authz
        ? await authorizeCorrectionApproval(tx, {
            invoiceCorrectionId: input.authz.invoiceCorrectionId,
            correctsSaleId,
            total: input.total,
          })
        : "managementSessionId" in input.authz
          ? await authorizeManager(tx, {
              managementSessionId: input.authz.managementSessionId,
              permission: "sale.rectify",
            })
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
  const latestCustomer = fullInvoice ? await customerOfVersion(tx, rectifiesSaleId) : null;
  const corrected =
    input.counterparty === undefined
      ? null
      : correctedCustomer(backend, correctsSaleId, latestCustomer!, {
          given: input.counterparty,
          address: input.recipientAddress,
        });
  const standing =
    derived === undefined
      ? await standingFor(tx, backend, correctsSaleId, {
          stored: { sale: original, corrections: earlier.corrections, earlierLines: earlier.lines },
          latest: rectifiesSaleId,
          standsAt,
          totalCents,
          lines: input.lines,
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

  // standingCredit's lines name the invoice's own lines.
  const onInvoice =
    standing === null &&
    (wholeLineRows !== undefined || lines.some((line) => line.correctsLineId != null))
      ? new Map(
          (
            await tx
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
              .orderBy(saleLines.lineNo)
          ).map((row) => [row.id, row]),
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
    }
    if (wholeLineRows !== undefined) {
      assertReversesLineForLine(correctsSaleId, wholeLineRows, onInvoice);
    } else {
      checkDeductionReversals(lines, onInvoice, earlier.lines);
    }
  }
  if (partial !== undefined) {
    checkPartialCorrectionHistory(input.lines, partial, {
      invoiceBreakdown: original.vatBreakdown,
      // Read above: every line of a checked split names an invoice line.
      invoiceLines: onInvoice!,
      earlierBreakdowns: earlier.corrections.map((row) => row.vatBreakdown),
      earlierLines: earlier.lines,
    });
  }

  const restatement = await restatementOf(
    tx,
    { target: correctsSaleId, invoice: original, earlier, standsAt, latest: rectifiesSaleId },
    { totalCents, lines: input.lines, vatBreakdown },
  );

  // Filed by differences, the corrective could not carry the corrected customer.
  if (corrected !== null && restatement === undefined && input.counterpartyIfRestating !== true) {
    throw new AppError("sale.correction_unsupported", { saleId: correctsSaleId });
  }
  const changed =
    corrected !== null &&
    restatement !== undefined &&
    !sameStoredCustomer(corrected, latestCustomer!)
      ? corrected
      : null;
  const customer = changed ?? latestCustomer;
  const counterparty = customer === null ? null : storedCounterparty(customer);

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

  let supplyDay: string | null = null;
  if (restatement !== undefined) {
    const operationDay =
      original.supplyDay ??
      localCalendarDate(new Date(original.issuedAt), original.issuedOffsetMinutes);
    if (operationDay < localCalendarDate(now.instant, now.offsetMinutes)) supplyDay = operationDay;
  }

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
    correctionReason: reason,
    ...(restatement !== undefined && {
      restatesSaleId: rectifiesSaleId,
      restatedTotal: decimalToCents(restatement.restated.total),
      restatedVatBreakdown: restatement.restated.vatBreakdown,
      supplyDay,
    }),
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
      total: correction,
      vatBreakdown,
      counterparty,
    },
    restatement === undefined
      ? { correctsSaleId, reason, rectifiesSaleId }
      : {
          correctsSaleId,
          reason,
          rectifiesSaleId,
          restatement,
          ...(changed !== null && { customerChange: true as const }),
          ...(supplyDay !== null && { operationDate: supplyDay }),
        },
  );

  return { saleId, fiscal };
}

/** What a correction is checked against to decide whether it restates the invoice `target`. */
interface RestatementBasis {
  target: SaleId;
  invoice: { total: number; vatBreakdown: StoredSplit };
  earlier: EarlierCorrections;
  /** What the invoice stands at after `earlier`, in cents. */
  standsAt: number;
  /** The invoice's latest version. */
  latest: SaleId;
}

/**
 * The figures a correction of `change` restates the invoice to, or undefined when it files by
 * differences: the one decision {@link recordCorrection} files by and {@link correctionRestates}
 * answers.
 */
async function restatementOf(
  tx: Transaction,
  { target, invoice, earlier, standsAt, latest }: RestatementBasis,
  change: {
    totalCents: number;
    lines: readonly RecordSaleLine[];
    vatBreakdown: VatBreakdownLine[];
  },
): Promise<{ replaced: Figures; restated: Figures } | undefined> {
  // A correction of the invoice a replacement replaced is not a version of the replacement, which
  // files the invoice's first figures: a correction of the replacement then files by differences.
  const restating =
    earlier.corrections.every(
      (row) => row.restatesSaleId !== null && row.correctsSaleId === target,
    ) &&
    standsAt + change.totalCents > 0 &&
    restatesWithinLines(
      {
        rows: await tx
          .select()
          .from(saleLines)
          .where(eq(saleLines.saleId, target))
          .orderBy(saleLines.lineNo),
        vatBreakdown: invoice.vatBreakdown,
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
  if (!restating) return undefined;
  return (
    (await restatementFigures(tx, latest, invoice, earlier.corrections, {
      total: centsToDecimal(change.totalCents),
      vatBreakdown: change.vatBreakdown,
    })) ?? undefined
  );
}

/**
 * Whether {@link recordCorrection}, given `change` without `wholeInvoice`, would file a
 * restatement of the invoice rather than a correction by differences, as the invoice and its
 * corrections stand now. Refused as `recordCorrection` refuses a split that disagrees with the
 * change, an unknown sale, or a history it cannot read.
 */
export async function correctionRestates(
  tx: Transaction,
  change: Pick<RecordCorrectionInput, "correctsSaleId" | "total" | "lines" | "partialVatBreakdown">,
): Promise<boolean> {
  const vatBreakdown =
    change.partialVatBreakdown === undefined
      ? deriveVatBreakdown(change.total, change.lines)
      : checkPartialCorrectionBreakdown(
          change.total,
          change.lines,
          change.partialVatBreakdown,
          false,
        );
  const target = await correctionTargetFor(tx, change.correctsSaleId);
  const [invoice] = await tx.select(versionFigureColumns).from(sales).where(eq(sales.id, target));
  if (invoice === undefined) throw new AppError("sale.not_found", { saleId: target });
  const earlier = await earlierCorrectionsOf(tx, target);
  const standsAt = earlier.corrections.reduce((sum, row) => sum + row.total, invoice.total);
  const restatement = await restatementOf(
    tx,
    { target, invoice, earlier, standsAt, latest: await latestVersionOf(tx, target) },
    { totalCents: stringToCents(change.total), lines: change.lines, vatBreakdown },
  );
  return restatement !== undefined;
}

/** `given` at `address`, checked as a correction of `latest`'s details, as the corrective stores it. */
function correctedCustomer(
  backend: FiscalBackend,
  saleId: SaleId,
  latest: StoredCustomer,
  { given, address }: { given: Counterparty; address: string | undefined },
): StoredCustomer {
  const { counterparty, customer } = checkedCustomer(backend, given, address);
  const named = storedCounterparty(latest);
  if (named === null || !sameCustomer(named, counterparty)) {
    throw new AppError("sale.customer_different", { saleId });
  }
  return customer;
}

/**
 * The figures a restatement replaces, those of the invoice's latest version, and those it files.
 * Refused with `sale.correction_history_unusable` unless the replaced figures are the invoice's
 * own plus every correction of it, total and rate by rate, and with
 * `sale.correction_breakdown_invalid` when its split does not add up to the restated total; a
 * plain `Error` when the restated total is not above zero. Null when the record check would refuse
 * the restatement where it would pass the change filed by differences, and when a restated rate
 * is not one `invoice` was sold at.
 */
async function restatementFigures(
  tx: Transaction,
  latest: SaleId,
  invoice: { total: number; vatBreakdown: StoredSplit },
  corrections: EarlierCorrections["corrections"],
  change: Figures,
): Promise<{ replaced: Figures; restated: Figures } | null> {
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
  // A restatement states only rates the receipt was sold at; a change at another files by
  // differences.
  const sold = new Set(
    invoice.vatBreakdown.map((group) => decimalToBasisPoints(decimal(group.rate))),
  );
  // The rest mirrors record checks a change filed by differences escapes: `MACRODATO_REQUIRED` (a
  // total of 100,000,000.00 or more, without the flag no record of ours carries),
  // `S1_CUOTA_REPERCUTIDA_SIGN` (VAT on no base, base and VAT of opposite signs, or no VAT on a
  // base whose VAT rounds to a cent or more) and `S1_CUOTA_REPERCUTIDA_FORMULA` (VAT
  // more than 10.00 from base times rate, compared there in floating-point euros, so exactly 10.00
  // counts as refused here). A base or VAT below zero at a rate files by differences too.
  if (
    restatedCents >= 10_000_000_000 ||
    cents.some(
      ({ base, tax, rate }) =>
        !sold.has(rate) ||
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
 * (`standsAt`, in cents) and that is not zero; then as `standingCredit` refuses; then as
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
  if (totalCents !== -standsAt || standsAt === 0) throw notWhole();
  const standing = await standingCredit(tx, saleId, { stored, latest: read.latest });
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
 * credit and the lines carry its bases and, where they state one, its gross, so the record agrees
 * with its own total and with the lines stored beside it. A line stating no gross counts as none
 * at its rate; a rate where no line states one is not compared, so an invoice whose lines were
 * written without one can still be credited.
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
      throw new AppError("sale.correction_lines_mismatch", {
        saleId,
        rate,
        linesBase,
        breakdownBase,
        linesGross,
        breakdownGross,
      });
    }
  }
  return breakdown;
}
