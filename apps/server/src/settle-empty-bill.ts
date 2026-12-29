import { workingOrders, type Transaction } from "@waitron/db";
import { eq } from "drizzle-orm";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { VENUE_SERVICE } from "./modules.js";
import { recordTableSettlement } from "./till-sale.js";
import type { TillSaleDeps } from "./working-order-context.js";

export async function abandonBill(tx: Transaction, billId: string): Promise<void> {
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
}

export async function settleEmptyBill(
  tx: Transaction,
  workingOrderId: string,
  settledAt: string,
  paid: boolean,
  log: TillSaleDeps["log"],
): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ status: "settled", unplaced: false, settledAt: settledAt })
    .where(eq(workingOrders.id, workingOrderId));
  await recordTableSettlement(tx, workingOrderId);
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [workingOrderId]);
  await clearBillRequestIfPaid(tx, workingOrderId, log, {
    at: settledAt,
    paid,
    paidInFull: true,
  });
}
