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

/** Refuses a new payment or invoice on a bill copied from the old box until it is answered, as the
 * old box may already have charged it; and refuses moving dishes off or onto such a bill, whose
 * answer covers the dishes on it, or closing it. Names the first such bill given. */
export async function refuseUnansweredCopiedBill(
  tx: Transaction,
  workingOrderIds: string[],
): Promise<void> {
  const refusal = await unansweredCopiedBillRefusal(tx, workingOrderIds);
  if (refusal !== null) throw refusal;
}

/** The refusal {@link refuseUnansweredCopiedBill} throws, or null. */
export async function unansweredCopiedBillRefusal(
  tx: Transaction,
  workingOrderIds: string[],
): Promise<AppError | null> {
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
  return workingOrderId === undefined
    ? null
    : new AppError("copied_bill.unanswered", { workingOrderId });
}
