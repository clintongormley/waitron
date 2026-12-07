// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import {
  invoiceCorrections,
  refunds,
  saleLines,
  saleReissues,
  saleSettlements,
  saleVoids,
  sales,
  tenders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  negateDecimal,
  saleId as brandSaleId,
} from "@waitron/shared";
import type { NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type { Counterparty, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { refuseCreditCorrection } from "./correction-eligibility.js";
import { readCorrectionAdmission } from "./correction-history.js";
import { correctionTargetFor } from "./correction-target.js";
import { receiptStandingAndLines } from "./receipt-standing.js";
import { recordCorrection } from "./record-correction.js";
import { writeSale } from "./record-sale.js";
import type { RecordSaleLine, SaleReceiptFacts } from "./record-sale.js";
import type { ReissueRefusal } from "./record-reissue.js";
import { standingCredit, type StandingCredit } from "./standing-credit.js";

export interface RecordCustomerReissueInput {
  origin: SaleOrigin;
  nodeId: NodeId;
  /** The full invoice to move, or its replacement; a link's original answers its new invoice. */
  originalSaleId: SaleId;
  counterparty: Counterparty;
  recipientAddress: string;
  /** The node's live `full` series, which numbers the new invoice. */
  fullSeriesId: SeriesId;
  /** The node's live `full_corrective` series, which numbers the credit. */
  correctiveSeriesId: SeriesId;
  authz: AuthzInput;
  /** Read once; both documents carry that one reading. */
  clock: TrustedClock;
  operatorId: string;
  locale: string;
  invoiceLocales: string[];
  operationDescription: string;
}

interface AdmittedMove {
  originalId: SaleId;
  target: SaleId;
  credit: StandingCredit;
  lines: RecordSaleLine[];
  operationDay: string;
  facts: SaleReceiptFacts | undefined;
}

/**
 * Moves a paid full invoice to another customer: an R4 credit to zero of what the invoice still
 * stands at, naming its customer; a full invoice to `counterparty` for the same lines and amount,
 * carrying the original's day of operation; and the `sale_reissues` row linking the three. Neither
 * document moves money: the original keeps its payments. Refused, with nothing written, as
 * {@link previewCustomerReissue} refuses.
 */
export async function recordCustomerReissue(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCustomerReissueInput,
): Promise<{ creditSaleId: SaleId; invoiceSaleId: SaleId }> {
  const admitted = await admitCustomerReissue(tx, backend, input.originalSaleId, input.nodeId);
  const clock = oneReadingOf(input.clock);
  const credit = await recordCorrection(tx, backend, {
    origin: input.origin,
    operationDescription: input.operationDescription,
    nodeId: input.nodeId,
    seriesId: input.correctiveSeriesId,
    correctsSaleId: admitted.target,
    total: admitted.credit.total,
    lines: admitted.credit.lines,
    wholeInvoice: true,
    fullInvoice: true,
    reason: "other",
    authz: input.authz,
    clock,
  });
  // The new invoice repeats the credit as stored, so the two cancel to the cent.
  const [stored] = await tx
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, credit.saleId));
  const invoice = await writeSale(tx, backend, {
    origin: input.origin,
    operationDescription: input.operationDescription,
    nodeId: input.nodeId,
    seriesId: input.fullSeriesId,
    counterparty: input.counterparty,
    recipientAddress: input.recipientAddress,
    locale: input.locale,
    invoiceLocales: input.invoiceLocales,
    total: centsToDecimal(-stored!.total),
    vatBreakdown: stored!.vatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: negateDecimal(decimal(group.base)),
      tax: negateDecimal(decimal(group.tax)),
    })),
    lines: admitted.lines,
    clock,
    settlement: { kind: "deferred" },
    operatorId: input.operatorId,
    operationDate: admitted.operationDay,
    ...(admitted.facts === undefined ? {} : { receipt: admitted.facts }),
  });
  await tx.insert(saleReissues).values({
    originalSaleId: admitted.originalId,
    creditSaleId: credit.saleId,
    invoiceSaleId: invoice.saleId,
  });
  return { creditSaleId: credit.saleId, invoiceSaleId: invoice.saleId };
}

/** The refusal {@link recordCustomerReissue} would give `saleId`, with nothing written; none when
 * it would move it. */
export async function previewCustomerReissue(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  nodeId: NodeId,
): Promise<void> {
  await admitCustomerReissue(tx, backend, saleId, nodeId);
}

/** `source` read now, answering that reading at every later `now()`. */
function oneReadingOf(source: TrustedClock): TrustedClock {
  const reading = source.now();
  const instant = reading.instant.getTime();
  return {
    now: () => ({ ...reading, instant: new Date(instant) }),
    anchor: (trusted) => source.anchor(trusted),
    currentAnchor: () => source.currentAnchor(),
  };
}

function refusal(saleId: SaleId, reason: ReissueRefusal): AppError {
  return new AppError("sale.reissue_not_admitted", { saleId, reason });
}

async function readSale(tx: Transaction, saleId: SaleId) {
  const [row] = await tx
    .select({
      id: sales.id,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      counterpartyTaxId: sales.counterpartyTaxId,
      guestCount: sales.receiptGuestCount,
      departmentId: sales.receiptDepartmentId,
      tradingName: sales.receiptTradingName,
      printsTradingName: sales.receiptPrintsTradingName,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  return row;
}

/**
 * Refused in this order: an unknown sale; a credit or a credit's replacement; a sale naming nobody
 * (`sale.correction_unsupported`); a corrective other than a replacement; a full invoice that is a
 * link's new invoice, its original's included (`already_moved`); a voided one; one with a
 * give-back open; one not paid yet; one with a card refund pending; one that took an advance off
 * or was taken off as one; what the regime does not admit a correction of; one standing at zero
 * (`nothing_left`); then as `recordCorrection` refuses a full invoice's whole credit, before its
 * number, no registered business address among them.
 */
async function admitCustomerReissue(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  nodeId: NodeId,
): Promise<AdmittedMove> {
  if ((await readSale(tx, saleId)) === undefined) throw new AppError("sale.not_found", { saleId });
  await refuseCreditCorrection(tx, saleId);
  const target = await correctionTargetFor(tx, saleId);
  const standsAs = (await readSale(tx, target))!;
  const original =
    standsAs.replacesOriginal && standsAs.correctsSaleId !== null
      ? (await readSale(tx, brandSaleId(standsAs.correctsSaleId)))!
      : standsAs;
  if (original.counterpartyTaxId === null)
    throw new AppError("sale.correction_unsupported", { saleId });
  if (original.correctsSaleId !== null)
    throw new AppError("sale.correction_not_admitted", { reason: "not_simplified" });
  const originalId = brandSaleId(original.id);
  const either = [originalId, target];

  const [moved] = await tx
    .select({ id: saleReissues.id })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, originalId));
  if (moved !== undefined) throw refusal(saleId, "already_moved");

  const [voided] = await tx
    .select({ id: saleVoids.id })
    .from(saleVoids)
    .where(inArray(saleVoids.saleId, either));
  if (voided !== undefined) throw refusal(saleId, "voided");

  const [open] = await tx
    .select({ id: invoiceCorrections.id })
    .from(invoiceCorrections)
    .where(
      and(inArray(invoiceCorrections.originalSaleId, either), eq(invoiceCorrections.state, "open")),
    );
  if (open !== undefined) throw refusal(saleId, "correction_open");

  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, originalId));
  if (settled === undefined) throw refusal(saleId, "unpaid");

  // A refund is of a tender of the sale, or of the bill payment a tender was made from.
  const paidFrom = tx
    .select({ id: tenders.billPaymentId })
    .from(tenders)
    .where(and(eq(tenders.saleId, originalId), isNotNull(tenders.billPaymentId)));
  const [pending] = await tx
    .select({ id: refunds.id })
    .from(refunds)
    .where(
      and(
        eq(refunds.state, "pending"),
        or(eq(refunds.saleId, originalId), inArray(refunds.billPaymentId, paidFrom)),
      ),
    );
  if (pending !== undefined) throw refusal(saleId, "refund_pending");

  const [advance] = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(
      or(
        and(inArray(saleLines.saleId, either), isNotNull(saleLines.deductsSaleId)),
        inArray(saleLines.deductsSaleId, either),
      ),
    );
  if (advance !== undefined) throw refusal(saleId, "advance_taken_off");

  const admission = await readCorrectionAdmission(tx, backend, target, nodeId);
  if (!admission.eligible)
    throw new AppError("sale.correction_not_admitted", { reason: admission.reason });

  const credit = await standingCredit(tx, target);
  if (compareDecimal(credit.total, decimal("0.00")) >= 0) throw refusal(saleId, "nothing_left");
  const { standing } = await receiptStandingAndLines(tx, target);

  const numberOf = new Map(standing.lines.map((line, index) => [line.lineNo, index + 1]));
  const lines = standing.lines.map((line, index) => ({
    ...line,
    lineNo: index + 1,
    parentLineNo: line.parentLineNo == null ? null : numberOf.get(line.parentLineNo)!,
    correctsLineId: null,
  }));
  const facts =
    original.tradingName === null
      ? undefined
      : {
          guestCount: original.guestCount,
          departmentId: original.departmentId,
          tradingName: original.tradingName,
          printsTradingName: original.printsTradingName!,
        };
  return { originalId, target, credit, lines, operationDay: standing.operationDay, facts };
}
