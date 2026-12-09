import { printerDetail } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import type {
  InvoiceDeliveryChoice,
  InvoiceDeliveryOptions,
  InvoicePrinterChoice,
} from "../api/invoice-delivery-api.js";
import type { InvoicePrinterOption } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { byDefaultThenName } from "./printer-order.js";

/** The Printer row of the device's own A4 invoice printer. */
export const OWN_A4 = "a4";

/** A printer in a till list of invoice or document printers; `own` is the device's own. */
export interface ListedPrinter {
  name: string;
  kind: "a4" | "receipt";
  own?: "invoice" | "receipt" | null;
}

const ownInvoice = (printer: ListedPrinter) => printer.own === "invoice";

/** The A4 printers: `first`, then the others by name. */
function a4Of<P extends ListedPrinter>(printers: readonly P[], first: (printer: P) => boolean) {
  return byDefaultThenName(
    printers.filter((printer) => printer.kind === "a4"),
    first,
  );
}

/** The receipt printers: `first`, then its own receipt printer, then the others by name. */
function receiptsOf<P extends ListedPrinter>(
  printers: readonly P[],
  first: (printer: P) => boolean,
) {
  const receipts = printers.filter((printer) => printer.kind === "receipt");
  return [
    ...receipts.filter(first),
    ...byDefaultThenName(
      receipts.filter((printer) => !first(printer)),
      (printer) => printer.own === "receipt",
    ),
  ];
}

/** The A4 printers offered: its own invoice printer first, then the others by name. */
export function a4Printers(options: InvoiceDeliveryOptions | null): InvoicePrinterChoice[] {
  return a4Of(options?.printers ?? [], ownInvoice);
}

/** The receipt printers offered: its own invoice printer, its own receipt printer, then the
 * others by name. */
export function receiptPrinters(options: InvoiceDeliveryOptions | null): InvoicePrinterChoice[] {
  return receiptsOf(options?.printers ?? [], ownInvoice);
}

/** Every printer list the till draws for an invoice or a document: under its heading, the A4
 * printers, then the receipt printers, each in {@link a4Of} and {@link receiptsOf} order, with
 * its paper in grey and a caption on the device's own. */
export function groupedPrinterOptions<P extends ListedPrinter>(
  printers: readonly P[],
  value: (printer: P) => string,
  first: (printer: P) => boolean = ownInvoice,
): InvoicePrinterOption[] {
  const caption = (printer: P) =>
    printer.own === "invoice"
      ? { description: t("invoice.own_printer") }
      : printer.own === "receipt"
        ? { description: t("invoice.own_receipt_printer") }
        : {};
  const row = (printer: P, group: string) => ({
    value: value(printer),
    label: printer.name,
    group,
    trailing: printerDetail(currentLocale(), { paper: printer.kind }),
    ...caption(printer),
  });
  return [
    ...a4Of(printers, first).map((printer) => row(printer, t("invoice.printers_a4"))),
    ...receiptsOf(printers, first).map((printer) => row(printer, t("invoice.printers_receipt"))),
  ];
}

/** Receipt paper without a printer named: listed only when none of its own is offered by name. */
export function plainReceipt(options: InvoiceDeliveryOptions | null): boolean {
  return !receiptPrinters(options).some((printer) => printer.own !== null);
}

export function printerRow(printer: InvoicePrinterChoice): string {
  return printer.own === "invoice" && printer.kind === "a4" ? OWN_A4 : printer.id;
}

/** Under its heading, each A4 printer by name, then each receipt printer by name, or receipt
 * paper; each printer's paper follows its name in grey, open and closed. */
export function invoicePrinterOptions(
  options: InvoiceDeliveryOptions | null,
): InvoicePrinterOption[] {
  const plain = {
    value: "receipt",
    label: t("invoice.delivery_receipt"),
    group: t("invoice.printers_receipt"),
  };
  return [
    ...groupedPrinterOptions(options?.printers ?? [], printerRow),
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
