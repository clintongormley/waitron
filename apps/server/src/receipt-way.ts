import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { deviceMayPrintReceipts, printerLookup, type PrinterLookup } from "./receipt-print.js";
import { savedDelivery, usedInvoiceDelivery, usedReceiptLookup } from "./staged-invoice-printer.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { InvoiceChoiceColumns } from "./working-order-invoice.js";
import "./errors.js";

/**
 * Refuses `receipt.printer_required` unless a receipt or invoice `cfg`'s device issues as `staged`
 * is emailed, goes to an A4 printer, or prints on a receipt printer the device may use. A
 * switched-off printer counts: the original waits for it.
 */
export async function requireReceiptWay(
  tx: Transaction,
  cfg: Pick<DeviceRequestConfig, "origin">,
  staged: Pick<InvoiceChoiceColumns, "invoiceType" | "invoiceDelivery">,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
): Promise<void> {
  const { deviceId } = cfg.origin;
  const saved = savedDelivery(staged.invoiceType === "F1", staged.invoiceDelivery ?? null);
  const used = saved === null ? null : await usedInvoiceDelivery(tx, saved, deviceId);
  if (used !== null && used.medium !== "receipt") return;
  if (
    (await deviceMayPrintReceipts(tx, deviceId)) &&
    (await usedReceiptLookup(tx, cfg, used, printers)("receipt", true)) !== undefined
  )
    return;
  throw new AppError("receipt.printer_required", {});
}

/** Whether a receipt's corrective prints now at `cfg`'s device: its profile may print receipts and
 * its receipt printer is switched on. */
export async function correctiveReceiptPrints(
  tx: Transaction,
  { origin }: Pick<DeviceRequestConfig, "origin">,
): Promise<boolean> {
  return (
    (await deviceMayPrintReceipts(tx, origin.deviceId)) &&
    (await printerLookup(tx, origin)("receipt")) !== undefined
  );
}
