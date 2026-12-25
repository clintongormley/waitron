import { usedSaleInvoiceDelivery } from "./staged-invoice-printer.js";
import { reserveStagedInvoiceDelivery } from "./invoice-choice-delivery.js";
import { billPayments, type Transaction } from "@waitron/db";
import { eq, sql } from "drizzle-orm";
import { printOnDepartmentReceiptPrinter } from "./venue-print.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { AppError, jobOrigin } from "@waitron/shared";
import type { TillSaleResult } from "./till-sale.js";
import type { BillFigures, PaymentRow } from "./bill-payment-rows.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";

export interface CustomerPaymentConfig extends TradingContext {
  origin: { source: "customer"; deviceId: null };
  /** Guest edits and recovery can close a bill without a new payment. */
  customerPayment: PaymentRow | null;
}

export async function emailDeductedPayer(tx: Transaction, saleId: string) {
  const previous = await tx.get<{ id: string; recipient: string | null }>(sql`
      SELECT b.id, d.recipient FROM sale_lines l
      JOIN bill_advances a ON a.advance_sale_id = l.deducts_sale_id
      JOIN bill_payments b ON b.id = a.bill_payment_id
      LEFT JOIN invoice_deliveries d ON d.sale_id = a.advance_sale_id
        AND d.request_key = b.id AND d.generation = 1 AND d.person_id IS NULL
      WHERE l.sale_id = ${saleId} AND b.source = 'customer'
        AND b.phone_id IS NOT NULL AND b.state = 'received'
      ORDER BY b.received_at DESC, b.rowid DESC LIMIT 1`);
  if (!previous?.recipient) return false;
  await reserveInvoiceDelivery(tx, saleId, {
    medium: "email",
    requestKey: previous.id,
    personId: null,
    recipient: previous.recipient,
  });
  return true;
}

export async function deliverCustomerReceipt(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend">,
  cfg: CustomerPaymentConfig,
  saleId: string,
) {
  const payment = cfg.customerPayment;
  const staged = await usedSaleInvoiceDelivery(tx, saleId);
  if (staged === null && payment?.receiptEmail != null) {
    await reserveInvoiceDelivery(tx, saleId, {
      medium: "email",
      requestKey: payment.id,
      personId: null,
      recipient: payment.receiptEmail,
    });
  } else {
    const reserved = staged
      ? await reserveStagedInvoiceDelivery(tx, saleId)
      : await emailDeductedPayer(tx, saleId);
    if (!reserved)
      await printOnDepartmentReceiptPrinter(
        tx,
        deps,
        { ...cfg, origin: jobOrigin("payment_check") },
        saleId,
        null,
      );
  }
  if (payment?.receiptEmail != null)
    await tx
      .update(billPayments)
      .set({ receiptEmail: null })
      .where(eq(billPayments.id, payment.id));
}

// A customer capture stays pending until the same write can issue a new receipt.
export function requireTillSettlement(
  billId: string,
  cfg: DeviceRequestConfig | CustomerPaymentConfig,
): asserts cfg is DeviceRequestConfig {
  if ("customerPayment" in cfg) {
    if (!cfg.customerPayment)
      throw new AppError("working_order.not_open", { workingOrderId: billId });
    throw new AppError("bill.attestation_contradicted", {
      id: cfg.customerPayment.id,
      evidence: "captured",
    });
  }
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
