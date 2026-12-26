import { guestTableOrders, type Transaction } from "@waitron/db";
import { and, eq, isNotNull } from "drizzle-orm";

export async function completePaidGuestOrder(
  tx: Transaction,
  billId: string,
  sentAt: string | null,
) {
  const orders = guestTableOrders;
  await tx
    .update(orders)
    .set({ pending: null, sentAt, reason: sentAt ? null : "route.dish_not_sent" })
    .where(and(eq(orders.acceptedBillId, billId), isNotNull(orders.pending)));
}
