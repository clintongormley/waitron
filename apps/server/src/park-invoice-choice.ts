import "./errors.js";
import { eq } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { invalid } from "./bill-allocation.js";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import { checkedInvoiceChoiceDelivery, isEmailDelivery } from "./invoice-choice-delivery.js";
import type { OriginConfig } from "./trading-context.js";

/** A park's invoice choice: a full invoice, shaped like the invoice-choice route's body. */
export interface ParkInvoiceChoice {
  invoiceType: "F1";
  recipient: unknown;
  delivery?: unknown;
}

export function parseParkInvoiceChoice(value: unknown): ParkInvoiceChoice | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("invoiceChoice");
  }
  const { invoiceType, recipient, delivery } = value as Record<string, unknown>;
  if (invoiceType !== "F1") throw invalid("invoiceType");
  return { invoiceType, recipient, delivery };
}

/** Saves how the invoice of an order this transaction opened is sent. The order's revision stays
 * as the park left it. */
export async function saveParkInvoiceDelivery(
  tx: Transaction,
  cfg: OriginConfig,
  orderId: string,
  choice: ParkInvoiceChoice,
  person: { personId?: string; invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean> },
): Promise<void> {
  const delivery = choice.delivery;
  if (delivery === undefined) return;
  const emailAvailable =
    isEmailDelivery(delivery) && (await person.invoiceEmailAvailable?.(tx)) === true;
  const invoiceDelivery = await checkedInvoiceChoiceDelivery(tx, {
    delivery,
    invoiceType: choice.invoiceType,
    source: { kind: "order", orderId },
    context:
      person.personId === undefined ? undefined : { personId: person.personId, emailAvailable },
    printers: () => readInvoicePrinterChoices(tx, cfg.origin),
    deviceId: cfg.origin.deviceId,
  });
  await tx.update(workingOrders).set({ invoiceDelivery }).where(eq(workingOrders.id, orderId));
}
