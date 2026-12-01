import { t } from "../i18n/t.js";
import type {
  InvoiceDeliveryChoice,
  InvoiceDeliveryOptions,
  InvoicePrinterChoice,
} from "../api/invoice-delivery-api.js";
import type { InvoicePrinterOption } from "../widgets/invoice-details-fields.js";

/** The Printer row of the device's own A4 invoice printer. */
export const OWN_A4 = "a4";

/** The A4 printers offered: its own invoice printer first, then the others in the server's order. */
export function a4Printers(options: InvoiceDeliveryOptions | null): InvoicePrinterChoice[] {
  const printers = (options?.printers ?? []).filter((printer) => printer.kind === "a4");
  return [
    ...printers.filter((printer) => printer.own === "invoice"),
    ...printers.filter((printer) => printer.own !== "invoice"),
  ];
}

/** The receipt printers offered: its own invoice printer, its own receipt printer, then the
 * others in the server's order. */
export function receiptPrinters(options: InvoiceDeliveryOptions | null): InvoicePrinterChoice[] {
  const printers = (options?.printers ?? []).filter((printer) => printer.kind === "receipt");
  return (["invoice", "receipt", null] as const).flatMap((own) =>
    printers.filter((printer) => printer.own === own),
  );
}

/** Receipt paper without a printer named: listed only when none of its own is offered by name. */
export function plainReceipt(options: InvoiceDeliveryOptions | null): boolean {
  return !receiptPrinters(options).some((printer) => printer.own !== null);
}

export function printerRow(printer: InvoicePrinterChoice): string {
  return printer.own === "invoice" && printer.kind === "a4" ? OWN_A4 : printer.id;
}

/** Under its heading, each A4 printer by name, closed as "{name} (A4)"; then each receipt
 * printer by name, closed as "{name} (receipt)", or receipt paper. */
export function invoicePrinterOptions(
  options: InvoiceDeliveryOptions | null,
  handheld: boolean,
): InvoicePrinterOption[] {
  const a4 = t("invoice.printers_a4");
  const receipts = t("invoice.printers_receipt");
  const own = t(handheld ? "invoice.own_printer_phone" : "invoice.own_printer_till");
  const ownReceipt = t(
    handheld ? "invoice.own_receipt_printer_phone" : "invoice.own_receipt_printer_till",
  );
  const plain = { value: "receipt", label: t("invoice.delivery_receipt"), group: receipts };
  return [
    ...a4Printers(options).map((printer) => ({
      value: printerRow(printer),
      label: printer.name,
      group: a4,
      valueLabel: t("invoice.printer_a4").replace("{printer}", () => printer.name),
      ...(printer.own === "invoice" ? { description: own } : {}),
    })),
    ...receiptPrinters(options).map((printer) => ({
      value: printer.id,
      label: printer.name,
      group: receipts,
      valueLabel: t("invoice.printer_receipt").replace("{printer}", () => printer.name),
      ...(printer.own === "invoice" ? { description: own } : {}),
      ...(printer.own === "receipt" ? { description: ownReceipt } : {}),
    })),
    ...(plainReceipt(options) ? [plain] : []),
  ];
}

/** The printer behind Printer row `value`; undefined for receipt paper or a row not offered. */
export function rowPrinter(
  options: InvoiceDeliveryOptions | null,
  value: string,
): InvoicePrinterChoice | undefined {
  return (
    a4Printers(options).find((printer) => printerRow(printer) === value) ??
    receiptPrinters(options).find((printer) => printer.id === value)
  );
}

/** The Printer row of printer `id`; undefined for a printer not offered. */
export function printerRowOf(
  options: InvoiceDeliveryOptions | null,
  id: string,
): string | undefined {
  const offered = [...a4Printers(options), ...receiptPrinters(options)];
  const printer = offered.find((each) => each.id === id);
  return printer === undefined ? undefined : printerRow(printer);
}

/** What Printer row `value` sends; undefined for a row not offered. */
export function rowDelivery(
  options: InvoiceDeliveryOptions | null,
  value: string,
): InvoiceDeliveryChoice | undefined {
  const printer = rowPrinter(options, value);
  if (printer?.kind === "a4") return { medium: "a4", pagePrinterId: printer.id };
  if (printer !== undefined) return { medium: "receipt", printerId: printer.id };
  return value === "receipt" && plainReceipt(options) ? { medium: "receipt" } : undefined;
}
