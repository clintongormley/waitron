// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import {
  UNIQUE_VIOLATION,
  invoiceCorrections,
  invoiceSeries,
  refunds,
  refusalOn,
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
  compareDecimal,
  decimal,
  negateDecimal,
  saleId as brandSaleId,
} from "@waitron/shared";
import type { NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type { Counterparty, CreditAdmission, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { replacementOrSelf } from "./correction-target.js";
import { receiptStandingOf, type ReceiptStanding } from "./receipt-standing.js";
import { recordSale, writeSale } from "./record-sale.js";
import type { RecordSaleInput, RecordSaleLine, SaleReceiptFacts } from "./record-sale.js";

export type ReissueRefusal =
  | Extract<CreditAdmission, { eligible: false }>["reason"]
  | "already_reissued"
  | "is_credit"
  | "nothing_left"
  | "correction_open"
  | "refund_pending"
  | "advance_taken_off"
  | "takes_off_advance"
  | "unpaid";

export interface RecordReissueInput {
  origin: SaleOrigin;
  nodeId: NodeId;
  receiptSaleId: SaleId;
  /** The node's live `standard` series, which numbers the credit. */
  receiptSeriesId: SeriesId;
  /** The node's live `full` series, which numbers the full invoice. */
  fullSeriesId: SeriesId;
  counterparty: Counterparty;
  recipientAddress: string;
  operatorId: string;
  /** Read once; both documents carry that one reading. */
  clock: TrustedClock;
  locale: string;
  invoiceLocales: string[];
  operationDescription: string;
}

interface AdmittedReceipt {
  receiptId: SaleId;
  facts: SaleReceiptFacts | undefined;
  standing: ReceiptStanding;
}

/**
 * What a full invoice made from `receiptSaleId` would repeat, or the refusal `recordReissue`
 * would give, with nothing written. A replacement is read as the receipt it replaces.
 */
export async function previewReissue(
  tx: Transaction,
  backend: FiscalBackend,
  receiptSaleId: SaleId,
): Promise<{ standing: ReceiptStanding }> {
  const { standing } = await admitReissue(tx, backend, receiptSaleId);
  return { standing };
}

/**
 * Makes a receipt a full invoice: a credit on the receipt series cancelling what the receipt
 * stands at, a full invoice naming the customer for the same lines, and the `sale_reissues` row
 * linking them to the receipt. Neither document moves money: the receipt keeps its payments.
 */
export async function recordReissue(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordReissueInput,
): Promise<{ creditSaleId: SaleId; invoiceSaleId: SaleId }> {
  const { receiptId, facts, standing } = await admitReissue(tx, backend, input.receiptSaleId);
  const common = {
    origin: input.origin,
    operationDescription: input.operationDescription,
    nodeId: input.nodeId,
    locale: input.locale,
    invoiceLocales: input.invoiceLocales,
    clock: oneReadingOf(input.clock),
    operatorId: input.operatorId,
    settlement: { kind: "deferred" },
    operationDate: standing.operationDay,
    ...(facts === undefined ? {} : { receipt: facts }),
  } satisfies Partial<RecordSaleInput>;

  const credit = await writeSale(
    tx,
    backend,
    {
      ...common,
      seriesId: input.receiptSeriesId,
      total: negateDecimal(standing.total),
      vatBreakdown: standing.vatBreakdown.map((group) => ({
        rate: group.rate,
        base: negateDecimal(group.base),
        tax: negateDecimal(group.tax),
      })),
      lines: standing.lines.map(negatedLine),
    },
    { creditsSaleId: receiptId, creditedSaleId: standing.standsAs },
  );

  const invoice = await recordSale(tx, backend, {
    ...common,
    seriesId: input.fullSeriesId,
    counterparty: input.counterparty,
    recipientAddress: input.recipientAddress,
    total: standing.total,
    vatBreakdown: standing.vatBreakdown,
    lines: standing.lines,
  });

  try {
    await tx.insert(saleReissues).values({
      originalSaleId: receiptId,
      creditSaleId: credit.saleId,
      invoiceSaleId: invoice.saleId,
    });
  } catch (error) {
    // A second link for this receipt collides on its credit too, since one credit credits one
    // receipt (`sales_one_credit_uq`), and SQLite names only one of the keys.
    const linked = ["original_sale_id", "credit_sale_id"].some((column) =>
      refusalOn(error, UNIQUE_VIOLATION, { table: "sale_reissues", columns: [column] }),
    );
    if (!linked) throw error;
    const [existing] = await tx
      .select({ invoiceSaleId: saleReissues.invoiceSaleId })
      .from(saleReissues)
      .where(
        or(
          eq(saleReissues.originalSaleId, receiptId),
          eq(saleReissues.creditSaleId, credit.saleId),
        ),
      );
    throw alreadyReissued(input.receiptSaleId, existing!.invoiceSaleId);
  }

  return { creditSaleId: credit.saleId, invoiceSaleId: invoice.saleId };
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

function refusal(saleId: SaleId, reason: Exclude<ReissueRefusal, "already_reissued">): AppError {
  return new AppError("sale.reissue_not_admitted", { saleId, reason });
}

function alreadyReissued(saleId: SaleId, invoiceSaleId: string): AppError {
  return new AppError("sale.reissue_not_admitted", {
    saleId,
    reason: "already_reissued",
    invoiceSaleId,
  });
}

/** A standing line as the credit files it; `readReceiptStanding` sets every line's gross and
 * list gross. */
function negatedLine(line: RecordSaleLine): RecordSaleLine {
  return {
    ...line,
    quantity: negateDecimal(decimal(line.quantity)),
    lineTotal: negateDecimal(decimal(line.lineTotal)),
    lineGross: negateDecimal(decimal(line.lineGross!)),
    listGross: negateDecimal(decimal(line.listGross!)),
    setMenuPart: line.setMenuPart == null ? null : negateDecimal(line.setMenuPart),
    correctsLineId: null,
  };
}

async function readSale(tx: Transaction, saleId: SaleId) {
  const [row] = await tx
    .select({
      id: sales.id,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      creditsSaleId: sales.creditsSaleId,
      counterpartyTaxId: sales.counterpartyTaxId,
      purpose: invoiceSeries.purpose,
      guestCount: sales.receiptGuestCount,
      departmentId: sales.receiptDepartmentId,
      tradingName: sales.receiptTradingName,
      printsTradingName: sales.receiptPrintsTradingName,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, saleId));
  return row;
}

async function admitReissue(
  tx: Transaction,
  backend: FiscalBackend,
  receiptSaleId: SaleId,
): Promise<AdmittedReceipt> {
  const refuse = (reason: Exclude<ReissueRefusal, "already_reissued">) =>
    refusal(receiptSaleId, reason);
  const asked = await readSale(tx, receiptSaleId);
  if (asked === undefined) throw new AppError("sale.not_found", { saleId: receiptSaleId });
  const receipt =
    asked.replacesOriginal && asked.correctsSaleId !== null
      ? (await readSale(tx, brandSaleId(asked.correctsSaleId)))!
      : asked;
  if (receipt.creditsSaleId !== null) throw refuse("is_credit");
  if (
    receipt.counterpartyTaxId !== null ||
    receipt.correctsSaleId !== null ||
    receipt.purpose !== "standard"
  ) {
    throw refuse("not_simplified");
  }
  const receiptId = brandSaleId(receipt.id);
  const standsAs = await replacementOrSelf(tx, receiptId);
  const either = [receiptId, standsAs];

  const [voided] = await tx
    .select({ id: saleVoids.id })
    .from(saleVoids)
    .where(inArray(saleVoids.saleId, either));
  if (voided !== undefined) throw refuse("voided");

  const [reissued] = await tx
    .select({ invoiceSaleId: saleReissues.invoiceSaleId })
    .from(saleReissues)
    .where(eq(saleReissues.originalSaleId, receiptId));
  if (reissued !== undefined) throw alreadyReissued(receiptSaleId, reissued.invoiceSaleId);

  const [open] = await tx
    .select({ id: invoiceCorrections.id })
    .from(invoiceCorrections)
    .where(
      and(inArray(invoiceCorrections.originalSaleId, either), eq(invoiceCorrections.state, "open")),
    );
  if (open !== undefined) throw refuse("correction_open");

  // A refund is of a tender of the sale, or of the bill payment a tender was made from.
  const paidFrom = tx
    .select({ id: tenders.billPaymentId })
    .from(tenders)
    .where(and(eq(tenders.saleId, receiptId), isNotNull(tenders.billPaymentId)));
  const [pending] = await tx
    .select({ id: refunds.id })
    .from(refunds)
    .where(
      and(
        eq(refunds.state, "pending"),
        or(eq(refunds.saleId, receiptId), inArray(refunds.billPaymentId, paidFrom)),
      ),
    );
  if (pending !== undefined) throw refuse("refund_pending");

  const [deduction] = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, receiptId), eq(saleLines.advanceRole, "deduction")));
  if (deduction !== undefined) throw refuse("takes_off_advance");

  // Any line naming it, a reopened bill's abandoned invoice included (decision P7-1,
  // docs/superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md).
  const [takenOff] = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(inArray(saleLines.deductsSaleId, either));
  if (takenOff !== undefined) throw refuse("advance_taken_off");

  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, receiptId));
  const [deferred] = await tx
    .select({ id: tenders.id })
    .from(tenders)
    .where(and(eq(tenders.saleId, receiptId), eq(tenders.method, "deferred")));
  if (settled === undefined || deferred !== undefined) throw refuse("unpaid");

  if (backend.creditAdmissionFor === undefined || backend.recordCredit === undefined) {
    throw refuse("unsupported");
  }
  const admission = await backend.creditAdmissionFor(tx, standsAs);
  if (!admission.eligible) throw refuse(admission.reason);

  const standing = await receiptStandingOf(tx, standsAs);
  if (compareDecimal(standing.total, decimal("0.00")) <= 0) throw refuse("nothing_left");

  const facts =
    receipt.tradingName === null
      ? undefined
      : {
          guestCount: receipt.guestCount,
          departmentId: receipt.departmentId,
          tradingName: receipt.tradingName,
          printsTradingName: receipt.printsTradingName!,
        };
  return { receiptId, facts, standing };
}
