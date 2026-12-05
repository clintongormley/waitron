import { inArray } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";

type BillStatus = (typeof workingOrders.$inferSelect)["status"];

/** Whether a bill copied from the old box still waits for staff to answer whether its table paid
 * there: a bill that has since settled or ended no longer asks. */
export function isUnansweredCopy(bill: { beforeRestore: boolean; status: BillStatus }): boolean {
  return bill.beforeRestore && (bill.status === "open" || bill.status === "placed");
}

/** Refuses a new payment or invoice on a bill copied from the old box until staff answer whether
 * its table paid there, as the old box may already have charged it; and refuses moving dishes off
 * or onto such a bill, whose answer covers the dishes on it, or closing it. Names the first such bill given. */
export async function refuseUnansweredCopiedBill(
  tx: Transaction,
  workingOrderIds: string[],
): Promise<void> {
  const rows = await tx
    .select({
      id: workingOrders.id,
      beforeRestore: workingOrders.beforeRestore,
      status: workingOrders.status,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, workingOrderIds));
  const unanswered = new Set(rows.filter(isUnansweredCopy).map(({ id }) => id));
  const workingOrderId = workingOrderIds.find((id) => unanswered.has(id));
  if (workingOrderId !== undefined)
    throw new AppError("copied_bill.unanswered", { workingOrderId });
}
