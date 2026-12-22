import { billPayments, type Transaction } from "@waitron/db";
import { eq } from "drizzle-orm";
import type { PaymentRow } from "./bill-payment-rows.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import type { TradingContext } from "./trading-context.js";

export interface CustomerPaymentConfig extends TradingContext {
  origin: { source: "customer"; deviceId: null };
  customerPayment: PaymentRow;
}

export async function emailCustomerReceipt(tx: Transaction, saleId: string, payment: PaymentRow) {
  await reserveInvoiceDelivery(tx, saleId, {
    medium: "email",
    requestKey: payment.id,
    personId: null,
    recipient: payment.receiptEmail!,
  });
  await tx.update(billPayments).set({ receiptEmail: null }).where(eq(billPayments.id, payment.id));
}
