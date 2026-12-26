import { guestTableOrders, type Transaction } from "@waitron/db";
import { and, eq, isNotNull } from "drizzle-orm";

export async function completePaidGuestOrder(tx: Transaction, billId: string, sentAt: string) {
  const orders = guestTableOrders;
  await tx
    .update(orders)
    .set({ pending: null, sentAt })
    .where(and(eq(orders.acceptedBillId, billId), isNotNull(orders.pending)));
}
