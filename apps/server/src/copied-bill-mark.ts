import { inArray, sql, type SQL } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";

type BillStatus = (typeof workingOrders.$inferSelect)["status"];

/** Whether a bill copied from the old box still waits for staff to answer whether its table paid
 * there; a reopened bill carrying the mark does too. */
export function isUnansweredCopy(bill: { beforeRestore: boolean; status: BillStatus }): boolean {
  return bill.beforeRestore && (bill.status === "open" || bill.status === "placed");
}

/** Refuses a new payment or invoice on a bill copied from the old box until it is answered, as the
 * old box may already have charged it; and refuses moving dishes off or onto such a bill, whose
 * answer covers the dishes on it, or closing it. New refunds and Keep as tip on
 * reopened bills also wait. Names the first such bill given. */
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

export function copiedCollection(id: SQL) {
  return sql<number>`exists(select 1 from working_orders c
  join collection_schedule cs on cs.order_id = c.id
  where c.id = ${id} and c.source = 'customer' and c.status = 'open' and c.before_restore = 1
    and c.party_id is null and not exists(select 1 from sales s where s.working_order_id = c.id))`;
}

export const paidOnOldBox = sql<number>`exists(select 1 from copied_bill_answers a
  where a.working_order_id = working_orders.id and a.answer = 'paid_on_old_box')`;
