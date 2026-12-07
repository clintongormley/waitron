import { and, asc, eq, gte, inArray } from "drizzle-orm";
import type { FloorAnnotator } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { getBooking, linkSeatedBooking } from "./bookings.js";
import { bookings } from "./schema/bookings.js";
import { venueWallClockAt } from "./wall-clock.js";

/** How long a `booked` reservation stays on the floor after its time, for a guest running late. */
const RESERVATION_GRACE_MINUTES = 30;

/** Clamped to `"00:00"`: the read scans only today. */
function reservationGraceFloor(venueNow: string): string {
  const floorMinutes = Math.max(0, clockMinutes(venueNow) - RESERVATION_GRACE_MINUTES);
  const hh = String(Math.floor(floorMinutes / 60)).padStart(2, "0");
  const mm = String(floorMinutes % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function clockMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function bookedFrom(date: string, time: string) {
  return and(
    eq(bookings.status, "booked"),
    eq(bookings.bookingDate, date),
    gte(bookings.bookingTime, reservationGraceFloor(time)),
  );
}

/**
 * Each table's next `booked` reservation today at or after the grace floor, as `HH:MM`, or `null`.
 *
 * The `gte` below compares text, which is chronological only while both operands keep a two-digit
 * hour: `reservationGraceFloor` pads its own, and `routes.ts`'s `TIME_HHMM` refuses a stored time
 * without one.
 */
export const BOOKINGS_FLOOR_ANNOTATIONS: FloorAnnotator = {
  async annotate(tx, now, tableIds) {
    const result = new Map<string, { reservedTime: string | null }>();
    for (const id of tableIds) result.set(id, { reservedTime: null });
    if (tableIds.length === 0) return result;

    const { date: venueToday, time: venueNow } = await venueWallClockAt(tx, now);

    const rows = await tx
      .select({ tableId: bookings.tableId, bookingTime: bookings.bookingTime })
      .from(bookings)
      .where(and(inArray(bookings.tableId, tableIds), bookedFrom(venueToday, venueNow)))
      .orderBy(bookings.tableId, asc(bookings.bookingTime));

    for (const r of rows) {
      if (r.tableId === null) continue;
      // Rows are ordered by time within each table, so the first one seen wins.
      const existing = result.get(r.tableId);
      if (existing !== undefined && existing.reservedTime === null) {
        result.set(r.tableId, { reservedTime: r.bookingTime.slice(0, 5) });
      }
    }
    return result;
  },
  seating: {
    async read(tx, now, tableId) {
      const { date, time } = await venueWallClockAt(tx, now);
      const [booking] = await tx
        .select({
          id: bookings.id,
          time: bookings.bookingTime,
          name: bookings.contactName,
          partySize: bookings.partySize,
          note: bookings.notes,
        })
        .from(bookings)
        .where(and(eq(bookings.tableId, tableId), bookedFrom(date, time)))
        .orderBy(asc(bookings.bookingTime), asc(bookings.id))
        .limit(1);
      if (booking === undefined || clockMinutes(booking.time) > clockMinutes(time) + 30)
        return null;
      return { ...booking, time: booking.time.slice(0, 5) };
    },
    async open(tx, now, tableId, bookingId, seat) {
      const { date } = await venueWallClockAt(tx, now);
      const booking = await getBooking(tx, bookingId);
      if (
        booking?.status !== "booked" ||
        booking.tableId !== tableId ||
        booking.bookingDate !== date
      )
        throw new AppError("booking.invalid_transition", { bookingId });
      const seated = await seat({ name: booking.contactName, partySize: booking.partySize });
      await linkSeatedBooking(tx, bookingId, tableId, seated.tabId);
      return seated;
    },
  },
};
