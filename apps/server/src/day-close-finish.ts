import { eq } from "drizzle-orm";
import { collectionSchedule, type Transaction } from "@waitron/db";
import type { CloseOfDayRule } from "./close-of-day.js";

/** Whether the bill is an online order wanted on this business day or a later one, which the day
 * close leaves alone. */
export async function isForLaterDay(
  tx: Transaction,
  billId: string,
  rule: CloseOfDayRule,
): Promise<boolean> {
  const [order] = await tx
    .select({ wantedAt: collectionSchedule.wantedAt })
    .from(collectionSchedule)
    .where(eq(collectionSchedule.orderId, billId));
  return order !== undefined && Date.parse(order.wantedAt) >= rule.dayStartedAt.getTime();
}
