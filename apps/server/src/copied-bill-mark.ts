import { inArray, sql } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";

type BillStatus = (typeof workingOrders.$inferSelect)["status"];

/** Whether the read bill holds an open reopening: the `reopened` that {@link isUnansweredCopy}
 * takes, for a read of `working_orders`. */
export const reopenedColumn = sql<boolean>`exists (
    select 1 from bill_reopenings r where r.working_order_id = working_orders.id and r.closed_at is null
  )`.mapWith(Boolean);

/** Whether a bill copied from the old box still waits for staff to answer whether its table paid
 * there. A bill reopened in place has been closed here, so it does not. */
export function isUnansweredCopy(bill: {
  beforeRestore: boolean;
  status: BillStatus;
  reopened: boolean;
}): boolean {
  return (
    bill.beforeRestore && !bill.reopened && (bill.status === "open" || bill.status === "placed")
  );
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
      reopened: reopenedColumn,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, workingOrderIds));
  const unanswered = new Set(rows.filter(isUnansweredCopy).map(({ id }) => id));
  const workingOrderId = workingOrderIds.find((id) => unanswered.has(id));
  return workingOrderId === undefined
    ? null
    : new AppError("copied_bill.unanswered", { workingOrderId });
}
