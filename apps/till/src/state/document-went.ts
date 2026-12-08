import { officePrinterHoldText } from "../i18n/staff-notices.js";
import type { InvoiceDeliveryAttempt } from "../api/invoice-delivery-api.js";

/** Where the box's answer says a filed document went. A held office print carries Find a bill's
 * words for that hold when the answer names the printer. */
export type DocumentWent =
  | { way: "printed" | "printing" }
  | { way: "held"; hold: string | null }
  | { way: "emailed" | "emailing"; email: string }
  | { way: "failed" };

/** `delivery` sorted for an end line; null when it gives no way to tell: nothing sent, a send that
 * ended unknown, or an address this device is not shown. */
export function documentWent(delivery: InvoiceDeliveryAttempt | null): DocumentWent | null {
  if (delivery === null || delivery.status === "unknown") return null;
  if (delivery.status === "failed") return { way: "failed" };
  const done = delivery.status === "sent";
  if (delivery.medium === "email") {
    const email = delivery.invoiceRecipientEmail;
    return email === undefined ? null : { way: done ? "emailed" : "emailing", email };
  }
  const held = done ? null : delivery.printerHold;
  if (held === null) return { way: done ? "printed" : "printing" };
  const printer = delivery.printerName;
  return { way: "held", hold: printer === undefined ? null : officePrinterHoldText(printer, held) };
}
