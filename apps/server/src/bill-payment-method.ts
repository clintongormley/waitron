import type { billPayments } from "@waitron/db";

export type BillPaymentMethod = (typeof billPayments.$inferSelect)["method"];

/** Cash and card move money; a booking payment taken off a bill moves none. */
export function movesMoney(
  method: BillPaymentMethod,
): method is Exclude<BillPaymentMethod, "booking_advance"> {
  return method !== "booking_advance";
}
