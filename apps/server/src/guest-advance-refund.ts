import { hasBookingPayment } from "./bill-payment-method.js";
import type { Transaction } from "@waitron/db";
import {
  billOfAdvance,
  guestAdvancesBeforeIssue,
  refuseWhileAdvanceCorrectionOpen,
} from "./bill-advances.js";
import { readPaymentRows } from "./bill-payment-rows.js";
import { issueHeldBill } from "./bill-payment-settlement.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";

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
  const { rows } = await readPaymentRows(tx, [billId]);
  if (!hasBookingPayment(rows)) return;
  await issueHeldBill(tx, deps, cfg, billId, operatorId);
}
