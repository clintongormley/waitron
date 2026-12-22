import { billPayments, type Transaction } from "@waitron/db";
import { eq } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import type { TillSaleResult } from "./till-sale.js";
import type { BillFigures, PaymentRow } from "./bill-payment-rows.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";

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

// A customer capture stays pending until the same write can issue a new receipt.
export function requireTillSettlement(
  cfg: DeviceRequestConfig | CustomerPaymentConfig,
): asserts cfg is DeviceRequestConfig {
  if ("customerPayment" in cfg)
    throw new AppError("bill.attestation_contradicted", {
      id: cfg.customerPayment.id,
      evidence: "captured",
    });
}

export async function completeCustomerPayment(
  cfg: TradingContext,
  payment: PaymentRow,
  issue: (
    customer: CustomerPaymentConfig,
  ) => Promise<{ invoice: TillSaleResult | null; figures?: BillFigures }>,
) {
  const issued = await issue({
    ...cfg,
    origin: { source: "customer", deviceId: null },
    customerPayment: payment,
  });
  return {
    payment: { ...payment, receiptEmail: null },
    invoice: issued.invoice,
    meal: issued.figures?.meal,
  };
}
