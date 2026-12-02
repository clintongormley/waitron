import { eq } from "drizzle-orm";
import type { RecipientIdentifierType } from "@waitron/country";
import { withTransaction, workingOrders, type Database, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { invalid } from "./bill-allocation.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import {
  checkedInvoiceChoiceDelivery,
  isEmailDelivery,
  type InvoiceChoiceDeliveryContext,
} from "./invoice-choice-delivery.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
import { invoicedCustomer } from "./split-after-print.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

/** The invoice the person paid out by Pay for items gets, when it is not the source bill's. */
export type ItemsInvoiceChoice =
  | { invoiceType: "F2" }
  | {
      invoiceType: "F1";
      recipient: {
        identifierType?: RecipientIdentifierType;
        identifierCountryCode?: string;
        taxId: string;
        legalName: string;
        address: string;
        countryCode: string;
      };
      delivery?: unknown;
    };

/** The columns {@link applyItemsInvoice} writes to the new bill. */
export type CheckedItemsInvoice = Pick<
  typeof workingOrders.$inferInsert,
  | "invoiceType"
  | "invoiceDelivery"
  | "recipientTaxId"
  | "recipientLegalName"
  | "recipientAddress"
  | "recipientCountryCode"
  | "recipientIdentifierType"
  | "recipientIdentifierCountryCode"
>;

/** Whether the printed bill `printedId` was issued as a full invoice. */
export async function printedFullInvoice(tx: Transaction, printedId: string): Promise<boolean> {
  const invoice = await readOrderInvoice(tx, printedId);
  return invoice !== undefined && (await invoicedCustomer(tx, invoice.id)).recipient !== null;
}

/** Whether `billId` is a printed full invoice, or open and reopened from one. */
async function fromFullInvoice(tx: Transaction, billId: string): Promise<boolean> {
  const [bill] = await tx
    .select({ status: workingOrders.status, reopenedFrom: workingOrders.reopenedFrom })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const printedId =
    bill?.status === "placed" ? billId : bill?.status === "open" ? bill.reopenedFrom : null;
  if (printedId === null || printedId === undefined) return false;
  return printedFullInvoice(tx, printedId);
}

/**
 * `choice` checked before anything moves; refused as `management.request_invalid` unless
 * `fromBillId` is a printed full invoice or a bill reopened from one.
 */
export async function checkItemsInvoice(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  choice: ItemsInvoiceChoice,
  context: InvoiceChoiceDeliveryContext,
): Promise<CheckedItemsInvoice> {
  if (!(await fromFullInvoice(tx, fromBillId))) throw invalid("invoice");
  const recipient =
    choice.invoiceType === "F1" ? checkedInvoiceRecipient(backend, choice.recipient) : null;
  const invoiceDelivery = await checkedInvoiceChoiceDelivery(tx, {
    delivery: choice.invoiceType === "F1" ? choice.delivery : undefined,
    invoiceType: choice.invoiceType,
    source: { kind: "order", orderId: fromBillId },
    context,
    printers: () => readInvoicePrinterChoices(tx, cfg.origin),
    deviceId: cfg.origin.deviceId,
  });
  return {
    invoiceType: choice.invoiceType,
    invoiceDelivery,
    recipientTaxId: recipient?.taxId ?? null,
    recipientLegalName: recipient?.legalName ?? null,
    recipientAddress: recipient?.address ?? null,
    recipientCountryCode: recipient?.countryCode ?? null,
    recipientIdentifierType: recipient?.identifierType ?? null,
    recipientIdentifierCountryCode: recipient?.identifierCountryCode ?? null,
  };
}

export async function applyItemsInvoice(
  tx: Transaction,
  billId: string,
  checked: CheckedItemsInvoice,
): Promise<void> {
  await tx.update(workingOrders).set(checked).where(eq(workingOrders.id, billId));
}

/** A request body's `invoice`, its recipient and delivery left for {@link checkItemsInvoice}. */
export function parseItemsInvoice(value: unknown): ItemsInvoiceChoice | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid("invoice");
  const choice = value as Record<string, unknown>;
  if (choice.invoiceType === "F2") {
    if (choice.recipient != null) throw invalid("recipient");
    if (choice.delivery !== undefined) throw invalid("delivery");
    return { invoiceType: "F2" };
  }
  if (choice.invoiceType !== "F1") throw invalid("invoiceType");
  return {
    invoiceType: "F1",
    recipient: choice.recipient as Extract<ItemsInvoiceChoice, { invoiceType: "F1" }>["recipient"],
    ...(choice.delivery === undefined ? {} : { delivery: choice.delivery }),
  };
}

/** Whether invoice email can be sent now, for an `invoice` choice that emails it. */
export interface ItemsInvoiceContext {
  emailAvailable: boolean;
}

/** {@link ItemsInvoiceContext}, asked only when `choice` emails the invoice. */
export async function itemsInvoiceContext(
  db: Database,
  choice: ItemsInvoiceChoice | undefined,
  emailAvailable: ((tx: Transaction) => Promise<boolean>) | undefined,
): Promise<ItemsInvoiceContext> {
  if (choice?.invoiceType !== "F1" || !isEmailDelivery(choice.delivery))
    return { emailAvailable: false };
  return {
    emailAvailable: (await withTransaction(db, async (tx) => emailAvailable?.(tx))) === true,
  };
}
