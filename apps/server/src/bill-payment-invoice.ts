import { refuseOverSimplifiedLimit } from "@waitron/core";
import type { billPayments, Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import type { Decimal } from "@waitron/shared";
import type { BillPaymentRequest } from "./bill-payment-types.js";
import type { OrderInvoiceChoice } from "./invoice-selection.js";
import { itemsInvoiceColumns } from "./pay-for-items-invoice.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  type InvoiceChoiceColumns,
  ownReceiptInvoiceColumns,
  readInvoiceChoiceColumns,
} from "./working-order-invoice.js";

/** The invoice choice a payment with its own receipt stores: the payer's, else the bill's as it
 * stands. */
export async function paymentInvoiceColumns(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: DeviceRequestConfig,
  billId: string,
  req: Pick<BillPaymentRequest, "invoice" | "invoiceEmailAvailable">,
  personId: string,
): Promise<InvoiceChoiceColumns> {
  if (req.invoice === undefined)
    return ownReceiptInvoiceColumns(await readInvoiceChoiceColumns(tx, billId));
  return itemsInvoiceColumns(tx, backend, cfg, billId, req.invoice, {
    personId,
    emailAvailable: req.invoiceEmailAvailable === true,
  });
}

/** Refuses a ticket for `applied` over the simplified-invoice limit, as its advance would issue one. */
export function refuseTicketOverLimit(
  cfg: Pick<DeviceRequestConfig, "simplifiedInvoiceLimit">,
  columns: Pick<InvoiceChoiceColumns, "recipientTaxId">,
  applied: Decimal,
): void {
  if (columns.recipientTaxId == null)
    refuseOverSimplifiedLimit(cfg.simplifiedInvoiceLimit, applied);
}

/** The invoice an own-receipt payment's advance is issued as: the choice stored on its row. */
export function paymentInvoiceChoice(
  payment: typeof billPayments.$inferSelect,
  receiptLocale: string | null,
): OrderInvoiceChoice {
  // bill_payments' insert trigger refuses an own-receipt row with no invoice type.
  if (payment.invoiceType === null)
    throw new Error(`bill payment ${payment.id} has its own receipt but no invoice type`);
  return {
    invoiceType: payment.invoiceType,
    recipientTaxId: payment.recipientTaxId,
    recipientIdentifierType: payment.recipientIdentifierType,
    recipientIdentifierCountryCode: payment.recipientIdentifierCountryCode,
    recipientLegalName: payment.recipientLegalName,
    recipientAddress: payment.recipientAddress,
    recipientCountryCode: payment.recipientCountryCode,
    receiptLocale,
  };
}
