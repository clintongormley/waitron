import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { correctionTargetsFor } from "@waitron/core";
import { sales, workingOrders, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { saleId as brandSaleId } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { isDeliveryAlone, type InvoiceChoiceDeliveryContext } from "./invoice-choice-delivery.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  invoiceChoiceColumns,
  type InvoiceChoiceColumns,
  type InvoiceChoiceRequest,
  orderInvoiceDelivery,
  readInvoiceChoiceColumns,
} from "./working-order-invoice.js";
import "./errors.js";

/** The invoice the person paid out by Pay for items gets, when it is not the source bill's. */
export type ItemsInvoiceChoice =
  | { invoiceType: "F2"; delivery?: unknown }
  | {
      invoiceType: "F1";
      recipient: NonNullable<InvoiceChoiceRequest["recipient"]>;
      delivery?: unknown;
    };

/** A request's invoice choice: {@link ItemsInvoiceChoice}, or a delivery alone, the invoice keeping
 * its bill's document type and customer. */
export type RequestedItemsInvoice =
  ItemsInvoiceChoice | { invoiceType?: undefined; delivery: unknown };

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
 * invoice to that customer first (`invoicedCustomer`); and any other open or placed bill reopened
 * from a printed one and set for a full invoice, whose choice `moveDishes` copies to the new bill.
 * Reads nothing unless a placed bill has a sale.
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
  return new Set(
    bills.flatMap((bill) => {
      const full =
        bill.status === "placed" && bill.saleId !== null
          ? namesCustomer.has(targets.get(brandSaleId(bill.saleId))!)
          : (bill.status === "open" || bill.status === "placed") &&
            bill.reopenedFrom !== null &&
            bill.invoiceType === "F1";
      return full ? [bill.id] : [];
    }),
  );
}

async function readItemsBillFacts(tx: Transaction, billId: string): Promise<ItemsBillFacts[]> {
  return tx
    .select({
      id: workingOrders.id,
      status: workingOrders.status,
      reopenedFrom: workingOrders.reopenedFrom,
      invoiceType: workingOrders.invoiceType,
      saleId: sales.id,
    })
    .from(workingOrders)
    .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, billId));
}

/**
 * `choice` checked before anything moves; refused as `management.request_invalid` unless it is a
 * receipt with a delivery or the items of `fromBillId` start as a full invoice
 * ({@link itemsStartAsFullInvoice}).
 */
export async function checkItemsInvoice(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  choice: ItemsInvoiceChoice,
  context: InvoiceChoiceDeliveryContext,
): Promise<InvoiceChoiceColumns> {
  // A receipt sent somewhere is a choice on any bill; which kind of invoice only on one of these.
  if (choice.invoiceType === "F1" || choice.delivery === undefined) {
    const facts = await readItemsBillFacts(tx, fromBillId);
    if (!(await itemsStartAsFullInvoice(tx, facts)).has(fromBillId)) throw invalid("invoice");
  }
  return itemsInvoiceColumns(tx, backend, cfg, fromBillId, choice, context);
}

/** {@link InvoiceChoiceColumns} for `choice` on `billId`, its recipient and delivery checked. */
export function itemsInvoiceColumns(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: DeviceRequestConfig,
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
      : { invoiceType: "F2", recipient: null, delivery: choice.delivery },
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

/** Sends the invoice of `billId`, the bill the items moved to, as `delivery` asks, checked for the
 * document type that bill starts as. */
export async function applyItemsDelivery(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  billId: string,
  delivery: unknown,
  context: InvoiceChoiceDeliveryContext,
): Promise<void> {
  const { invoiceType } = await readInvoiceChoiceColumns(tx, billId);
  const invoiceDelivery = await orderInvoiceDelivery(
    tx,
    cfg,
    billId,
    { invoiceType, delivery },
    context,
  );
  await tx.update(workingOrders).set({ invoiceDelivery }).where(eq(workingOrders.id, billId));
}

/** A request body's `invoice`, its recipient and delivery left for {@link checkItemsInvoice} or
 * {@link applyItemsDelivery}. */
export function parseItemsInvoice(value: unknown): RequestedItemsInvoice | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid("invoice");
  const choice = value as Record<string, unknown>;
  if (isDeliveryAlone(choice)) return { delivery: choice.delivery };
  if (choice.invoiceType === "F2") {
    if (choice.recipient != null) throw invalid("recipient");
    return {
      invoiceType: "F2",
      ...(choice.delivery === undefined ? {} : { delivery: choice.delivery }),
    };
  }
  if (choice.invoiceType !== "F1") throw invalid("invoiceType");
  return {
    invoiceType: "F1",
    recipient: choice.recipient as Extract<ItemsInvoiceChoice, { invoiceType: "F1" }>["recipient"],
    ...(choice.delivery === undefined ? {} : { delivery: choice.delivery }),
  };
}

/** The delivery `choice` asks for, if any. */
export function itemsInvoiceDelivery(choice: RequestedItemsInvoice | undefined): unknown {
  return choice?.delivery;
}
