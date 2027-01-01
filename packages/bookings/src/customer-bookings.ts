import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { readVenueClock } from "@waitron/db";
import { businessDayAt } from "@waitron/shared";
import type { CustomerBookings } from "@waitron/module";
import { advanceStatus, bookingsWhere, updateBooking } from "./bookings.js";
import { withPayments, withSeatDays } from "./booking-list.js";
import { HOLDS_TABLES } from "./holds-tables.js";
import { queueBookingEmail } from "./online/guest-mail.js";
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
      .where(
        and(inArray(bookings.status, HOLDS_TABLES), gte(bookings.arrivesAt, now.toISOString())),
      );
    for (const row of coming) {
      const businessDay = businessDayAt(clock, new Date(row.arrivesAt));
      if (businessDay !== row.businessDay)
        await tx.update(bookings).set({ businessDay }).where(eq(bookings.id, row.id));
    }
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
        eq(bookings.status, "booked"),
        gte(bookings.bookingDate, from),
        sql`(${bookings.id} in ${named} or ${bookings.id} in ${paid})`,
      )!,
    );
  },
  withPayments,
  async change(...args) {
    await updateBooking(...args);
  },
  async cancel(tx, id, core) {
    await queueBookingEmail(tx, id, "booking_cancelled", { now: new Date() });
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
