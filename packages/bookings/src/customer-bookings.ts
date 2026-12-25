import { inArray } from "drizzle-orm";
import type { CustomerBookings } from "@waitron/module";
import { bookingsWhere, paymentsOfBookings } from "./bookings.js";
import { bookings } from "./schema/bookings.js";

export const BOOKINGS_CUSTOMERS: CustomerBookings = {
  async read(tx, by) {
    return bookingsWhere(
      tx,
      "orderIds" in by
        ? inArray(bookings.tabId, [...by.orderIds])
        : inArray(bookings.id, [...by.bookingIds]),
    );
  },
  payments: paymentsOfBookings,
};
