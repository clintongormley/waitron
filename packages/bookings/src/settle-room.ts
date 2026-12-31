import { setImmediate } from "node:timers/promises";
import { businessDayAt } from "@waitron/shared";
import { readVenueClock, withTransaction, type Database, type Transaction } from "@waitron/db";
import type { BookingRoom } from "@waitron/module";
import { and, eq, gte, inArray } from "drizzle-orm";
import { USUAL_STAY_MINUTES } from "./stay.js";
import { arrangeRoom } from "./arrange/arrange-room.js";
import { bookingsWhere, insertTables } from "./booking-rows.js";
import { bookings, bookingTables } from "./schema/bookings.js";

export async function settleRoom(
  tx: Transaction,
  room: BookingRoom,
  ask: { departmentId: string; businessDay: string; now: Date; wanted?: string; steps: number },
) {
  const { departmentId, now, businessDay } = ask;
  const waiting = await bookingsWhere(
    tx,
    and(
      eq(bookings.departmentId, departmentId),
      eq(bookings.businessDay, businessDay),
      eq(bookings.status, "booked"),
    )!,
  );
  const arrivals = new Map(waiting.map((b) => [b.id, new Date(b.arrivesAt)]));
  const { layouts, layoutOf, inUse } = await room.read(tx, { departmentId, now, arrivals });
  const seated = inUse.flatMap((p) => (p.bookingId === null ? [] : [p.bookingId]));
  const ends = new Map(
    (
      await tx
        .select({ id: bookings.id, untilAt: bookings.untilAt })
        .from(bookings)
        .where(inArray(bookings.id, seated))
    ).map((b) => [b.id, Date.parse(b.untilAt)]),
  );
  const { changes, found } = arrangeRoom({
    layouts,
    steps: ask.steps,
    wanted: ask.wanted ?? null,
    busy: inUse.map(({ tableIds, since, bookingId }) => {
      const from = since.getTime();
      const until = bookingId === null ? from + USUAL_STAY_MINUTES * 60_000 : ends.get(bookingId)!;
      return { tableIds, from, until: until > now.getTime() ? until : now.getTime() + 30 * 60_000 };
    }),
    bookings: waiting.map((b) => ({
      id: b.id,
      party: b.partySize,
      from: Date.parse(b.arrivesAt),
      until: Date.parse(b.untilAt),
      layout: layoutOf.get(b.id)!,
      zoneIds: b.wantedZoneId === null ? null : [b.wantedZoneId],
      held: b.tables.flatMap((t) => (t.id === null ? [] : [t.id])),
      mayMove:
        b.chosenBy === "waitron" && Date.parse(b.arrivesAt) >= now.getTime() + 2 * 60 * 60_000,
    })),
  });
  for (const { id: bookingId, chosenBy, tables } of waiting) {
    const ids = changes.get(bookingId);
    if (!ids) continue;
    if (chosenBy === "person" && !tables.some((t) => t.id !== null && ids.includes(t.id)))
      await tx.update(bookings).set({ chosenBy: "waitron" }).where(eq(bookings.id, bookingId));
    await tx.delete(bookingTables).where(eq(bookingTables.bookingId, bookingId));
    await insertTables(tx, bookingId, ids);
  }
  return { found, moved: [...changes.keys()] };
}

export const SAVE_STEPS = 100;

export async function settleBookingDays(
  db: Database,
  room: BookingRoom,
  now: Date,
  future: boolean,
  signal: AbortSignal,
) {
  const days = await withTransaction(db, async (tx) => {
    const today = businessDayAt(await readVenueClock(tx), now);
    return tx
      .selectDistinct({ departmentId: bookings.departmentId, businessDay: bookings.businessDay })
      .from(bookings)
      .where(
        and(
          eq(bookings.status, "booked"),
          future ? gte(bookings.businessDay, today) : eq(bookings.businessDay, today),
        ),
      )
      .orderBy(bookings.businessDay, bookings.departmentId);
  });
  // Release the writer and give incoming sales a turn between days.
  for (const day of days) {
    if (signal.aborted) return;
    await withTransaction(db, async (tx) => {
      if (!signal.aborted) await settleRoom(tx, room, { ...day, now, steps: SAVE_STEPS });
    });
    await setImmediate();
  }
}
