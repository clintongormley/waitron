import { inArray, sql } from "drizzle-orm";
import type { CustomerBookings } from "@waitron/module";
import { bookingsWhere, paymentLinks, withPayments } from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

export const BOOKINGS_CUSTOMERS: CustomerBookings = {
  async read(tx, orderIds) {
    return bookingsWhere(tx, inArray(bookings.tabId, [...orderIds]));
  },
  async find(tx, ids) {
    // One bound text: a common word finds more ids than a statement may bind.
    const named = sql`(select value from json_each(${JSON.stringify(ids)}))`;
    const rows = await bookingsWhere(
      tx,
      sql`${bookings.id} in ${named} or ${bookings.id} in (select ${bookingAdvances.bookingId}
        from ${bookingAdvances} where ${bookingAdvances.advanceSaleId} in ${named})`,
    );
    const sales = new Map<string, string[]>(rows.map(({ id }) => [id, []]));
    if (rows.length > 0)
      for (const { bookingId, saleId } of await paymentLinks(tx, [...sales.keys()]))
        sales.get(bookingId)!.push(saleId);
    return rows.map((row) => ({ ...row, paymentSaleIds: sales.get(row.id)! }));
  },
  withPayments,
};
