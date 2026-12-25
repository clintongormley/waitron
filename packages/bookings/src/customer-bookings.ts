import { inArray } from "drizzle-orm";
import type { CustomerBookings } from "@waitron/module";
import { bookingsWhere } from "./bookings.js";
import { bookings } from "./schema/bookings.js";

export const BOOKINGS_CUSTOMERS: CustomerBookings = {
  async read(tx, orderIds) {
    return bookingsWhere(tx, inArray(bookings.tabId, [...orderIds]));
  },
};
