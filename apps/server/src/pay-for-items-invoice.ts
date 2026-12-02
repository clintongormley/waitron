import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { RecipientIdentifierType } from "@waitron/country";
import {
  saleReissues,
  sales,
  withTransaction,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { invalid } from "./bill-allocation.js";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import {
  checkedInvoiceChoiceDelivery,
  isEmailDelivery,
  type InvoiceChoiceDeliveryContext,
} from "./invoice-choice-delivery.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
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

/**
 * The bills of `billIds` whose items Pay for items moves to a new bill that starts as a full
 * invoice to their customer: a printed bill whose invoice names a customer, which is reopened as
 * a full invoice to that customer first (`invoicedCustomer`), and an open bill reopened from a
 * printed one and set for a full invoice, whose choice `moveDishes` copies to the new bill. One
 * statement whatever the number of bills, writing nothing.
 */
export async function itemsStartAsFullInvoice(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Set<string>> {
  if (billIds.length === 0) return new Set();
  const target = alias(sales, "target");
  const replacement = alias(sales, "replacement");
  const rows = await tx
    .select({
      id: workingOrders.id,
      status: workingOrders.status,
      reopenedFrom: workingOrders.reopenedFrom,
      invoiceType: workingOrders.invoiceType,
      printed: sales.id,
      customer: sql<
        string | null
      >`coalesce(${replacement.counterpartyTaxId}, ${target.counterpartyTaxId})`,
    })
    .from(workingOrders)
    .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    // As `correctionTargetFor`: a reissued receipt answers its full invoice, then its replacement.
    .leftJoin(
      saleReissues,
      eq(
        saleReissues.originalSaleId,
        sql`case when ${sales.replacesOriginal} = 1 then ${sales.correctsSaleId} else ${sales.id} end`,
      ),
    )
    .leftJoin(target, eq(target.id, sql`coalesce(${saleReissues.invoiceSaleId}, ${sales.id})`))
    .leftJoin(
      replacement,
      and(eq(replacement.correctsSaleId, target.id), eq(replacement.replacesOriginal, true)),
    )
    .where(inArray(workingOrders.id, [...billIds]));
  return new Set(
    rows.flatMap((bill) => {
      const full =
        bill.status === "placed" && bill.printed !== null
          ? bill.customer !== null
          : (bill.status === "open" || bill.status === "placed") &&
            bill.reopenedFrom !== null &&
            bill.invoiceType === "F1";
      return full ? [bill.id] : [];
    }),
  );
}

/**
 * `choice` checked before anything moves; refused as `management.request_invalid` unless the items
 * of `fromBillId` start as a full invoice ({@link itemsStartAsFullInvoice}).
 */
export async function checkItemsInvoice(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  choice: ItemsInvoiceChoice,
  context: InvoiceChoiceDeliveryContext,
): Promise<CheckedItemsInvoice> {
  if (!(await itemsStartAsFullInvoice(tx, [fromBillId])).has(fromBillId)) throw invalid("invoice");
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
