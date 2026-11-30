import { eq } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";

/** Refuses a new payment or invoice on a bill copied from the old box until staff answer whether
 * its table paid there: the old box may already have charged it. */
export async function refuseUnansweredCopiedBill(
  tx: Transaction,
  workingOrderId: string,
): Promise<void> {
  const [order] = await tx
    .select({ beforeRestore: workingOrders.beforeRestore })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order?.beforeRestore === true)
    throw new AppError("copied_bill.unanswered", { workingOrderId });
}
