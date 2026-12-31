import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { advancesBeforeIssue, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";

export async function checkGuestRefund(tx: Transaction, billId: string, saleId: string | null) {
  const guests = await advancesBeforeIssue(tx, billId);
  if (guests.size) await refuseWhileAdvanceCorrectionOpen(tx, billId);
  return saleId !== null && guests.has(saleId);
}

// The assignment and reopening can share an instant. An earlier deduction still belongs to Close.
export function bookingAddedOnReopening(
  tx: Transaction,
  billId: string,
  receivedAt: string | null,
  saleId: string | null,
): boolean {
  return (
    saleId !== null &&
    !!tx.get(sql`select 1 from bill_reopenings
    where working_order_id = ${billId} and closed_at is null and reopened_at <= ${receivedAt}
    and not exists (select 1 from sale_lines where deducts_sale_id = ${saleId})`)
  );
}
