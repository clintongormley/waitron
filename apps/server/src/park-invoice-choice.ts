import "./errors.js";
import { eq } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import { checkedInvoiceChoiceDelivery, isEmailDelivery } from "./invoice-choice-delivery.js";
import type { OriginConfig } from "./trading-context.js";

/** A park's invoice choice, shaped like the invoice-choice route's body. */
export interface ParkInvoiceChoice {
  invoiceType: "F1" | "F2";
  recipient: unknown;
  delivery?: unknown;
}

export function parseParkInvoiceChoice(value: unknown): ParkInvoiceChoice | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError("management.request_invalid", { field: "invoiceChoice" });
  }
  const { invoiceType, recipient, delivery } = value as Record<string, unknown>;
  if (invoiceType !== "F1" && invoiceType !== "F2") {
    throw new AppError("management.request_invalid", { field: "invoiceType" });
  }
  // As the invoice-choice route refuses it (working-order-invoice.ts:154).
  if (invoiceType === "F2" && recipient !== null) {
    throw new AppError("management.request_invalid", { field: "recipient" });
  }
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
