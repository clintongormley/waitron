import { inArray, sql } from "drizzle-orm";
import type { CustomerBookings } from "@waitron/module";
import { bookingsWhere, withPayments } from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

/** One bound text: a common word finds more ids than a statement may bind. */
const oneOf = (ids: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(ids)}))`;

export const BOOKINGS_CUSTOMERS: CustomerBookings = {
  async read(tx, orderIds) {
    return bookingsWhere(tx, inArray(bookings.tabId, [...orderIds]));
  },
  async find(tx, ids) {
    const paid = await tx
      .select({ booking: bookingAdvances.bookingId, sale: bookingAdvances.advanceSaleId })
      .from(bookingAdvances)
      .where(sql`${bookingAdvances.advanceSaleId} in ${oneOf(ids)}`);
    const named = oneOf([...ids, ...paid.map(({ booking }) => booking)]);
    return {
      found: await bookingsWhere(tx, sql`${bookings.id} in ${named}`),
      saleIds: paid.map(({ sale }) => sale),
    };
  },
  withPayments,
};
