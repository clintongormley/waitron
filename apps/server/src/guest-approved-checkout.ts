import { billPayments, guestTableOrders } from "@waitron/db";
import { sql } from "drizzle-orm";

export const approvedCheckout = sql`(select ${guestTableOrders.pending}
  from ${guestTableOrders} where ${guestTableOrders.acceptedBillId} = ${billPayments.workingOrderId}
  and ${guestTableOrders.pending} ->> '$.billPaymentId' = ${billPayments.id})`.mapWith(
  guestTableOrders.pending,
);
