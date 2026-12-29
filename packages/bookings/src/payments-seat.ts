import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { BookingPayments } from "@waitron/module";
import { addDay } from "@waitron/shared";
import { completeAfterUse, recordCaptured } from "./bookings.js";
import { readReaderRequest } from "./routes.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";
import { venueWallClockAt } from "./wall-clock.js";

/** Yesterday's bookings stay listed for a dinner that runs past midnight. */
export const BOOKINGS_PAYMENTS: BookingPayments = {
  readReaderRequest,
  recordCaptured,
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

  async usedOnBill(tx, advanceSaleId, stillWaiting) {
    const [holder] = await tx
      .select({ id: bookings.id, status: bookings.status })
      .from(bookingAdvances)
      .innerJoin(bookings, eq(bookings.id, bookingAdvances.bookingId))
      .where(eq(bookingAdvances.advanceSaleId, advanceSaleId));
    if (holder === undefined || (holder.status !== "booked" && holder.status !== "seated")) return;
    const others = await tx
      .select({ saleId: bookingAdvances.advanceSaleId })
      .from(bookingAdvances)
      .where(
        and(
          eq(bookingAdvances.bookingId, holder.id),
          ne(bookingAdvances.advanceSaleId, advanceSaleId),
        ),
      )
      .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
    if (await stillWaiting(others.map(({ saleId }) => saleId))) return;
    await completeAfterUse(tx, holder.id);
  },
};
