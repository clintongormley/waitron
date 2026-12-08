import { and, asc, eq, inArray } from "drizzle-orm";
import type { BookingPayments } from "@waitron/module";
import { addDay } from "@waitron/shared";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";
import { venueWallClockAt } from "./wall-clock.js";

/** Yesterday's bookings stay listed for a dinner that runs past midnight. */
export const BOOKINGS_PAYMENTS: BookingPayments = {
  async waiting(tx, now) {
    const { date: today } = await venueWallClockAt(tx, now);
    return tx
      .select({
        saleId: bookingAdvances.advanceSaleId,
        tableId: bookings.tableId,
        contactName: bookings.contactName,
        partySize: bookings.partySize,
        bookingDate: bookings.bookingDate,
      })
      .from(bookingAdvances)
      .innerJoin(bookings, eq(bookings.id, bookingAdvances.bookingId))
      .where(
        and(
          inArray(bookings.bookingDate, [today, addDay(today, -1)]),
          inArray(bookings.status, ["booked", "seated"]),
        ),
      )
      .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
  },
};
