import type { billPayments, Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import type { Decimal } from "@waitron/shared";
import type { BillPaymentRequest } from "./bill-payment-types.js";
import { selectOrderInvoice, type OrderInvoiceChoice } from "./invoice-selection.js";
import { itemsInvoiceColumns } from "./pay-for-items-invoice.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  type InvoiceChoiceColumns,
  orderInvoiceDelivery,
  ownReceiptInvoiceColumns,
  readInvoiceChoiceColumns,
} from "./working-order-invoice.js";

/** The invoice choice a payment with its own receipt stores: the payer's, else the bill's as it
 * stands, sent as the payer asks when they ask only that. Selected for `applied` as its advance will
 * be ({@link paymentInvoiceChoice}), so a ticket over the simplified-invoice limit, or a type the box
 * has no live series for, is refused before any money is taken. */
export async function paymentInvoiceColumns(
  tx: Transaction,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
  cfg: DeviceRequestConfig,
  billId: string,
  req: Pick<BillPaymentRequest, "invoice" | "invoiceEmailAvailable">,
  personId: string,
  applied: Decimal,
): Promise<InvoiceChoiceColumns> {
  const { invoice } = req;
  const context = { personId, emailAvailable: req.invoiceEmailAvailable === true };
  let columns: InvoiceChoiceColumns;
  if (invoice?.invoiceType !== undefined) {
    columns = await itemsInvoiceColumns(tx, backend, cfg, billId, invoice, context);
  } else {
    const bill = ownReceiptInvoiceColumns(await readInvoiceChoiceColumns(tx, billId));
    const asked = { invoiceType: bill.invoiceType, delivery: invoice?.delivery };
    columns =
      invoice === undefined
        ? bill
        : { ...bill, invoiceDelivery: await orderInvoiceDelivery(tx, cfg, billId, asked, context) };
  }
  await selectOrderInvoice(tx, backend, cfg, billId, applied, {
    invoiceType: columns.invoiceType!,
    recipientTaxId: columns.recipientTaxId ?? null,
    recipientIdentifierType: columns.recipientIdentifierType ?? null,
    recipientIdentifierCountryCode: columns.recipientIdentifierCountryCode ?? null,
    recipientLegalName: columns.recipientLegalName ?? null,
    recipientAddress: columns.recipientAddress ?? null,
    recipientCountryCode: columns.recipientCountryCode ?? null,
    receiptLocale: null,
  });
  return columns;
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
