import { and, asc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { addDay } from "@waitron/shared";
import type { CustomerBookings } from "@waitron/module";
import {
  advanceStatus,
  bookingsWhere,
  linkSeatedBooking,
  pendingReaderPayment,
  updateBooking,
  withPayments,
} from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

/** One bound text: a common word finds more ids than a statement may bind. */
const oneOf = (ids: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(ids)}))`;

export const BOOKINGS_CUSTOMERS: CustomerBookings = {
  linkSeatedBooking,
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
            inArray(bookings.bookingDate, [addDay(from, -1), from]),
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
  pendingReaderPayment,
  withPayments,
  change: updateBooking,
  async cancel(tx, id, core, settle) {
    await advanceStatus(tx, id, ["booked"], "cancelled");
    const links = await tx
      .select({ saleId: bookingAdvances.advanceSaleId })
      .from(bookingAdvances)
      .where(eq(bookingAdvances.bookingId, id))
      .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
    const ids = links.map(({ saleId }) => saleId);
    if (settle) return settle(ids);
    await core.refuseWaitingAdvances(tx, ids);
  },
};
