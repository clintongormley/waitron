import { setImmediate } from "node:timers/promises";
import { businessDayAt, formatClockTime } from "@waitron/shared";
import {
  noteChange,
  readVenueClock,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { BookingRoom } from "@waitron/module";
import { and, eq, gte, inArray } from "drizzle-orm";
import { stayOn, usualStay } from "./stay.js";
import { profileAt } from "./online/arrival-times.js";
import { readPaintedDay, type DepartmentDay } from "./online/painted-day.js";
import { walkInTablesOf, zoneLimits } from "./online/size-check.js";
import { arrangeRoom, tableZones, type RoomQuestion } from "./arrange/arrange-room.js";
import { bookingsWhere, insertTables } from "./booking-rows.js";
import { HOLDS_TABLES } from "./holds-tables.js";
import { bookings, bookingTables } from "./schema/bookings.js";

type BookingRow = Awaited<ReturnType<typeof bookingsWhere>>[number];
export type RoomGuest = Pick<
  BookingRow,
  | "id"
  | "bookingTime"
  | "partySize"
  | "arrivesAt"
  | "untilAt"
  | "wantedZoneId"
  | "chosenBy"
  | "tables"
> &
  Partial<Pick<BookingRow, "source">>;

/** What a guest's own save was offered: the areas, and whether its tables still serve it. */
export interface GuestPlaces {
  zoneIds: readonly string[];
  stays: boolean;
}

interface RoomDay {
  departmentId: string;
  businessDay: string;
  now: Date;
  /** The booking being saved. */
  wanted?: string;
  /** Set when a guest saves `wanted`; without it staff do, and no limit binds `wanted`. */
  guest?: GuestPlaces;
}

/** The first arrival at which Waitron may still move a booking whose tables it chose. */
export function movesFrom(now: Date) {
  return new Date(now.getTime() + 2 * 60 * 60_000);
}

/**
 * What is booked and in use that day, as `arrangeRoom` takes it. `arrivals` are moments, by any
 * key, whose layout is wanted too. `painted` is the day, where the caller has read it. `edited`
 * stands in for the stored booking with its id, or joins the others.
 */
export async function readRoom(
  tx: Transaction,
  room: BookingRoom,
  { departmentId, businessDay, now, wanted, guest }: RoomDay,
  arrivals: Iterable<readonly [string, Date]> = [],
  painted?: DepartmentDay,
  edited?: RoomGuest,
) {
  const stored = await bookingsWhere(
    tx,
    and(
      eq(bookings.departmentId, departmentId),
      eq(bookings.businessDay, businessDay),
      inArray(bookings.status, HOLDS_TABLES),
    )!,
  );
  const waiting: RoomGuest[] = edited
    ? [...stored.filter((b) => b.id !== edited.id), edited]
    : stored;
  const { layouts, layoutOf, inUse } = await room.read(tx, {
    departmentId,
    now,
    arrivals: new Map([...arrivals, ...waiting.map((b) => [b.id, new Date(b.arrivesAt)] as const)]),
  });
  const seated = inUse.flatMap((p) => (p.bookingId === null ? [] : [p.bookingId]));
  const guests = new Map(
    (
      await tx
        .select({ id: bookings.id, untilAt: bookings.untilAt, party: bookings.partySize })
        .from(bookings)
        .where(inArray(bookings.id, seated))
    ).map((b) => [b.id, b]),
  );
  const day = painted ?? (await readPaintedDay(tx, departmentId, businessDay));
  function walkInUntil(since: Date) {
    if (!day || businessDayAt(day.clock, since) !== businessDay) return usualStay(since).untilAt;
    return stayOn(day, formatClockTime(since, day.clock.timeZone), since).untilAt;
  }
  const zonesOf = new Map([...layouts].map(([key, layout]) => [key, tableZones(layout)]));
  const staffSave = !guest && (wanted !== undefined || edited !== undefined);
  const profileOf = ({ bookingTime }: RoomGuest) => day && profileAt(day, bookingTime);
  /** Zones taken out of a profile keep the bookings already made there. */
  function paintedZones(booking: RoomGuest) {
    const { id, source, tables } = booking;
    const zones = profileOf(booking)?.zones;
    if (!zones) return null;
    // Or the next pass gives away a table the guest's save left for walk-ins.
    const narrowed = !staffSave && source === "online" && tables.some((t) => t.id !== null);
    const zoneOf = zonesOf.get(layoutOf.get(id)!)!;
    const held = tables.flatMap((t) => (t.id === null ? [] : (zoneOf.get(t.id) ?? [])));
    const open = narrowed ? zones.filter(({ walkInTables }) => walkInTables === 0) : zones;
    return [...open.map(({ zoneId }) => zoneId), ...held];
  }
  function limitsOf(booking: RoomGuest) {
    const limited =
      booking.id === (wanted ?? edited?.id) ? guest !== undefined : booking.source === "online";
    const profile = limited && profileOf(booking);
    return profile ? zoneLimits(profile, booking.partySize) : null;
  }
  const placesOf = ({ id }: RoomGuest) => (id === wanted ? guest : undefined);
  const guestSaves = waiting.find(placesOf);
  const question = {
    layouts,
    walkInTables: walkInTablesOf(guestSaves ? profileOf(guestSaves) : null),
    busy: inUse.map(({ tableIds, since, bookingId }) => {
      const booking = bookingId === null ? null : guests.get(bookingId)!;
      const until = Date.parse(booking?.untilAt ?? walkInUntil(since));
      return {
        tableIds,
        from: since.getTime(),
        until: until > now.getTime() ? until : now.getTime() + 30 * 60_000,
        party: booking?.party ?? null,
      };
    }),
    bookings: waiting.map((b) => ({
      id: b.id,
      party: b.partySize,
      from: Date.parse(b.arrivesAt),
      until: Date.parse(b.untilAt),
      layout: layoutOf.get(b.id)!,
      zoneIds:
        placesOf(b)?.zoneIds ?? (b.wantedZoneId === null ? paintedZones(b) : [b.wantedZoneId]),
      zoneLimits: limitsOf(b),
      held: b.tables.flatMap((t) => (t.id === null ? [] : [t.id])),
      mayMove:
        b === guestSaves
          ? !guest!.stays
          : b.chosenBy === "waitron" && Date.parse(b.arrivesAt) >= movesFrom(now).getTime(),
    })),
  };
  return { waiting, layoutOf, inUse, question };
}

export async function settleRoom(
  tx: Transaction,
  room: BookingRoom,
  ask: RoomDay & { steps: number; looked?: ReadonlySet<string> },
  losses?: Set<string>,
) {
  const { waiting, question } = await readRoom(tx, room, ask);
  const { changes, found, looked } = arrangeRoom({
    ...question,
    steps: ask.steps,
    wanted: ask.wanted ?? null,
    looked: ask.looked,
  });
  for (const { id: bookingId, chosenBy, tables } of waiting) {
    const ids = changes.get(bookingId);
    if (!ids) continue;
    if (chosenBy === "person" && !tables.some((t) => t.id !== null && ids.includes(t.id)))
      await tx.update(bookings).set({ chosenBy: "waitron" }).where(eq(bookings.id, bookingId));
    await tx.delete(bookingTables).where(eq(bookingTables.bookingId, bookingId));
    await insertTables(tx, bookingId, ids);
    if (!ids.length) {
      if (losses) losses.add(bookingId);
      else await noteChange(tx, { resources: [{ type: "bookings.released", id: bookingId }] });
    }
  }
  return { found, moved: [...changes.keys()], looked };
}

export const SAVE_STEPS = 100;

/** The tables `settleRoom` would change with a walk-in at `walkIn` too. It writes nothing. */
export async function arrangeWithWalkIn(
  tx: Transaction,
  room: BookingRoom,
  ask: RoomDay,
  walkIn: RoomQuestion["busy"][number],
) {
  const { question } = await readRoom(tx, room, ask);
  const busy = [...question.busy, walkIn];
  return arrangeRoom({ ...question, busy, wanted: null, steps: SAVE_STEPS }).changes;
}

export async function settleBookingDays(
  db: Database,
  room: BookingRoom,
  now: Date,
  future: boolean,
  signal: AbortSignal,
  losses?: Set<string>,
) {
  const days = await withTransaction(db, async (tx) => {
    const today = businessDayAt(await readVenueClock(tx), now);
    return tx
      .selectDistinct({ departmentId: bookings.departmentId, businessDay: bookings.businessDay })
      .from(bookings)
      .where(
        and(
          inArray(bookings.status, HOLDS_TABLES),
          future ? gte(bookings.businessDay, today) : eq(bookings.businessDay, today),
        ),
      )
      .orderBy(bookings.businessDay, bookings.departmentId);
  });
  // Release the writer and give incoming sales a turn between passes.
  for (const day of days) {
    let looked: ReadonlySet<string> | undefined;
    do {
      if (signal.aborted) return;
      looked = await withTransaction(db, async (tx) => {
        if (signal.aborted) return undefined;
        return (await settleRoom(tx, room, { ...day, now, steps: SAVE_STEPS, looked }, losses))
          .looked;
      });
      await setImmediate();
    } while (looked);
  }
}
