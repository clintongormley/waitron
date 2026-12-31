import { and, asc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { readVenueClock } from "@waitron/db";
import { addDay, businessDayAt } from "@waitron/shared";
import type { CustomerBookings } from "@waitron/module";
import {
  advanceStatus,
  assignTables,
  bookingsWhere,
  linkSeatedBooking,
  updateBooking,
  withPayments,
  withSeatDays,
} from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

/** One bound text: a common word finds more ids than a statement may bind. */
const oneOf = (ids: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(ids)}))`;

export const BOOKINGS_CUSTOMERS: CustomerBookings = {
  async refreshBusinessDays(tx, now) {
    const clock = await readVenueClock(tx);
    const coming = await tx
      .select({ id: bookings.id, arrivesAt: bookings.arrivesAt, businessDay: bookings.businessDay })
      .from(bookings)
      .where(and(eq(bookings.status, "booked"), gte(bookings.arrivesAt, now.toISOString())));
    for (const row of coming) {
      const businessDay = businessDayAt(clock, new Date(row.arrivesAt));
      if (businessDay !== row.businessDay)
        await tx.update(bookings).set({ businessDay }).where(eq(bookings.id, row.id));
    }
  },
  linkSeatedBooking,
  async unlinkSeatedBooking(tx, id, tabId, keepTables) {
    const changed = await tx
      .update(bookings)
      .set({ status: "booked", tabId: null })
      .where(and(eq(bookings.id, id), eq(bookings.status, "seated"), eq(bookings.tabId, tabId)))
      .returning({ id: bookings.id });
    if (changed.length && !keepTables) await assignTables(tx, id, []);
  },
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
      found: await withSeatDays(tx, await bookingsWhere(tx, sql`${bookings.id} in ${named}`)),
      bookingOf: new Map(paid.map(({ sale, booking }) => [sale, booking])),
    };
  },
  async upcoming(tx, ids, from) {
    const named = oneOf(ids);
    const paid = tx
      .select({ id: bookingAdvances.bookingId })
      .from(bookingAdvances)
      .where(sql`${bookingAdvances.advanceSaleId} in ${named}`);
    return bookingsWhere(
      tx,
      and(
        or(
          and(eq(bookings.status, "booked"), gte(bookings.bookingDate, from)),
          and(
            inArray(bookings.businessDay, [addDay(from, -1), from]),
            inArray(bookings.status, ["booked", "seated", "completed"]),
            inArray(
              bookings.id,
              tx.select({ id: bookingAdvances.bookingId }).from(bookingAdvances),
            ),
          ),
        ),
        sql`(${bookings.id} in ${named} or ${bookings.id} in ${paid})`,
      )!,
    );
  },
  withPayments,
  change: updateBooking,
  async cancel(tx, id, core) {
    await advanceStatus(tx, id, ["booked"], "cancelled");
    const links = await tx
      .select({ saleId: bookingAdvances.advanceSaleId })
      .from(bookingAdvances)
      .where(eq(bookingAdvances.bookingId, id))
      .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
    await core.refuseWaitingAdvances(
      tx,
      links.map(({ saleId }) => saleId),
    );
  },
};
