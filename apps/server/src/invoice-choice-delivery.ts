import "./errors.js";
import type { Database, StagedInvoiceDelivery, Transaction } from "@waitron/db";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import {
  resolveInvoiceEmailContact,
  type InvoiceEmailContactSource,
} from "./invoice-email-contact.js";
import { optionalDocument } from "./optional-document.js";
import { usedSaleInvoiceDelivery } from "./staged-invoice-printer.js";
import type { InvoicePrinterChoice } from "./document-printer-offers.js";
import { AppError, isValidEmail } from "@waitron/shared";

export type InvoiceChoiceDeliveryContext = {
  personId: string;
  emailAvailable: boolean;
};

function invalid(field: string): never {
  throw new AppError("management.request_invalid", { field });
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isEmailDelivery(delivery: unknown): boolean {
  return object(delivery) && delivery.medium === "email";
}

/** Whether an invoice choice as sent names a delivery and neither a document type nor a customer. */
export function isDeliveryAlone(choice: {
  invoiceType?: unknown;
  recipient?: unknown;
  delivery?: unknown;
}): boolean {
  return (
    choice.delivery !== undefined &&
    choice.invoiceType === undefined &&
    choice.recipient === undefined
  );
}

/** Whether invoice email can be sent now, asked only when `delivery` emails the invoice. Read
 * through `db` with no write lock held, as the check can wait on the Cloud (`paidEmailRouting`). */
export async function invoiceEmailAvailableFor(
  db: Database,
  delivery: unknown,
  emailAvailable: ((tx: Transaction) => Promise<boolean>) | undefined,
): Promise<boolean> {
  return isEmailDelivery(delivery) && (await emailAvailable?.(db)) === true;
}

export async function checkedInvoiceChoiceDelivery(
  tx: Transaction,
  input: {
    delivery: unknown;
    invoiceType: "F1" | "F2";
    source: InvoiceEmailContactSource;
    context: InvoiceChoiceDeliveryContext | undefined;
    /** The printers the staging device may choose (`readInvoicePrinterChoices`); empty, or absent, when no device stages the choice, so a named printer is refused. */
    printers?: () => Promise<readonly InvoicePrinterChoice[]>;
    deviceId?: string | null;
  },
): Promise<StagedInvoiceDelivery | null> {
  const delivery = input.delivery;
  if (delivery === undefined) return null;
  if (!object(delivery)) invalid("delivery");
  const saving = typeof input.deviceId === "string" ? { deviceId: input.deviceId } : {};
  if (delivery.medium === "receipt") {
    if (delivery.printerId === undefined) return { medium: "receipt", ...saving };
    if (input.invoiceType !== "F1") invalid("delivery.medium");
    if (typeof delivery.printerId !== "string") invalid("delivery.printerId");
    const printer = (await input.printers?.())?.find(({ id }) => id === delivery.printerId);
    if (printer?.kind !== "receipt") throw new AppError("invoice_delivery.printer_invalid", {});
    return { medium: "receipt", printerId: printer.id, ...saving };
  }
  if (delivery.medium !== "email" && delivery.medium !== "a4") invalid("delivery.medium");
  if (delivery.medium === "a4") {
    if (input.invoiceType !== "F1") invalid("delivery.medium");
    if (typeof delivery.pagePrinterId !== "string") invalid("delivery.pagePrinterId");
    const printer = (await input.printers?.())?.find(({ id }) => id === delivery.pagePrinterId);
    if (printer?.kind !== "a4") {
      throw new AppError("invoice_delivery.printer_invalid", {});
    }
    if (input.context === undefined) invalid("personId");
    return {
      medium: "a4",
      pagePrinterId: printer.id,
      personId: input.context.personId,
      ...saving,
    };
  }
  if (typeof delivery.recipient !== "string" || !isValidEmail(delivery.recipient)) {
    invalid("delivery.recipient");
  }
  if (input.context?.emailAvailable !== true) {
    throw new AppError("invoice_delivery.email_unavailable", {});
  }
  const contact = await resolveInvoiceEmailContact(tx, input.source);
  if (contact === null) throw new AppError("invoice_delivery.email_unavailable", {});
  return {
    medium: "email",
    recipient: delivery.recipient.trim(),
    personId: input.context.personId,
  };
}

/** False means no non-paper choice, true means reserved, undefined means its optional attempt failed. */
export async function reserveStagedInvoiceDelivery(
  tx: Transaction,
  saleId: string,
): Promise<boolean | undefined> {
  return optionalDocument(tx, "reserveStagedInvoiceDelivery", saleId, async () => {
    const staged = await usedSaleInvoiceDelivery(tx, saleId);
    if (staged === null || staged.used.medium === "receipt") return false;
    const { used } = staged;
    const personId = staged.operatorId ?? used.personId ?? null;
    if (personId === null) invalid("operatorId");
    const requestKey = `issuance:${saleId}`;
    // A destination accepted with the draft may be disabled after the card was captured.
    await reserveInvoiceDelivery(
      tx,
      saleId,
      used.medium === "a4"
        ? { medium: "a4", pagePrinterId: used.pagePrinterId, requestKey, personId }
        : { medium: "email", recipient: used.recipient, requestKey, personId },
      { allowInactivePagePrinter: true },
    );
    return true;
  });
}
