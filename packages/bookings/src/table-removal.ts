import { and, asc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { diningTables } from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import { AppError } from "@waitron/shared";
import "./errors.js";
import { floorGraceStart } from "./floor.js";
import { bookings, bookingTables } from "./schema/bookings.js";
import { venueWallClockAt } from "./wall-clock.js";

export const BOOKINGS_TABLE_REMOVAL: TableRemoval = {
  async moveZoneBookings(tx, zoneId, departmentId, now) {
    const tables = tx
      .select({ id: diningTables.id })
      .from(diningTables)
      .where(eq(diningTables.zoneId, zoneId));
    const coming = and(
      eq(bookings.status, "booked"),
      gte(bookings.arrivesAt, floorGraceStart(now)),
    );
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
  async bookingsOnTables(tx, tableIds, fromDate, throughDate, includeSeated) {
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
          includeSeated
            ? inArray(bookings.status, ["booked", "seated"])
            : eq(bookings.status, "booked"),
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
  async deleteRefusals(tx, tableIds) {
    if (tableIds.length === 0) return [];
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
      .where(
        and(
          inArray(bookingTables.tableId, [...tableIds]),
          inArray(bookings.status, ["booked", "seated"]),
        ),
      )
      .orderBy(asc(bookings.bookingDate), asc(bookings.bookingTime), asc(bookings.id));
    return rows.map((row) => ({
      code: "table.booked",
      params: { tableId: row.tableId!, date: row.date, time: row.time.slice(0, 5) },
      targets: [{ id: row.id, name: `${row.contactName} · ${row.date} ${row.time.slice(0, 5)}` }],
    }));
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
      .where(
        and(
          inArray(bookingTables.tableId, [...tableIds]),
          eq(bookings.status, "booked"),
          or(gte(bookings.bookingDate, venueToday), gte(bookings.arrivesAt, floorGraceStart(now))),
        ),
      )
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
    await tx
      .update(bookingTables)
      .set({ tableLabel: label, tableId: null })
      .where(eq(bookingTables.tableId, tableId));
  },
};
