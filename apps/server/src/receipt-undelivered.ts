import { emailDeductedPayer } from "./bill-payment-customer.js";
import { and, eq, inArray } from "drizzle-orm";
import { billAdvances, invoiceDeliveries, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { recordUnsentInvoiceDelivery } from "./invoice-delivery.js";
import { readReceiptEmailDeliveries } from "./invoice-delivery-status.js";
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
 */
export async function recordReceiptUndelivered(
  tx: Transaction,
  saleId: string,
  personId: string | null,
): Promise<void> {
  await optionalDocument(tx, "recordReceiptUndelivered", saleId, async () => {
    if ((await deliveryStatuses(tx, saleId)).length > 0) return;
    // A key of its own: `issuance:<saleId>` would stop the bill's settlement reserving a staged
    // delivery its issuance could not.
    await recordUnsentInvoiceDelivery(tx, saleId, {
      requestKey: `${UNDELIVERED_KEY}${saleId}`,
      personId,
      medium: "receipt",
      failureCode: null,
    });
  });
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
 * skips a bill left owing.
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
  if (await owesUndeliveredAdvance(tx, advance.id)) return advance.id;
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

/** Whether sale `id` is the receipt or invoice of a bill payment, or of a booking payment a bill has
 * taken off, that was recorded as not delivered, whatever became of it since. */
export async function isUndeliveredAdvance(tx: Transaction, id: string): Promise<boolean> {
  const [marked] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, invoiceDeliveries.saleId))
    .where(
      and(
        eq(invoiceDeliveries.saleId, id),
        inArray(invoiceDeliveries.requestKey, [restoredAdvanceKey(id), `${UNDELIVERED_KEY}${id}`]),
      ),
    );
  return !!marked;
}

/** {@link isUndeliveredAdvance}, while its original has not gone out and
 * {@link neitherVoidedNorReissued} keeps it. */
export async function owesUndeliveredAdvance(tx: Transaction, id: string): Promise<boolean> {
  if (!(await isUndeliveredAdvance(tx, id))) return false;
  const [stands] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, id), neitherVoidedNorReissued(tx, sales.id)));
  if (stands === undefined) return false;
  const delivery = await readReceiptEmailDeliveries(tx, id, { emailAvailable: false });
  return !delivery.originalCompleted;
}
