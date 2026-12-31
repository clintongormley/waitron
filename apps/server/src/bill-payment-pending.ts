import { billPayments, type Transaction, workingOrders } from "@waitron/db";
import { eq } from "drizzle-orm";

export async function readPendingBillPayment(tx: Transaction, billPaymentId: string) {
  const [pending] = await tx
    .select({
      applied: billPayments.applied,
      tip: billPayments.tip,
      workingOrderId: billPayments.workingOrderId,
      method: billPayments.method,
      advanceBookingId: workingOrders.advanceBookingId,
    })
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(eq(billPayments.id, billPaymentId));
  return pending!;
}
