import { billPayments } from "@waitron/db";
import { sql } from "drizzle-orm";

export type BillPaymentMethod = (typeof billPayments.$inferSelect)["method"];

/** What the accountant reads as a payment's method: a booking's says only that it was one. */
export type AccountantPaymentMethod = Exclude<BillPaymentMethod, "booking_advance"> | "booking";

export const accountantPaymentMethod = sql<AccountantPaymentMethod>`case
  when ${billPayments.bookingId} is null then ${billPayments.method} else 'booking' end`;
