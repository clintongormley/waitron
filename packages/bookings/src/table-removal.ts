import { and, asc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { diningTables, noteChange } from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import { AppError, type DeleteImpactRefusal } from "@waitron/shared";
import "./errors.js";
import { stayNotOver } from "./floor.js";
import { HOLDS_TABLES } from "./holds-tables.js";
import { bookings, bookingTables } from "./schema/bookings.js";
import { venueWallClockAt } from "./wall-clock.js";

function holdsTable(today: string, now: Date) {
  return or(
    eq(bookings.status, "seated"),
    and(
      inArray(bookings.status, HOLDS_TABLES),
      eq(bookings.chosenBy, "person"),
      or(gte(bookings.bookingDate, today), stayNotOver(now)),
    ),
  );
}

export const BOOKINGS_TABLE_REMOVAL: TableRemoval = {
  async moveZoneBookings(tx, zoneId, departmentId, now) {
    const tables = tx
      .select({ id: diningTables.id })
      .from(diningTables)
      .where(eq(diningTables.zoneId, zoneId));
    const coming = and(inArray(bookings.status, HOLDS_TABLES), stayNotOver(now));
    await tx
      .update(bookings)
      .set({ departmentId })
      .where(
        and(
          coming,
          inArray(
            bookings.id,
            tx
              .select({ id: bookingTables.bookingId })
              .from(bookingTables)
              .where(inArray(bookingTables.tableId, tables)),
          ),
        ),
      );
  },
  async bookingsOnTables(tx, tableIds, fromDate, throughDate, expectedAt) {
    if (tableIds.length === 0) return [];
    const rows = await tx
      .select({
        id: bookings.id,
        tableId: bookingTables.tableId,
        guestName: bookings.contactName,
        partySize: bookings.partySize,
        date: bookings.bookingDate,
        time: bookings.bookingTime,
      })
      .from(bookings)
      .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
      .where(
        and(
          inArray(bookingTables.tableId, [...tableIds]),
          expectedAt === null
            ? inArray(bookings.status, [...HOLDS_TABLES, "seated"])
            : and(inArray(bookings.status, HOLDS_TABLES), stayNotOver(expectedAt)),
          gte(bookings.bookingDate, fromDate),
          lte(bookings.bookingDate, throughDate),
        ),
      )
      .orderBy(
        asc(bookings.bookingDate),
        asc(bookings.bookingTime),
        asc(bookings.id),
        asc(bookingTables.position),
      );
    return rows.map((row) => ({ ...row, tableId: row.tableId!, time: row.time.slice(0, 5) }));
  },
  async deleteRefusals(tx, tableIds, now, departmentId = null) {
    if (tableIds.length === 0 && departmentId === null) return [];
    const { date } = await venueWallClockAt(tx, now);
    const rows = await tx
      .select({
        id: bookings.id,
        tableId: bookingTables.tableId,
        contactName: bookings.contactName,
        date: bookings.bookingDate,
        time: bookings.bookingTime,
      })
      .from(bookings)
      .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
      .where(and(inArray(bookingTables.tableId, [...tableIds]), holdsTable(date, now)))
      .orderBy(asc(bookings.bookingDate), asc(bookings.bookingTime), asc(bookings.id));
    const refusals: DeleteImpactRefusal[] = rows.map((row) => ({
      code: "table.booked",
      params: { tableId: row.tableId!, date: row.date, time: row.time.slice(0, 5) },
      targets: [
        {
          id: row.id,
          name: row.contactName,
          booking: { date: row.date, time: row.time.slice(0, 5) },
        },
      ],
    }));
    if (departmentId !== null) {
      const covered = new Set(rows.map((row) => row.id));
      const coming = await tx
        .select({
          id: bookings.id,
          name: bookings.contactName,
          date: bookings.bookingDate,
          time: bookings.bookingTime,
        })
        .from(bookings)
        .where(
          and(
            eq(bookings.departmentId, departmentId),
            or(
              eq(bookings.status, "seated"),
              and(
                inArray(bookings.status, HOLDS_TABLES),
                or(gte(bookings.bookingDate, date), stayNotOver(now)),
              ),
            ),
          ),
        );
      const targets = coming
        .filter((row) => !covered.has(row.id))
        .map((row) => ({
          id: row.id,
          name: row.name,
          booking: { date: row.date, time: row.time.slice(0, 5) },
        }));
      if (targets.length)
        refusals.push({ code: "department.booked", params: { departmentId }, targets });
    }
    return refusals;
  },
  async refuse(tx, tableIds, now) {
    const refusals = new Map<string, AppError>();
    if (tableIds.length === 0) return refusals;
    const { date: venueToday } = await venueWallClockAt(tx, now);
    const booked = await tx
      .select({
        tableId: bookingTables.tableId,
        earliest: sql<string>`min(${bookings.bookingDate} || ' ' || ${bookings.bookingTime})`,
      })
      .from(bookings)
      .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
      .where(and(inArray(bookingTables.tableId, [...tableIds]), holdsTable(venueToday, now)))
      .groupBy(bookingTables.tableId);
    for (const row of booked) {
      const tableId = row.tableId!;
      const [date, time] = row.earliest.split(" ");
      refusals.set(
        tableId,
        new AppError("table.booked", { tableId, date, time: time!.slice(0, 5) }),
      );
    }
    return refusals;
  },

  async release(tx, tableId, label) {
    // A partial assignment would leave the party with too few seats.
    const automatic = tx
      .select({ id: bookings.id })
      .from(bookings)
      .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
      .where(
        and(
          eq(bookingTables.tableId, tableId),
          inArray(bookings.status, HOLDS_TABLES),
          eq(bookings.chosenBy, "waitron"),
        ),
      );
    const released = await tx
      .delete(bookingTables)
      .where(inArray(bookingTables.bookingId, automatic))
      .returning({ id: bookingTables.bookingId });
    if (released.length)
      await noteChange(tx, {
        resources: released.map(({ id }) => ({ type: "bookings.released", id })),
      });
    await tx
      .update(bookingTables)
      .set({ tableLabel: label, tableId: null })
      .where(eq(bookingTables.tableId, tableId));
  },
};
