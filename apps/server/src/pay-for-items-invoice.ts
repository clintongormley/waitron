import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { correctionTargetsFor } from "@waitron/core";
import { sales, workingOrders, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { saleId as brandSaleId } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import type { InvoiceChoiceDeliveryContext } from "./invoice-choice-delivery.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
import type { ActingConfig } from "./acting-person.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readReopenedChoices } from "./reopened-choices.js";
import { billsAwaitingAnother } from "./waiting-customer.js";
import {
  INVOICE_CHOICE_SELECT,
  invoiceChoiceColumns,
  type InvoiceChoiceColumns,
  type InvoiceChoiceRequest,
} from "./working-order-invoice.js";
import "./errors.js";

/** The invoice the person paid out by Pay for items gets, when it is not the source bill's. */
export type ItemsInvoiceChoice =
  | { invoiceType: "F2" }
  | {
      invoiceType: "F1";
      recipient: NonNullable<InvoiceChoiceRequest["recipient"]>;
      delivery?: unknown;
    };

/** What {@link itemsStartAsFullInvoice} reads of a bill. */
export interface ItemsBillFacts {
  id: string;
  status: (typeof workingOrders.$inferSelect)["status"];
  reopenedFrom: string | null;
  invoiceType: (typeof workingOrders.$inferSelect)["invoiceType"];
  /** The sale the bill issued. */
  saleId: string | null;
}

/**
 * The bills of `bills` whose items Pay for items moves to a new bill that starts as a full
 * invoice: a placed bill with a sale whose correction target names a customer, reopened as a full
 * invoice to that customer first (`invoicedCustomer`); and any other open or placed bill that was
 * reopened, either as a copy set for a full invoice or in place, when `readReopenedChoices` names a
 * customer for it, whose type and customer `moveDishes` gives the new bill. While another
 * customer waits on a bill its items start as a receipt. Reads nothing unless a placed bill has a
 * sale, or a reopened one would start its items so.
 */
export async function itemsStartAsFullInvoice(
  tx: Transaction,
  bills: readonly ItemsBillFacts[],
): Promise<Set<string>> {
  const printed = bills.flatMap((bill) =>
    bill.status === "placed" && bill.saleId !== null ? [brandSaleId(bill.saleId)] : [],
  );
  const targets = await correctionTargetsFor(tx, printed);
  const named =
    targets.size === 0
      ? []
      : await tx
          .select({ id: sales.id })
          .from(sales)
          .where(
            and(
              inArray(sales.id, [...new Set(targets.values())]),
              isNotNull(sales.counterpartyTaxId),
            ),
          );
  const namesCustomer = new Set(named.map((sale) => sale.id));
  const full = bills.flatMap((bill) => {
    const starts =
      bill.status === "placed" && bill.saleId !== null
        ? namesCustomer.has(targets.get(brandSaleId(bill.saleId))!)
        : (bill.status === "open" || bill.status === "placed") &&
          // An open bill with a sale is one reopened in place.
          (bill.reopenedFrom !== null || bill.saleId !== null) &&
          bill.invoiceType === "F1";
    return starts ? [bill.id] : [];
  });
  const another = await billsAwaitingAnother(tx, full);
  return new Set(full.filter((id) => !another.has(id)));
}

async function readItemsBillFacts(tx: Transaction, billId: string): Promise<ItemsBillFacts[]> {
  const bills = await tx
    .select({
      id: workingOrders.id,
      status: workingOrders.status,
      reopenedFrom: workingOrders.reopenedFrom,
      ...INVOICE_CHOICE_SELECT,
      saleId: sales.id,
    })
    .from(workingOrders)
    .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, billId));
  const reopened = await readReopenedChoices(tx, bills);
  return bills.map((bill) => ({ ...bill, ...reopened.get(bill.id) }));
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
): Promise<InvoiceChoiceColumns> {
  const facts = await readItemsBillFacts(tx, fromBillId);
  if (!(await itemsStartAsFullInvoice(tx, facts)).has(fromBillId)) throw invalid("invoice");
  return itemsInvoiceColumns(tx, backend, cfg, fromBillId, choice, context);
}

/** {@link InvoiceChoiceColumns} for `choice` on `billId`, its recipient and delivery checked. */
export function itemsInvoiceColumns(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: ActingConfig,
  billId: string,
  choice: ItemsInvoiceChoice,
  context: InvoiceChoiceDeliveryContext,
): Promise<InvoiceChoiceColumns> {
  return invoiceChoiceColumns(
    tx,
    cfg,
    billId,
    choice.invoiceType === "F1"
      ? {
          invoiceType: "F1",
          recipient: checkedInvoiceRecipient(backend, choice.recipient),
          delivery: choice.delivery,
        }
      : { invoiceType: "F2", recipient: null, delivery: undefined },
    context,
  );
}

export async function applyItemsInvoice(
  tx: Transaction,
  billId: string,
  checked: InvoiceChoiceColumns,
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

/** The delivery `choice` asks for, if any. */
export function itemsInvoiceDelivery(choice: ItemsInvoiceChoice | undefined): unknown {
  return choice?.invoiceType === "F1" ? choice.delivery : undefined;
}
