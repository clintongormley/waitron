import type { Transaction } from "@waitron/db";
import { advancesBeforeIssue, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";

export async function checkGuestRefund(tx: Transaction, billId: string, saleId: string | null) {
  const guests = await advancesBeforeIssue(tx, billId);
  if (guests.size) await refuseWhileAdvanceCorrectionOpen(tx, billId);
  return saleId !== null && guests.has(saleId);
}
