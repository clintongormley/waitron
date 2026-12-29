import { emailDeductedPayer } from "./bill-payment-customer.js";
import { and, eq, gte, inArray, isNotNull, or, type SQL } from "drizzle-orm";
import { billAdvances, invoiceDeliveries, printJobs, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { recordUnsentInvoiceDelivery } from "./invoice-delivery.js";
import { readReceiptEmailDeliveries } from "./invoice-delivery-status.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { optionalDocument } from "./optional-document.js";
import { neitherVoidedNorReissued, UNDELIVERED_KEY } from "./owed-receipts.js";
import { deviceMayPrintReceipts, printerLookup, type PrinterLookup } from "./receipt-print.js";
import {
  queueOriginal,
  saleReceiptLookup,
  usedSaleInvoiceDelivery,
} from "./staged-invoice-printer.js";
import { readSettledTicket } from "./till-sale.js";
import type { DeviceRequestConfig, OriginConfig } from "./trading-context.js";
import { printOnDepartmentReceiptPrinter } from "./venue-print.js";

/**
 * Records that `saleId` went to its customer no way, so the dashboard lists it as
 * not delivered until it is printed or emailed; nothing when a delivery of it is already recorded.
 * Answers whether it wrote the record: a refused write is reported and never thrown.
 */
export async function recordReceiptUndelivered(
  tx: Transaction,
  saleId: string,
  personId: string | null,
): Promise<boolean> {
  const wrote = await optionalDocument(tx, "recordReceiptUndelivered", saleId, async () => {
    if ((await deliveryStatuses(tx, saleId)).length > 0) return false;
    // A key of its own: `issuance:<saleId>` would stop the bill's settlement reserving a staged
    // delivery its issuance could not.
    await recordUnsentInvoiceDelivery(tx, saleId, {
      requestKey: `${UNDELIVERED_KEY}${saleId}`,
      personId,
      medium: "receipt",
      failureCode: null,
    });
    return true;
  });
  return wrote === true;
}

/**
 * {@link recordReceiptUndelivered}, unless the issuing device can print the receipt: the till asks
 * for it, or the job that prints owed receipts queues it, a switched-off printer holding it until it
 * is back on.
 */
export async function recordUndeliveredUnlessPrintable(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  sale: { id: string; full: boolean },
  personId: string | null,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
): Promise<void> {
  const printable = await optionalDocument(tx, "recordReceiptUndelivered", sale.id, async () => {
    if (!(await deviceMayPrintReceipts(tx, cfg.origin.deviceId))) return false;
    // A saved choice of printer applies only to a full invoice.
    const lookup = sale.full ? await saleReceiptLookup(tx, cfg, sale.id, printers) : printers;
    return (await lookup("receipt", true)) !== undefined;
  });
  if (printable !== true) await recordReceiptUndelivered(tx, sale.id, personId);
}

// A staged delivery keeps its destination. Only a simplified receipt without one
// can use the address from the last deducted phone payment at day close.
export async function deliverDayCloseReceipt(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: OriginConfig,
  saleId: string,
  personId: string | null,
): Promise<void> {
  const goesElsewhere = await optionalDocument(tx, "recordReceiptUndelivered", saleId, async () => {
    if ((await deliveryStatuses(tx, saleId)).length > 0) return true;
    const staged = await usedSaleInvoiceDelivery(tx, saleId);
    if (staged !== null) return staged.used.medium !== "receipt";
    const [sale] = await tx
      .select({ taxId: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.id, saleId));
    return sale?.taxId === null && emailDeductedPayer(tx, saleId);
  });
  if (goesElsewhere === false)
    await printOnDepartmentReceiptPrinter(tx, { backend }, cfg, saleId, personId);
  else await recordReceiptUndelivered(tx, saleId, personId);
}

/**
 * Prints the receipt of a bill left unpaid, on the device that recorded it, or, when that device
 * cannot print it, on its department's receipt printer ({@link printOnDepartmentReceiptPrinter}), a
 * switched-off printer holding it until it is back on; otherwise records it as not delivered. A
 * staged email or A4 delivery stands unless it has already failed. The job that prints owed receipts
 * skips a bill staff left owing.
 */
export async function deliverDepartureReceipt(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: DeviceRequestConfig,
  {
    workingOrderId,
    saleId,
    personId,
  }: { workingOrderId: string; saleId: string; personId: string },
): Promise<void> {
  const delivered = await optionalDocument(tx, "enqueueDepartureReceipt", saleId, async () => {
    if ((await deliveryStatuses(tx, saleId)).some((status) => status !== "failed")) return true;
    if (!(await deviceMayPrintReceipts(tx, cfg.origin.deviceId))) return false;
    const ticket = await readSettledTicket(backend, tx, cfg, workingOrderId);
    return queueOriginal(tx, cfg, ticket, saleId, personId);
  });
  if (delivered === false)
    await printOnDepartmentReceiptPrinter(tx, { backend }, cfg, saleId, personId);
  else if (delivered === undefined) await recordReceiptUndelivered(tx, saleId, personId);
}

async function deliveryStatuses(tx: Transaction, saleId: string) {
  const rows = await tx
    .select({ status: invoiceDeliveries.status })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));
  return rows.map(({ status }) => status);
}

const restoredAdvanceKey = (id: string) => "restored-advance:" + id;

/**
 * Lists the receipt of its own that payment `paymentId`, a restored card confirmed received, has,
 * unless a delivery of it is already recorded. Answers that receipt's sale while it is listed.
 */
export async function recordRestoredAdvance(tx: Transaction, paymentId: string, personId: string) {
  const [advance] = await tx
    .select({ id: billAdvances.advanceSaleId })
    .from(billAdvances)
    .where(eq(billAdvances.billPaymentId, paymentId));
  if (!advance) return;
  if (await owesRecordedAdvance(tx, advance.id)) return advance.id;
  const delivery = await readReceiptEmailDeliveries(tx, advance.id, { emailAvailable: false });
  if (delivery.current) return;
  await recordUnsentInvoiceDelivery(tx, advance.id, {
    requestKey: restoredAdvanceKey(advance.id),
    personId,
    medium: "receipt",
    failureCode: null,
  });
  return advance.id;
}

async function advanceHasDelivery(tx: Transaction, id: string, matching: SQL): Promise<boolean> {
  const [delivery] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, invoiceDeliveries.saleId))
    .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
    .where(and(eq(invoiceDeliveries.saleId, id), matching))
    .limit(1);
  return delivery !== undefined;
}

const recordedUndelivered = (id: string) =>
  inArray(invoiceDeliveries.requestKey, [restoredAdvanceKey(id), `${UNDELIVERED_KEY}${id}`]);

/** Whether sale `id` is the receipt or invoice of a payment of its own. */
export async function isAdvanceSale(tx: Transaction, id: string): Promise<boolean> {
  const advance = eq(billAdvances.advanceSaleId, id);
  return (await tx.select().from(billAdvances).where(advance)).length > 0;
}

/** Whether sale `id` is the receipt or invoice of a bill payment, or of a booking payment a bill has
 * taken off, with an original delivery that failed or ended unknown, whatever became of it since, or
 * whose original the box would now offer by email. */
export async function isUndeliveredAdvance(tx: Transaction, id: string): Promise<boolean> {
  const failed = and(
    eq(invoiceDeliveries.designation, "original"),
    inArray(invoiceDeliveries.status, ["failed", "unknown"]),
  )!;
  if (await advanceHasDelivery(tx, id, failed)) return true;
  if (!(await isAdvanceSale(tx, id))) return false;
  const { actions } = await readReceiptEmailDeliveries(tx, id, { emailAvailable: true });
  return actions.email?.designation === "original";
}

/** {@link isUndeliveredAdvance}, while its original has not gone out and
 * {@link neitherVoidedNorReissued} keeps it. */
export async function owesUndeliveredAdvance(tx: Transaction, id: string): Promise<boolean> {
  return (await isUndeliveredAdvance(tx, id)) && (await originalOwed(tx, id));
}

/** {@link owesUndeliveredAdvance}, only for one recorded as not delivered: a failed or unknown email
 * or print alone does not count. */
export async function owesRecordedAdvance(tx: Transaction, id: string): Promise<boolean> {
  return (await advanceHasDelivery(tx, id, recordedUndelivered(id))) && originalOwed(tx, id);
}

async function originalOwed(tx: Transaction, id: string): Promise<boolean> {
  if (!(await stands(tx, id))) return false;
  return !(await readReceiptEmailDeliveries(tx, id, { emailAvailable: false })).originalCompleted;
}

async function stands(tx: Transaction, id: string): Promise<boolean> {
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, id), neitherVoidedNorReissued(tx, sales.id)));
  return sale !== undefined;
}

/**
 * For a correction or credit of a receipt that {@link neitherVoidedNorReissued} keeps, once a
 * delivery of it was recorded or its original print gave up or is stuck: whether its original has
 * still not gone out, one under way included. Null for any other sale, a full invoice's correction
 * included.
 */
export async function listedCorrection(
  tx: Transaction,
  id: string,
): Promise<{ owed: boolean } | null> {
  const [sale] = await tx
    .select({ counterpartyTaxId: sales.counterpartyTaxId })
    .from(sales)
    .where(
      and(
        eq(sales.id, id),
        or(isNotNull(sales.correctsSaleId), isNotNull(sales.creditsSaleId)),
        neitherVoidedNorReissued(tx, sales.id),
      ),
    );
  if (sale === undefined || deliversAsFullInvoice(sale)) return null;
  const delivery = await readReceiptEmailDeliveries(tx, id, { emailAvailable: false });
  const tried = delivery.undelivered || delivery.history.some((attempt) => attempt.id !== null);
  if (!tried && !(await printGaveUp(tx, id))) return null;
  return { owed: !delivery.originalCompleted };
}

async function printGaveUp(tx: Transaction, saleId: string): Promise<boolean> {
  const [job] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(
      and(
        eq(printJobs.saleId, saleId),
        eq(printJobs.kind, "document"),
        eq(printJobs.receiptCopy, false),
        eq(printJobs.status, "failed"),
        gte(printJobs.attempts, MAX_DELIVERY_ATTEMPTS),
      ),
    )
    .limit(1);
  return job !== undefined;
}

/** Whether Find a bill shows how `id`, a document that is not a full invoice, went out. */
export async function deliveryTracked(tx: Transaction, id: string): Promise<boolean> {
  if ((await isUndeliveredAdvance(tx, id)) && (await stands(tx, id))) return true;
  return (await listedCorrection(tx, id)) !== null;
}
