import type { Transaction } from "@waitron/db";
import { sendFiledInvoice } from "./corrective-delivery.js";
import { readSaleDepartmentPrinter } from "./department-printers.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { optionalDocument } from "./optional-document.js";
import { enqueueOriginalReceipt } from "./receipt-print.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { receiptPrinterLookup, usedSaleInvoiceDelivery } from "./staged-invoice-printer.js";
import type { OriginConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { DevicePrinter, InvoicePrinter } from "./receipt-print.js";

/**
 * Queues filed receipt `saleId`'s original on `printer`, the venue's or the one staff chose, which
 * never opens a drawer, the job waiting while it is switched off; records it as not delivered when
 * there is none, or nothing was queued.
 */
export async function printOnVenueReceiptPrinter(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend">,
  cfg: OriginConfig,
  saleId: string,
  personId: string,
  printer: DevicePrinter | undefined,
): Promise<void> {
  const queued = await optionalDocument(tx, "printOnVenuePrinter", saleId, async () => {
    if (printer === undefined) return false;
    const made = await enqueueOriginalReceipt(
      tx,
      cfg,
      await readTransactionReceipt(deps.backend, tx, cfg, saleId),
      saleId,
      {
        personId,
        printers: receiptPrinterLookup(tx, cfg, printer, { whileSwitchedOff: true }),
      },
    );
    return typeof made === "object";
  });
  if (queued !== true) await recordReceiptUndelivered(tx, saleId, personId);
}

/**
 * {@link printOnVenueReceiptPrinter} on the receipt printer saved for full invoice `saleId`, while it
 * is on and the device that saved it may still choose it; otherwise on the receipt printer of the
 * department its receipt is headed with, or the venue's.
 */
export async function printOnDepartmentReceiptPrinter(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend">,
  cfg: OriginConfig,
  saleId: string,
  personId: string,
): Promise<void> {
  const printer = await optionalDocument(tx, "printOnVenuePrinter", saleId, async () => {
    const used = (await usedSaleInvoiceDelivery(tx, saleId, { asSaved: true }))?.used;
    const saved = used?.medium === "receipt" ? used.printer : undefined;
    return saved ?? readSaleDepartmentPrinter(tx, saleId);
  });
  await printOnVenueReceiptPrinter(tx, deps, cfg, saleId, personId, printer);
}

/**
 * Sends filed full invoice `saleId` to `printer`, the venue's or the one staff chose, by
 * {@link sendFiledInvoice}, the job waiting while it is switched off; recorded as unsent when there
 * is none, or nothing was queued.
 */
export async function printOnVenueInvoicePrinter(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: OriginConfig,
  saleId: string,
  personId: string,
  printer: InvoicePrinter | undefined,
): Promise<void> {
  await sendFiledInvoice(
    tx,
    deps,
    cfg,
    {
      operation: "printOnVenuePrinter",
      requestKey: `issuance:${saleId}`,
      personId,
      waitsOn: printer?.id,
    },
    saleId,
    printer === undefined ? undefined : { medium: "print", printerId: printer.id },
  );
}
