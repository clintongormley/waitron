import { readRefundDrawers } from "./drawer-close-reminders.js";
import "./errors.js";
import { inArray } from "drizzle-orm";
import { printers, receiptRollColumns, type Transaction } from "@waitron/db";
import type {
  BookingDocumentDelivery,
  BookingDocumentPrinters,
  BookingPaymentDelivery,
} from "@waitron/module";
import { AppError } from "@waitron/shared";
import { emailTransportNow } from "./corrective-delivery.js";
import { byName, readOfferedPrinters } from "./document-printer-offers.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import type { InvoicePrinter } from "./receipt-print.js";
import {
  readVenuePrinters,
  type VenuePrinterSet,
  type VenueReceiptPrinter,
} from "./venue-printers.js";

type EmailDeps = Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">;

/** The document a booking payment is issued as; each names the venue's own printer for it. */
export type BookingDocument = keyof VenuePrinterSet;

/** The venue's own printers; none when its choice cannot be read, so that a payment can still be
 * recorded. */
export async function venuePrintersOrNone(tx: Transaction): Promise<VenuePrinterSet> {
  try {
    return await readVenuePrinters(tx);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "settings.invalid") throw error;
    try {
      console.warn("receipt.optional_read_failed", {
        operation: "readVenuePrinters",
        code: error.code,
      });
    } catch {
      // A failing log must not stop the payment.
    }
    return {};
  }
}

/** The printers `document` may go to, by name: the switched-on ones that print it (an A4 printer
 * prints no receipt), and `own`, the venue's for it, even while switched off. */
async function printersFor(
  tx: Transaction,
  document: BookingDocument,
  own: InvoicePrinter | VenueReceiptPrinter | undefined,
) {
  const { printers: on } = await readOfferedPrinters(tx, null, document);
  const offered = document === "receipt" ? on.filter(({ kind }) => kind === "receipt") : on;
  const switchedOff = own !== undefined && !offered.some(({ id }) => id === own.id) ? own.id : null;
  const ids = offered.map(({ id }) => id);
  if (switchedOff !== null) ids.push(switchedOff);
  if (ids.length === 0) return [];
  // Both kinds: a full invoice prints on either; `offered` holds no A4 printer for a receipt.
  const rows = await tx
    .select({
      kind: printers.kind,
      id: printers.id,
      name: printers.name,
      hasCashDrawer: printers.hasCashDrawer,
      media: printers.media,
      // Null on an A4 printer; read only for a receipt printer.
      ...receiptRollColumns,
    })
    .from(printers)
    .where(inArray(printers.id, ids));
  return rows
    .map((row) => ({ ...row, opensDrawer: false, switchedOff: row.id === switchedOff }))
    .sort(byName);
}

type DocumentPrinter = Awaited<ReturnType<typeof printersFor>>[number];

function paperOf({
  kind,
  media,
  paperWidth,
}: DocumentPrinter): BookingDocumentPrinters["printers"][number]["paper"] {
  if (kind === "receipt") return paperWidth;
  return media === "na_letter_8.5x11in" ? "letter" : "a4";
}

const canEmail = async (tx: Transaction, deps: EmailDeps, departmentId: string | null) =>
  canEmailInvoice(tx, { kind: "department", departmentId }, await emailTransportNow(tx, deps));

/** The ways the document of a payment in `departmentId`'s name can go now. */
export async function readBookingPaymentDelivery(
  tx: Transaction,
  deps: EmailDeps,
  departmentId: string | null,
): Promise<BookingPaymentDelivery> {
  const venue = await venuePrintersOrNone(tx);
  const choices = async (document: BookingDocument): Promise<BookingDocumentPrinters> => {
    const own = venue[document];
    const offered = await printersFor(tx, document, own);
    return {
      printers: offered.map((printer) => ({
        id: printer.id,
        name: printer.name,
        paper: paperOf(printer),
        switchedOff: printer.switchedOff,
      })),
      startsOn: own?.id ?? (offered.length === 1 ? offered[0]!.id : null),
    };
  };
  return {
    drawers: await readRefundDrawers(tx),
    receipt: await choices("receipt"),
    invoice: await choices("invoice"),
    emailAvailable: await canEmail(tx, deps, departmentId),
  };
}

/** Refuses `delivery` unless {@link readBookingPaymentDelivery} offers it for `document` now; the
 * printer it names, if it names one. */
export async function checkBookingDelivery(
  tx: Transaction,
  deps: EmailDeps,
  departmentId: string | null,
  document: BookingDocument,
  delivery: BookingDocumentDelivery | null,
): Promise<DocumentPrinter | undefined> {
  if (delivery === null) return undefined;
  if (delivery.medium === "email") {
    if (await canEmail(tx, deps, departmentId)) return undefined;
    throw new AppError("invoice_delivery.email_unavailable", { field: "delivery.recipient" });
  }
  const own = (await venuePrintersOrNone(tx))[document];
  const offered = await printersFor(tx, document, own);
  const printer = offered.find(({ id }) => id === delivery.printerId);
  if (printer === undefined)
    throw new AppError("invoice_delivery.printer_invalid", { field: "delivery.printerId" });
  return printer;
}
