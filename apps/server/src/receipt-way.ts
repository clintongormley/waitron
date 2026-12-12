import { and, eq } from "drizzle-orm";
import { isA4Printer, printers as printerRows, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  deviceMayPrintReceipts,
  printerLookup,
  resolveReceiptPrinter,
  type PrinterLookup,
} from "./receipt-print.js";
import { usedReceiptLookup, usedSavedDelivery } from "./staged-invoice-printer.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { InvoiceChoiceColumns } from "./working-order-invoice.js";
import "./errors.js";

/**
 * Refuses `receipt.printer_required` unless a receipt or invoice `cfg`'s device issues as `staged`
 * is emailed, goes to an A4 printer, or prints on a receipt printer the device may use. The device's
 * own receipt printer counts while switched off: the original prints if it is switched on within a
 * day. A switched-off A4 one does not, as an invoice sent there is only recorded as undelivered
 * (`reserveInvoiceDelivery`).
 */
export async function requireReceiptWay(
  tx: Transaction,
  cfg: Pick<DeviceRequestConfig, "origin">,
  staged: Pick<InvoiceChoiceColumns, "invoiceType" | "invoiceDelivery">,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
): Promise<void> {
  const { deviceId } = cfg.origin;
  const used = await usedSavedDelivery(
    tx,
    staged.invoiceType === "F1",
    staged.invoiceDelivery ?? null,
    deviceId,
  );
  if (used?.medium === "email") return;
  if (used?.medium === "a4" && (await a4PrinterOn(tx, used.pagePrinterId))) return;
  if (
    (await deviceMayPrintReceipts(tx, deviceId)) &&
    (await usedReceiptLookup(tx, cfg, used, printers)("receipt", true)) !== undefined
  )
    return;
  throw new AppError("receipt.printer_required", {});
}

async function a4PrinterOn(tx: Transaction, id: string): Promise<boolean> {
  const [printer] = await tx
    .select({ id: printerRows.id })
    .from(printerRows)
    .where(and(isA4Printer(), eq(printerRows.id, id), eq(printerRows.active, true)));
  return printer !== undefined;
}

/** Whether a receipt's corrective prints now at `cfg`'s device: its profile may print receipts and
 * its receipt printer is switched on. */
export async function correctiveReceiptPrints(
  tx: Transaction,
  { origin }: Pick<DeviceRequestConfig, "origin">,
): Promise<boolean> {
  return (
    (await deviceMayPrintReceipts(tx, origin.deviceId)) &&
    (await resolveReceiptPrinter(tx, origin)) !== undefined
  );
}
