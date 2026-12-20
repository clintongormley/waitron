import type { Transaction } from "@waitron/db";
import { sendFiledInvoice } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { optionalDocument } from "./optional-document.js";
import { enqueueOriginalReceipt } from "./receipt-print.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { receiptPrinterLookup } from "./staged-invoice-printer.js";
import type { OriginConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { venueInvoicePrinter, venueReceiptPrinter } from "./venue-printers.js";

/**
 * Queues filed receipt `saleId`'s original on the venue's receipt printer, which never opens a
 * drawer; records it as not delivered when none is set, or nothing was queued.
 */
export async function printOnVenueReceiptPrinter(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend">,
  cfg: OriginConfig,
  saleId: string,
  personId: string,
): Promise<void> {
  const queued = await optionalDocument(tx, "printOnVenuePrinter", saleId, async () => {
    const printer = await venueReceiptPrinter(tx);
    if (printer === undefined) return false;
    const made = await enqueueOriginalReceipt(
      tx,
      cfg,
      await readTransactionReceipt(deps.backend, tx, cfg, saleId),
      saleId,
      { personId, printers: receiptPrinterLookup(tx, cfg, printer) },
    );
    return typeof made === "object";
  });
  if (queued !== true) await recordReceiptUndelivered(tx, saleId, personId);
}

/**
 * Sends filed full invoice `saleId` to the venue's invoice printer by {@link sendFiledInvoice},
 * which records it as unsent when none is set.
 */
export async function printOnVenueInvoicePrinter(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: OriginConfig,
  saleId: string,
  personId: string,
): Promise<void> {
  const printer = await optionalDocument(tx, "printOnVenuePrinter", saleId, () =>
    venueInvoicePrinter(tx),
  );
  await sendFiledInvoice(
    tx,
    deps,
    cfg,
    { operation: "printOnVenuePrinter", requestKey: `issuance:${saleId}`, personId },
    saleId,
    printer === undefined ? undefined : { medium: "print", printerId: printer.id },
  );
}
