import { ownSaleOf } from "./bill-reopen-close.js";
import type { Transaction } from "@waitron/db";
import {
  billOfAdvance,
  guestAdvancesBeforeIssue,
  refuseWhileAdvanceCorrectionOpen,
} from "./bill-advances.js";
import { issueHeldBill } from "./bill-payment-settlement.js";
import { optionalDocument } from "./optional-document.js";
import { deviceMayPrintReceipts } from "./receipt-print.js";
import { queueOwedOriginal } from "./till-sale.js";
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
  const issued = await issueHeldBill(tx, deps, cfg, billId, operatorId);
  if (cfg.receiptWay?.billId === billId && cfg.receiptWay.email !== null) return;
  if (issued && (await deviceMayPrintReceipts(tx, cfg.origin.deviceId)))
    await optionalDocument(tx, "enqueueSaleReceipt", await ownSaleOf(tx, billId), () =>
      queueOwedOriginal(tx, deps.backend, cfg, billId, operatorId),
    );
}
