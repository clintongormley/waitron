import { ownSaleOf } from "./bill-reopen-close.js";
import { and, eq, ne } from "drizzle-orm";
import { billAdvances, billPayments, type Transaction } from "@waitron/db";
import { billOfAdvance, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { issueHeldBill } from "./bill-payment-settlement.js";
import { optionalDocument } from "./optional-document.js";
import { deviceMayPrintReceipts } from "./receipt-print.js";
import { queueOwedOriginal } from "./till-sale.js";
import { hasInvoice } from "./sent-order-open.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";

// Reopening a printed bill can move the payment to a new order. Its advance stays on the original.
export async function guestAdvancesBeforeIssue(tx: Transaction, billId: string) {
  if (await hasInvoice(tx, billId)) return new Set<string>();
  const guests = await tx
    .select({ id: billAdvances.advanceSaleId })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .where(
      and(
        eq(billAdvances.workingOrderId, billId),
        eq(billPayments.workingOrderId, billId),
        ne(billPayments.method, "booking_advance"),
        eq(billPayments.state, "received"),
      ),
    );
  return new Set(guests.map((row) => row.id));
}

export async function checkGuestRefund(tx: Transaction, billId: string, saleId: string | null) {
  const guests = await guestAdvancesBeforeIssue(tx, billId);
  if (guests.size) await refuseWhileAdvanceCorrectionOpen(tx, billId);
  return saleId !== null && guests.has(saleId);
}

export async function issueAfterGuestCorrection(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  saleId: string,
  operatorId: string,
) {
  const advance = await billOfAdvance(tx, saleId);
  if (!advance || !(await guestAdvancesBeforeIssue(tx, advance.workingOrderId)).has(saleId)) return;
  const billId = advance.workingOrderId;
  const issued = await issueHeldBill(tx, deps, cfg, billId, operatorId);
  if (issued && (await deviceMayPrintReceipts(tx, cfg.origin.deviceId)))
    await optionalDocument(tx, "enqueueSaleReceipt", await ownSaleOf(tx, billId), () =>
      queueOwedOriginal(tx, deps.backend, cfg, billId, operatorId),
    );
}
