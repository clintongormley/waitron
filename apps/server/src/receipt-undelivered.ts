import { eq } from "drizzle-orm";
import { invoiceDeliveries, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { recordUnsentInvoiceDelivery } from "./invoice-delivery.js";
import { optionalDocument } from "./optional-document.js";
import {
  deviceMayPrintReceipts,
  enqueueOriginalReceipt,
  printerLookup,
  type PrinterLookup,
} from "./receipt-print.js";
import { saleReceiptLookup } from "./staged-invoice-printer.js";
import { readSettledTicket } from "./till-sale.js";
import type { OriginConfig } from "./trading-context.js";

/**
 * Records that the just-issued `saleId` went to its customer no way, so the dashboard lists it as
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
      requestKey: `undelivered:${saleId}`,
      personId,
      medium: "receipt",
      failureCode: null,
    });
  });
}

/**
 * {@link recordReceiptUndelivered}, unless the issuing device can print the receipt: the till asks
 * for it, or the job that prints owed receipts queues it.
 */
export async function recordUndeliveredUnlessPrintable(
  tx: Transaction,
  cfg: OriginConfig,
  saleId: string,
  personId: string | null,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
): Promise<void> {
  const printable = await optionalDocument(
    tx,
    "recordReceiptUndelivered",
    saleId,
    async () => (await issuingPrinters(tx, cfg, saleId, printers)) !== undefined,
  );
  if (printable !== true) await recordReceiptUndelivered(tx, saleId, personId);
}

/**
 * Prints the receipt of a bill just issued to be left unpaid, on the device that recorded it, a
 * switched-off printer holding it until it is back on; otherwise records it as not delivered. A
 * staged email or A4 delivery stands unless it has already failed. The job that prints owed receipts
 * skips a departure's.
 */
export async function deliverDepartureReceipt(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: OriginConfig,
  {
    workingOrderId,
    saleId,
    personId,
  }: { workingOrderId: string; saleId: string; personId: string },
): Promise<void> {
  const printed = await optionalDocument(tx, "enqueueDepartureReceipt", saleId, async () => {
    if ((await deliveryStatuses(tx, saleId)).some((status) => status !== "failed")) return false;
    const printers = await issuingPrinters(
      tx,
      cfg,
      saleId,
      printerLookup(tx, cfg.origin, { whileSwitchedOff: true }),
    );
    if (printers === undefined) return false;
    const ticket = await readSettledTicket(backend, tx, cfg, workingOrderId);
    const made = await enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId, printers });
    return made !== "not_queued";
  });
  if (printed !== true) await recordReceiptUndelivered(tx, saleId, personId);
}

async function deliveryStatuses(tx: Transaction, saleId: string) {
  const rows = await tx
    .select({ status: invoiceDeliveries.status })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));
  return rows.map(({ status }) => status);
}

/** The sale's printer lookup when its device may print receipts and has a printer for this one,
 * switched off or not. */
async function issuingPrinters(
  tx: Transaction,
  cfg: OriginConfig,
  saleId: string,
  printers: PrinterLookup,
): Promise<PrinterLookup | undefined> {
  if (cfg.origin.source !== "device" || !(await deviceMayPrintReceipts(tx, cfg.origin.deviceId)))
    return undefined;
  const lookup = await saleReceiptLookup(tx, cfg, saleId, printers);
  return (await lookup("receipt", true)) === undefined ? undefined : lookup;
}
