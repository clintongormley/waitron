import { readVenueClock, type Transaction } from "@waitron/db";
import type { FloorAnnotator } from "@waitron/module";
import { businessDayAt, formatClockTime } from "@waitron/shared";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { HOLDS_TABLES } from "./holds-tables.js";
import { bookings, bookingTables } from "./schema/bookings.js";
import { arrangeWithWalkIn, movesFrom } from "./settle-room.js";
import { usualStayAt } from "./stay.js";

type WalkInReach = NonNullable<FloorAnnotator["seating"]>["walkInReach"];

export const walkInReach: WalkInReach = async (tx, room, ask) => {
  const { departmentId, now, tableIds } = ask;
  const clock = await readVenueClock(tx);
  const businessDay = businessDayAt(clock, now);
  const time = formatClockTime(now, clock.timeZone);
  const { untilAt } = await usualStayAt(tx, { departmentId, businessDay, time, arrival: now });
  const reached = await reachedBookings(tx, tableIds, movesFrom(now), untilAt);
  // Staff may take minutes to press Seat, and a booking that locks meanwhile keeps its table.
  const movable = movesFrom(new Date(now.getTime() + 5 * 60_000)).toISOString();
  const canMove = new Set(
    reached.flatMap((b) => (b.chosenBy === "waitron" && b.arrivesAt >= movable ? [b.id] : [])),
  );
  if (canMove.size === 0) return new Map(reached.map(({ id }) => [id, "stays"]));
  const walkIn = { tableIds, from: now.getTime(), until: Date.parse(untilAt), party: null };
  const changes = await arrangeWithWalkIn(tx, room, { departmentId, businessDay, now }, walkIn);
  return new Map(
    reached.map(({ id }) => [id, canMove.has(id) && changes.get(id)?.length ? "moves" : "stays"]),
  );
};

function reachedBookings(
  tx: Transaction,
  tableIds: readonly string[],
  from: Date,
  untilAt: string,
) {
  return tx
    .selectDistinct({ id: bookings.id, chosenBy: bookings.chosenBy, arrivesAt: bookings.arrivesAt })
    .from(bookings)
    .innerJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
    .where(
      and(
        inArray(bookingTables.tableId, [...tableIds]),
        inArray(bookings.status, HOLDS_TABLES),
        gte(bookings.arrivesAt, from.toISOString()),
        lt(bookings.arrivesAt, untilAt),
      ),
    );
}
