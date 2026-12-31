import { payPrinterOf } from "../state/pay-equipment.js";
import type { PayDeviceSheetInputs } from "./pay-device-sheet.js";
import type { TillApi } from "../api/client.js";
import { fill, t } from "../i18n/t.js";
import {
  deliveryWords,
  readTicketInvoiceDelivery,
  readTicketReceiptPrint,
  shouldRereadDelivery,
} from "../screens/ticket-delivery.js";

export interface PaidAdvance {
  amount: string;
  reader: string;
  failed?: boolean;
  billId: string;
  paymentId: string;
  line: string;
}

export async function bookingDeliveryStatus(
  api: TillApi,
  id: string,
  email: boolean,
  full: boolean,
) {
  let line: string | undefined;
  let pending = false;
  let failed = false;
  const target = { id, transaction: false };
  try {
    if (email) {
      const delivery = await readTicketInvoiceDelivery(api, target, full);
      const attempt = delivery?.current;
      if (attempt) line = deliveryWords(attempt, false, true, !full);
      failed = attempt?.status === "failed";
      pending = !attempt || shouldRereadDelivery(delivery, full, true, false);
    } else {
      const receipt = await readTicketReceiptPrint(api, target);
      failed = receipt.status === "failed";
      if (receipt.status === "done")
        line = receipt.printerName
          ? fill(t(full ? "paid.invoice_printed" : "paid.receipt_printed"), {
              printer: receipt.printerName,
            })
          : t(full ? "paid.invoice_printed_unnamed" : "paid.receipt_printed_unnamed");
      else if (receipt.status === "failed")
        line = t(full ? "invoice.print_failed" : "paid.receipt_failed");
      else if (receipt.status !== "not_queued") {
        pending = true;
        line = t(full ? "invoice.print_queued" : "paid.receipt_printing");
      }
    }
  } catch {
    pending = true;
  }
  return { line: line ?? t("invoice.delivery_unknown"), pending, failed };
}

export function bookingPrinter(devices: PayDeviceSheetInputs) {
  const printer = payPrinterOf(devices.equipment);
  return (printer.kind === "ready" || printer.kind === "switched_off") &&
    devices.capabilities.includes("print-receipt")
    ? printer
    : undefined;
}
