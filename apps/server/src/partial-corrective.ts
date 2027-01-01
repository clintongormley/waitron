import type { ActingConfig } from "./acting-person.js";
import { readCorrectionLegs } from "./invoice-correction-legs.js";
import {
  recordCorrection,
  standsAtCents,
  type CorrectionPreview,
  type RecordCorrectionInput,
} from "@waitron/core";
import { and, desc, eq, inArray, isNotNull, isNull, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  collectionSchedule,
  invoiceCorrections,
  workingOrders,
  invoiceDeliveries,
  outgoingMail,
  readLiveSeriesIdTx,
  saleLines,
  sales,
  type InvoiceCorrectionDelivery,
  type Transaction,
} from "@waitron/db";
import { prepareIssueClock, type TrustedClock } from "@waitron/fiscal";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type CollectionCancellation,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { venuePrintersOrNone } from "./booking-payment-delivery.js";
import {
  correctiveRequestKey,
  emailTransportNow,
  readEmailNow,
  readShownCorrectiveDelivery,
  sendFiledCorrective,
} from "./corrective-delivery.js";
import { recordUnsentInvoiceDelivery, reserveInvoiceDelivery } from "./invoice-delivery.js";
import { invoiceDeliveryMailJoin } from "./invoice-delivery-status.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { optionalDocument, reportOptionalDocumentFailure } from "./optional-document.js";
import {
  deviceMayPrintReceipts,
  enqueueOriginalReceipt,
  readOriginalReceiptPrints,
  resolveReceiptPrinter,
  type OriginalReceiptPrint,
} from "./receipt-print.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import {
  isDeviceConfig,
  type CustomerRequestConfig,
  type DeviceRequestConfig,
  type SaleOriginConfig,
} from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { newestDocumentsOf } from "./receipt-version.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { printOnVenueReceiptPrinter } from "./venue-print.js";
import type { VenuePrinterSet } from "./venue-printers.js";

/**
 * Files the corrective of `saleId` for the amounts `preview` worked out, in the series its kind
 * takes. Answers the corrective's id and the clock it was dated by. The caller has checked any
 * override under a wrong-PIN limit and decided what a failed integrity check does.
 */
export async function filePartialCorrective(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "clock">,
  cfg: SaleOriginConfig | CustomerRequestConfig,
  saleId: SaleId,
  preview: CorrectionPreview,
  authz: RecordCorrectionInput["authz"],
): Promise<{ saleId: SaleId; clock: TrustedClock }> {
  const fullInvoice = preview.fullInvoice === true;
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const seriesId = brandSeriesId(
    await readLiveSeriesIdTx(tx, cfg.nodeId, fullInvoice ? "full_corrective" : "corrective"),
  );
  const corrective = await recordCorrection(tx, deps.backend, {
    operationDescription: await filedOrCurrentOperationDescription(tx, deps.backend, cfg, saleId),
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    seriesId,
    correctsSaleId: saleId,
    total: preview.total,
    lines: preview.lines,
    partialVatBreakdown: splitOf(preview).map(({ rate, base, tax }) => ({
      rate,
      base: negateDecimal(base),
      tax: negateDecimal(tax),
    })),
    authz,
    clock,
    ...(fullInvoice && { fullInvoice: true as const }),
  });
  return { saleId: corrective.saleId, clock };
}

/** Whether a receipt's corrective prints at `cfg`'s device: its profile may print receipts and its
 * receipt printer resolves. */
export async function correctiveReceiptPrints(
  tx: Transaction,
  { origin }: DeviceRequestConfig,
): Promise<boolean> {
  return (
    (await deviceMayPrintReceipts(tx, origin.deviceId)) &&
    (await resolveReceiptPrinter(tx, origin)) !== undefined
  );
}

export type CorrectionReceiptPrint = {
  status: OriginalReceiptPrint["status"];
  /** The sale was filed under the device asking. */
  thisDevice: boolean;
};

const PRINT_ORDER: readonly OriginalReceiptPrint["status"][] = [
  "not_queued",
  "failed",
  "queued",
  "printing",
  "done",
];

/**
 * How the receipts a filing printed stand: of the sale `correctiveSaleId` (a corrective, or a
 * bill's first receipt) and, for each deposit whose deduction line it reverses, the newest
 * corrective of that deposit's correction target ({@link newestDocumentsOf}), leaving out each sale
 * with a counterparty and each with an email delivery that has not failed. Answers the status
 * furthest from printed, and whether `deviceId` is that sale's device; undefined when no sale is left.
 */
export async function readFilingReceiptPrint(
  tx: Transaction,
  correctiveSaleId: SaleId,
  deviceId: string | null,
): Promise<CorrectionReceiptPrint | undefined> {
  const reversed = alias(saleLines, "reversed");
  const deposits = await tx
    .selectDistinct({ id: reversed.deductsSaleId })
    .from(saleLines)
    .innerJoin(reversed, eq(reversed.id, saleLines.correctsLineId))
    .where(and(eq(saleLines.saleId, correctiveSaleId), isNotNull(reversed.deductsSaleId)));
  const documents = await newestDocumentsOf(
    tx,
    deposits.map(({ id }) => brandSaleId(id!)),
  );
  const credits = [...documents.values()].filter(({ target, newest }) => newest !== target);
  const printed = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        inArray(sales.id, [correctiveSaleId, ...credits.map(({ newest }) => newest)]),
        isNull(sales.counterpartyTaxId),
        notExists(
          tx
            .select({ id: invoiceDeliveries.id })
            .from(invoiceDeliveries)
            .where(
              and(
                eq(invoiceDeliveries.saleId, sales.id),
                eq(invoiceDeliveries.medium, "email"),
                ne(invoiceDeliveries.status, "failed"),
              ),
            ),
        ),
      ),
    );
  if (printed.length === 0) return undefined;
  const statuses = await readOriginalReceiptPrints(
    tx,
    printed.map(({ id }) => id),
  );
  const status = [...statuses.values()]
    .map((print) => print.status)
    .reduce((a, b) => (PRINT_ORDER.indexOf(b) < PRINT_ORDER.indexOf(a) ? b : a));
  const [corrective] = await tx
    .select({ deviceId: sales.deviceId })
    .from(sales)
    .where(eq(sales.id, correctiveSaleId));
  return { status, thisDevice: deviceId !== null && corrective?.deviceId === deviceId };
}

/** {@link readFilingReceiptPrint} of the sale a request filed, for `cfg`'s device;
 * undefined when it filed none or the read failed, which never undoes the request. */
export async function readCorrectionReceiptPrint(
  tx: Transaction,
  cfg: ActingConfig,
  { correctiveSaleId }: { correctiveSaleId: string | null },
): Promise<CorrectionReceiptPrint | undefined> {
  if (correctiveSaleId === null) return undefined;
  return optionalDocument(tx, "readFilingReceiptPrint", correctiveSaleId, () =>
    readFilingReceiptPrint(tx, brandSaleId(correctiveSaleId), cfg.origin.deviceId),
  );
}

async function correctedCollection(tx: Transaction, saleId: string) {
  const original = alias(sales, "original");
  const [schedule] = await tx
    .select({
      cancelledAt: collectionSchedule.cancelledAt,
      email: collectionSchedule.email,
      number: workingOrders.orderNumber,
      source: original.source,
      total: sales.total,
    })
    .from(sales)
    .innerJoin(original, eq(original.id, sales.correctsSaleId))
    .innerJoin(collectionSchedule, eq(collectionSchedule.orderId, original.workingOrderId))
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(eq(sales.id, saleId));
  return schedule;
}

export async function collectionCancellation(
  tx: Transaction,
  saleId: string,
  recipient: string | null,
): Promise<CollectionCancellation | undefined> {
  const order = await correctedCollection(tx, saleId);
  if (
    !order?.cancelledAt ||
    order.source !== "customer" ||
    order.email !== recipient ||
    order.total >= 0
  )
    return;
  const [correction] = await tx
    .select({
      id: invoiceCorrections.id,
      opened: invoiceCorrections.createdAt,
      original: invoiceCorrections.originalSaleId,
    })
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.correctiveSaleId, saleId));
  if (!correction || correction.opened < order.cancelledAt) return;
  // A later repayment must not change the message on an earlier correction sent late.
  if ((await standsAtCents(tx, brandSaleId(correction.original), brandSaleId(saleId))) !== 0)
    return;
  const { refunds } = await readCorrectionLegs(tx, correction.id);
  let amount = 0;
  let tip = 0;
  for (const refund of refunds) {
    if (refund.state === "failed") continue;
    if (refund.state !== "completed" || refund.provider !== "sumup" || refund.method !== "card")
      return;
    amount += refund.appliedAmount;
    tip += refund.tipAmount;
  }
  if (amount === -order.total)
    return { number: order.number, amount: centsToDecimal(amount + tip) };
}

/**
 * Sends a filed full invoice's corrective the way `request` holds ({@link sendFiledCorrective}).
 * A cancelled collection's guest is away from the till, even when staff request the refund.
 * Keep an unsent correction visible for that guest. Counter paper cannot reach them.
 * For other receipts, with a device, record a failed delivery if neither method works. Without a device, an
 * email that cannot go now is recorded as unsent, and with no address the corrective is printed only
 * when `venue` is given, on its receipt printer, and recorded as not delivered when that is none.
 */
export async function deliverPartialCorrective(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: SaleOriginConfig | CustomerRequestConfig,
  corrective: { saleId: SaleId; fullInvoice: boolean },
  request: {
    id: string;
    requestedBy: string | null;
    delivery: InvoiceCorrectionDelivery | null;
    /** A person at a till is waiting on this filing, rather than a background pass. */
    personAsked: boolean;
    venue?: VenuePrinterSet;
  },
): Promise<void> {
  const { saleId, fullInvoice } = corrective;
  if (fullInvoice || request.delivery?.medium === "email") {
    if (request.requestedBy === null || cfg.origin.source === "customer")
      throw new AppError("origin.invalid", cfg.origin);
    await sendFiledCorrective(
      tx,
      deps,
      { ...cfg, origin: cfg.origin },
      { ...request, requestedBy: request.requestedBy, waitsOn: request.venue?.invoice?.id },
      saleId,
      request.delivery ?? undefined,
    );
  } else {
    const cancelled = (await correctedCollection(tx, saleId))?.cancelledAt != null;
    const email = async () =>
      (await optionalDocument(tx, "emailCorrectiveReceipt", saleId, () =>
        emailCorrectiveReceipt(
          tx,
          deps,
          saleId,
          { requestKey: correctiveRequestKey(request.id), personId: request.requestedBy },
          {
            cancelledCollection: cancelled,
            recordUnsent: cancelled || cfg.origin.deviceId === null,
          },
        ),
      )) === true;
    if ((cancelled || !request.personAsked) && (await email())) return;
    if (cancelled || cfg.origin.source === "customer") {
      await recordReceiptUndelivered(tx, saleId, request.requestedBy);
      return;
    }
    if (!isDeviceConfig(cfg)) {
      if (request.venue !== undefined)
        await printOnVenueReceiptPrinter(
          tx,
          deps,
          { ...cfg, origin: cfg.origin },
          saleId,
          request.requestedBy,
          request.venue.receipt,
        );
      return;
    }
    const printed = await optionalDocument(tx, "enqueueCorrectiveReceipt", saleId, async () => {
      if (!(await deviceMayPrintReceipts(tx, cfg.origin.deviceId))) return false;
      const receipt = await readTransactionReceipt(deps.backend, tx, cfg, saleId);
      return (await enqueueOriginalReceipt(tx, cfg, receipt, saleId)) !== "not_queued";
    });
    if (printed === true) return;
    if (request.personAsked && (await email())) return;
    await recordReceiptUndelivered(tx, saleId, request.requestedBy);
  }
}

/**
 * Sends the corrective that `correction` filed by {@link deliverPartialCorrective}. With no device in
 * `cfg` it can print on the venue's printers. A full invoice's correction opened on the Dashboard
 * holds a way only when that is email, so without one its way is worked out now, from `cfg`.
 */
export async function deliverCorrection(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: SaleOriginConfig | CustomerRequestConfig,
  correction: Pick<
    typeof invoiceCorrections.$inferSelect,
    "id" | "originalSaleId" | "source" | "delivery"
  >,
  filed: {
    saleId: SaleId;
    fullInvoice: boolean;
    requestedBy: string | null;
    personAsked: boolean;
  },
): Promise<void> {
  const fromDashboard = cfg.origin.source === "dashboard";
  const venue =
    fromDashboard || cfg.origin.source === "business_day_close"
      ? await venuePrintersOrNone(tx)
      : undefined;
  let { delivery } = correction;
  if (
    delivery === null &&
    filed.fullInvoice &&
    cfg.origin.source !== "customer" &&
    (fromDashboard || correction.source === "dashboard")
  )
    delivery = await readShownCorrectiveDelivery(
      tx,
      deps,
      { ...cfg, origin: cfg.origin },
      correction.originalSaleId,
      undefined,
      { venueInvoice: venue?.invoice },
    );
  await deliverPartialCorrective(tx, deps, cfg, filed, {
    id: correction.id,
    requestedBy: filed.requestedBy,
    delivery,
    personAsked: filed.personAsked,
    venue,
  });
}

/**
 * A collection cancellation uses only the original receipt address and needs no department contact.
 * Other corrections can also use copies. Skip addresses refused by the mailer.
 */
export async function correctiveReceiptEmail(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  correctedSaleId: string,
  contactSaleId: string,
  cancelledCollection = false,
): Promise<{ recipient: string; emailAvailable: boolean } | null> {
  const corrected = alias(sales, "corrected");
  const attempts = await tx
    .select({ recipient: invoiceDeliveries.recipient, mailFailureCode: outgoingMail.failureCode })
    .from(corrected)
    .innerJoin(
      invoiceDeliveries,
      and(
        // A replacement is never itself replaced (packages/core/src/record-replacement.ts), so one
        // step back reaches the receipt it replaced.
        sql`${invoiceDeliveries.saleId} in (
          ${corrected.id},
          case when ${corrected.replacesOriginal} = 1 then ${corrected.correctsSaleId} end
        )`,
        eq(invoiceDeliveries.medium, "email"),
      ),
    )
    .leftJoin(outgoingMail, invoiceDeliveryMailJoin)
    .where(
      and(
        eq(corrected.id, correctedSaleId),
        cancelledCollection ? eq(invoiceDeliveries.designation, "original") : undefined,
      ),
    )
    .orderBy(
      sql`${invoiceDeliveries.status} = 'sent' desc`,
      desc(eq(invoiceDeliveries.saleId, corrected.id)),
      // Counted per sale, so it orders only attempts of the same one.
      desc(invoiceDeliveries.generation),
    );
  const refused = new Set(
    attempts.flatMap((each) =>
      each.mailFailureCode === "mail.address_refused" ? [each.recipient] : [],
    ),
  );
  const recipient = attempts.find(
    (each) => each.recipient !== null && !refused.has(each.recipient),
  )?.recipient;
  if (recipient == null) return null;
  return {
    recipient,
    emailAvailable: cancelledCollection
      ? await emailTransportNow(tx, deps)
      : (await readEmailNow(tx, deps, contactSaleId)).emailAvailable,
  };
}

/**
 * Queues an email of the receipt corrective `saleId`, under `request`, to the address
 * {@link correctiveReceiptEmail} finds for the sale it corrects. False, queuing nothing, when there
 * is no such address, or when this box cannot email `saleId` now unless `recordUnsent`, which then
 * reports that and records a failed email attempt to that address instead.
 */
export async function emailCorrectiveReceipt(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  saleId: SaleId,
  request: { requestKey: string; personId: string | null },
  opts: { recordUnsent?: boolean; cancelledCollection?: boolean } = {},
): Promise<boolean> {
  const [corrective] = await tx
    .select({ correctsSaleId: sales.correctsSaleId })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (corrective?.correctsSaleId == null) return false;
  const email = await correctiveReceiptEmail(
    tx,
    deps,
    corrective.correctsSaleId,
    saleId,
    opts.cancelledCollection,
  );
  if (email === null) return false;
  const { recipient } = email;
  if (!email.emailAvailable) {
    if (opts.recordUnsent !== true) return false;
    await recordUnsentInvoiceDelivery(tx, saleId, {
      ...request,
      medium: "email",
      recipient,
      failureCode: "transport_failed",
    });
    reportOptionalDocumentFailure({
      operation: "emailCorrectiveReceipt",
      saleId,
      code: "invoice_delivery.email_unavailable",
    });
    return true;
  }
  await reserveInvoiceDelivery(tx, saleId, {
    ...request,
    medium: "email",
    recipient,
  });
  return true;
}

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
