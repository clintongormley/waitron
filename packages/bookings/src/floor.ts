import { and, asc, count, desc, eq, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { tableExists, readVenueClock, type Transaction } from "@waitron/db";
import type { FloorAnnotator, FloorDestinationBooking } from "@waitron/module";
import { AppError, businessDayAt } from "@waitron/shared";
import { bookingSaleIds, getBooking, heldTables, markSeated, updateBooking } from "./bookings.js";
import { HOLDS_TABLES } from "./holds-tables.js";
import { readLateAt } from "./online/settings.js";
import { bookings, bookingTables } from "./schema/bookings.js";
import { insertTables } from "./booking-rows.js";
import { walkInReach } from "./walk-in-reach.js";
import { safeTimeZone } from "./wall-clock.js";

async function floorDay(tx: Transaction, now: Date) {
  const clock = await readVenueClock(tx);
  return businessDayAt({ ...clock, timeZone: safeTimeZone(clock.timeZone) }, now);
}

function minute(now: Date, delta = 0) {
  return new Date((Math.floor(now.getTime() / 60000) + delta) * 60000).toISOString();
}

function bookedOn(day: string) {
  return and(inArray(bookings.status, HOLDS_TABLES), eq(bookings.businessDay, day));
}

/** A party is expected until the end of its stay, however late. */
export function stayNotOver(now: Date) {
  return gt(bookings.untilAt, now.toISOString());
}

function bookedFrom(day: string, now: Date) {
  return and(bookedOn(day), stayNotOver(now));
}

function due(now: Date) {
  return and(stayNotOver(now), lt(bookings.arrivesAt, minute(now, 1)));
}

function bookedAtMinute(tableId: string, date: string, time: string) {
  return and(
    eq(bookingTables.tableId, tableId),
    bookedOn(date),
    gte(bookings.bookingTime, time),
    lt(bookings.bookingTime, `${time}:60`),
  );
}

async function refuseBookedAtMinute(
  tx: Transaction,
  date: string,
  tableId: string,
  time: string,
  movingId: string,
) {
  const [clash] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
    .where(and(bookedAtMinute(tableId, date, time), ne(bookings.id, movingId)))
    .limit(1);
  if (clash !== undefined) throw new AppError("table.booked", { tableId, date, time });
}

export const BOOKINGS_FLOOR_ANNOTATIONS: FloorAnnotator = {
  async annotate(tx, now, tableIds) {
    const result: Awaited<ReturnType<FloorAnnotator["annotate"]>> = new Map();
    for (const id of tableIds) result.set(id, { reservedTime: null });
    if (tableIds.length === 0) return result;

    const date = await floorDay(tx, now);

    const rows = await tx
      .select({
        tableId: bookingTables.tableId,
        bookingTime: bookings.bookingTime,
        bookingDate: bookings.bookingDate,
        arrivesAt: bookings.arrivesAt,
        departmentId: bookings.departmentId,
        status: bookings.status,
      })
      .from(bookings)
      .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
      .where(and(inArray(bookingTables.tableId, tableIds), bookedFrom(date, now)))
      .orderBy(bookingTables.tableId, asc(bookings.arrivesAt));

    if (rows.length === 0) return result;
    // The floor is polled, and nobody is late before they are due.
    const arrived = rows.some((r) => r.arrivesAt <= now.toISOString());
    const lateAt = arrived ? await readLateAt(tx) : () => null;
    for (const r of rows) {
      if (r.tableId === null) continue;
      // Rows are ordered by time within each table, so the first one seen wins.
      const existing = result.get(r.tableId);
      if (existing !== undefined && existing.reservedTime === null) {
        const reservedTime = r.bookingTime.slice(0, 5);
        const lateFrom = lateAt(r);
        result.set(r.tableId, {
          reservedTime,
          ...(r.bookingDate > date ? { nextDay: true as const } : {}),
          ...(r.arrivesAt < minute(now, 1) ? { reservationDue: true as const } : {}),
          ...(lateFrom !== null && now.toISOString() >= lateFrom ? { late: true as const } : {}),
        });
      }
    }
    return result;
  },
  relocation: {
    async read(tx, now, tableId, shownTime, takeOffBookingId) {
      const date = await floorDay(tx, now);
      const [booking] = await tx
        .select({ id: bookings.id, name: bookings.contactName, partySize: bookings.partySize })
        .from(bookings)
        .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(
          and(
            bookedAtMinute(tableId, date, shownTime),
            takeOffBookingId === undefined ? due(now) : eq(bookings.id, takeOffBookingId),
          ),
        )
        .orderBy(asc(bookings.arrivesAt), asc(bookings.id))
        .limit(1);
      return booking === undefined ? null : { ...booking, time: shownTime };
    },
    async destinationBookings(tx, now, tableIds, movingId) {
      if (tableIds.length === 0) return { destinationBookings: [], movingTableIds: [] };
      const date = await floorDay(tx, now);
      const rows = await tx
        .select({
          id: bookings.id,
          tableId: bookingTables.tableId,
          time: bookings.bookingTime,
          name: bookings.contactName,
          partySize: bookings.partySize,
        })
        .from(bookings)
        .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(and(inArray(bookingTables.tableId, tableIds), bookedFrom(date, now)))
        .orderBy(asc(bookings.arrivesAt), asc(bookings.id));
      const firstByTable = new Map<string, FloorDestinationBooking>();
      const movingTableIds: string[] = [];
      for (const { id, tableId, time, name, partySize } of rows) {
        if (id === movingId && tableId !== null) {
          movingTableIds.push(tableId);
          continue;
        }
        if (tableId === null || firstByTable.has(tableId)) continue;
        firstByTable.set(tableId, { tableId, time: time.slice(0, 5), name, partySize });
      }
      return { destinationBookings: [...firstByTable.values()], movingTableIds };
    },
    async checkDestination(tx, now, tableId, shownTime, movingId) {
      const date = await floorDay(tx, now);
      await refuseBookedAtMinute(tx, date, tableId, shownTime, movingId);
    },
    async move(tx, now, { id, sourceId, targetId, time: shownTime, takeOff }, checkLayout) {
      const date = await floorDay(tx, now);
      const [source] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(
          and(
            eq(bookings.id, id),
            bookedAtMinute(sourceId, date, shownTime),
            takeOff ? undefined : due(now),
          ),
        );
      if (source === undefined) throw new AppError("booking.invalid_transition", { bookingId: id });
      await refuseBookedAtMinute(tx, date, targetId, shownTime, id);
      await updateBooking(tx, id, { tableId: targetId, move: true }, checkLayout);
    },
  },
  seating: {
    async reseat(tx, billIds, tableIds, stillWaiting) {
      if (!(await tableExists(tx, "bookings"))) return;
      const seated = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(inArray(bookings.tabId, billIds), eq(bookings.status, "seated")));
      for (const { id } of seated) {
        await tx.delete(bookingTables).where(eq(bookingTables.bookingId, id));
        if (tableIds.length) await insertTables(tx, id, tableIds);
        else if (!(await stillWaiting(await bookingSaleIds(tx, id))))
          await tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, id));
      }
    },
    async read(tx, now, tableId, waitingTotal, others = []) {
      const date = await floorDay(tx, now);
      const [booking] = await tx
        .select({
          id: bookings.id,
          time: bookings.bookingTime,
          name: bookings.contactName,
          partySize: bookings.partySize,
          note: bookings.notes,
          tables: heldTables,
        })
        .from(bookings)
        .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(
          and(
            eq(bookingTables.tableId, tableId),
            others.length
              ? inArray(
                  bookings.id,
                  tx
                    .select({ id: bookingTables.bookingId })
                    .from(bookingTables)
                    .where(inArray(bookingTables.tableId, others))
                    .groupBy(bookingTables.bookingId)
                    .having(eq(count(), others.length)),
                )
              : undefined,
            eq(bookings.status, "booked"),
            bookedFrom(date, now),
            lt(bookings.arrivesAt, minute(now, 31)),
          ),
        )
        .orderBy(
          sql`abs(unixepoch(${bookings.arrivesAt}) - unixepoch(${now.toISOString()}))`,
          desc(bookings.arrivesAt),
          asc(bookings.id),
        )
        .limit(1);
      if (booking === undefined) return null;
      const paid = waitingTotal && (await waitingTotal(await bookingSaleIds(tx, booking.id)));
      return { ...booking, time: booking.time.slice(0, 5), ...(paid && { paid }) };
    },
    walkInReach,
    async open(tx, now, tableId, bookingId, seat) {
      const date = await floorDay(tx, now);
      const booking = await getBooking(tx, bookingId);
      if (
        booking?.status !== "booked" ||
        !booking.tables.some((table) => table.id === tableId) ||
        booking.businessDay !== date
      )
        throw new AppError("booking.invalid_transition", { bookingId });
      const seated = await seat(
        { name: booking.contactName, partySize: booking.partySize },
        await bookingSaleIds(tx, bookingId),
        booking.tables.flatMap(({ id }) => (id === null ? [] : [id])),
      );
      await markSeated(tx, bookingId, seated.tabId);
      return seated;
    },
  },
};
