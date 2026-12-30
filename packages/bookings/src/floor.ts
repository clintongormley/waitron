import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { diningTables, readVenueClock, type Transaction } from "@waitron/db";
import type { FloorAnnotator, FloorDestinationBooking } from "@waitron/module";
import { AppError, businessDayAt, sumDecimals, type Decimal } from "@waitron/shared";
import { bookingSaleIds, getBooking, linkSeatedBooking, updateBooking } from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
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

function bookedOn(date: string) {
  return and(eq(bookings.status, "booked"), eq(bookings.bookingDate, date));
}

function bookedFrom(date: string, time: string) {
  return and(bookedOn(date), gte(bookings.bookingTime, reservationGraceFloor(time)));
}

function bookedAtMinute(tableId: string, date: string, time: string) {
  return and(
    eq(bookings.tableId, tableId),
    bookedOn(date),
    gte(bookings.bookingTime, time),
    lt(bookings.bookingTime, `${time}:60`),
  );
}

async function refuseBookedAtMinute(tx: Transaction, date: string, tableId: string, time: string) {
  const [clash] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(bookedAtMinute(tableId, date, time))
    .limit(1);
  if (clash !== undefined) throw new AppError("table.booked", { tableId, date, time });
}

function isDue(time: string, now: string): boolean {
  return time >= reservationGraceFloor(now) && time <= now;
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
    const result = new Map<string, { reservedTime: string | null; reservationDue?: true }>();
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
        const reservedTime = r.bookingTime.slice(0, 5);
        result.set(r.tableId, {
          reservedTime,
          ...(reservedTime <= venueNow ? { reservationDue: true as const } : {}),
        });
      }
    }
    return result;
  },
  relocation: {
    async read(tx, now, tableId, shownTime, takeOffBookingId) {
      const { date, time } = await venueWallClockAt(tx, now);
      if (takeOffBookingId === undefined && !isDue(shownTime, time)) return null;
      const [booking] = await tx
        .select({ id: bookings.id, name: bookings.contactName, partySize: bookings.partySize })
        .from(bookings)
        .where(
          and(
            bookedAtMinute(tableId, date, shownTime),
            takeOffBookingId === undefined ? undefined : eq(bookings.id, takeOffBookingId),
          ),
        )
        .orderBy(asc(bookings.bookingTime), asc(bookings.id))
        .limit(1);
      return booking === undefined ? null : { ...booking, time: shownTime };
    },
    async destinationBookings(tx, now, tableIds) {
      if (tableIds.length === 0) return [];
      const { date, time } = await venueWallClockAt(tx, now);
      const rows = await tx
        .select({
          tableId: bookings.tableId,
          time: bookings.bookingTime,
          name: bookings.contactName,
          partySize: bookings.partySize,
        })
        .from(bookings)
        .where(and(inArray(bookings.tableId, tableIds), bookedFrom(date, time)))
        .orderBy(asc(bookings.bookingTime), asc(bookings.id));
      const firstByTable = new Map<string, FloorDestinationBooking>();
      for (const { tableId, time, name, partySize } of rows) {
        if (tableId === null || firstByTable.has(tableId)) continue;
        firstByTable.set(tableId, { tableId, time: time.slice(0, 5), name, partySize });
      }
      return [...firstByTable.values()];
    },
    async checkDestination(tx, now, tableId, shownTime) {
      const { date } = await venueWallClockAt(tx, now);
      await refuseBookedAtMinute(tx, date, tableId, shownTime);
    },
    async move(tx, now, { id, sourceId, targetId, time: shownTime, takeOff }, checkLayout) {
      const { date, time } = await venueWallClockAt(tx, now);
      const [source] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.id, id), bookedAtMinute(sourceId, date, shownTime)));
      if (source === undefined || (!takeOff && !isDue(shownTime, time)))
        throw new AppError("booking.invalid_transition", { bookingId: id });
      await refuseBookedAtMinute(tx, date, targetId, shownTime);
      await updateBooking(tx, id, { tableId: targetId }, checkLayout);
    },
  },
  seating: {
    async choices(tx, now, scope, waiting) {
      const { date } = await venueWallClockAt(tx, now);
      const start = businessDayAt(await readVenueClock(tx), now);
      const rows = await tx
        .select({
          id: bookings.id,
          name: bookings.contactName,
          phone: bookings.contactPhone,
          partySize: bookings.partySize,
          note: bookings.notes,
          time: bookings.bookingTime,
          tableId: bookings.tableId,
          tableLabel: diningTables.label,
          zone: diningTables.zoneId,
          sale: bookingAdvances.advanceSaleId,
        })
        .from(bookings)
        .leftJoin(diningTables, eq(diningTables.id, bookings.tableId))
        .leftJoin(bookingAdvances, eq(bookingAdvances.bookingId, bookings.id))
        .where(and(eq(bookings.status, "booked"), inArray(bookings.bookingDate, [start, date])))
        .orderBy(bookings.bookingDate, bookings.bookingTime, bookings.id);
      const visible = rows.flatMap(({ zone, ...row }) =>
        !scope || !row.tableId || (zone && scope.has(zone)) ? [row] : [],
      );
      const amounts = await waiting(visible.flatMap((row) => (row.sale ? [row.sale] : [])));
      const cards = new Map<
        string,
        Omit<(typeof rows)[number], "zone" | "sale"> & { paid?: Decimal }
      >();
      for (const { sale, time, ...card } of visible) {
        const amount = sale && amounts.get(sale);
        const previous = cards.get(card.id)?.paid;
        const paid = amount && previous ? sumDecimals([previous, amount]) : amount || previous;
        cards.set(card.id, { ...card, time: time.slice(0, 5), ...(paid && { paid }) });
      }
      return [...cards.values()];
    },
    async read(tx, now, tableId, waitingTotal) {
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
      const paid =
        waitingTotal &&
        (await waitingTotal(await bookingSaleIds(tx, booking.id), date, booking.time));
      return { ...booking, time: booking.time.slice(0, 5), ...(paid && { paid }) };
    },
    async open(tx, now, tableId, bookingId, seat, fromTableId) {
      const { date } = await venueWallClockAt(tx, now);
      const booking = await getBooking(tx, bookingId);
      if (
        booking?.status !== "booked" ||
        booking.tableId !== (fromTableId === undefined ? tableId : fromTableId) ||
        (booking.bookingDate !== date &&
          (fromTableId === undefined ||
            booking.bookingDate !== businessDayAt(await readVenueClock(tx), now)))
      )
        throw new AppError("booking.invalid_transition", { bookingId });
      const seated = await seat(
        { name: booking.contactName, partySize: booking.partySize },
        await bookingSaleIds(tx, bookingId),
      );
      await linkSeatedBooking(tx, bookingId, tableId, seated.tabId);
      return seated;
    },
  },
};
