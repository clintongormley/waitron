import { diningTables, floorZones, newId, tableInService, type Transaction } from "@waitron/db";
import type { CoreServices } from "@waitron/module";
import { compareNamedLabels } from "@waitron/shared";
import { and, eq, inArray } from "drizzle-orm";
import { arrangeRoom } from "./arrange/arrange-room.js";
import { clash } from "./arrange/room-clash.js";
import { bookingsWhere, requireOneZone } from "./booking-rows.js";
import {
  SAVE_STEPS,
  planBookingUpdate,
  planNewBooking,
  planStay,
  type CreateBookingInput,
} from "./bookings.js";
import { HOLDS_TABLES } from "./holds-tables.js";
import { bookings } from "./schema/bookings.js";
import { readRoom, type RoomGuest } from "./settle-room.js";
import { shownEnd, venueWallClockAt } from "./wall-clock.js";

export type PreviewBookingInput = Pick<
  CreateBookingInput,
  | "bookingDate"
  | "bookingTime"
  | "partySize"
  | "until"
  | "untilFor"
  | "departmentId"
  | "tables"
  | "zoneId"
> & { bookingId?: string };

type Core = Pick<CoreServices, "bookingRoom" | "bookingTableOffLayout">;

async function plan(tx: Transaction, { bookingId, ...input }: PreviewBookingInput, core: Core) {
  const checks = [core.bookingTableOffLayout, core.bookingRoom] as const;
  if (bookingId === undefined) {
    const { time, stay, lostUntil, ids, departmentId, chosenBy } = await planNewBooking(
      tx,
      input,
      ...checks,
    );
    await requireOneZone(tx, ids);
    return {
      // As new as the saved booking's id will be, so equal arrivals sort the same way.
      id: newId(),
      ids,
      departmentId,
      chosenBy,
      bookingTime: time,
      ...stay,
      lostUntil,
      wantedZoneId: input.zoneId ?? null,
      arranges: true,
    };
  }
  const next = await planBookingUpdate(tx, bookingId, input, ...checks);
  if (next.assigns) await requireOneZone(tx, next.ids);
  const { arrivesAt, untilAt, openEnded } = next.stay ?? next.stored;
  return {
    id: bookingId,
    ids: next.ids,
    departmentId: next.nextDepartment,
    businessDay: next.nextDay,
    chosenBy: next.chosenBy,
    bookingTime: next.time ?? next.stored.bookingTime,
    arrivesAt,
    untilAt,
    openEnded,
    lostUntil: next.lostUntil,
    wantedZoneId: next.wantedZoneId,
    arranges: next.arranges,
  };
}

/** The day whose evening the arrival belongs to when it is not the date typed, and whether the
 * arrival is over. */
const arrivalNotes = (
  stay: { businessDay: string; arrivesAt: string },
  { bookingDate }: Pick<PreviewBookingInput, "bookingDate">,
  now: Date,
) => ({
  evening: stay.businessDay === bookingDate ? null : stay.businessDay,
  past: Date.parse(stay.arrivesAt) < Math.floor(now.getTime() / 60_000) * 60_000,
});

async function tablesClosedAt(tx: Transaction, core: Core, departmentId: string, at: string) {
  const zones = await core.bookingRoom.closedZones(tx, { departmentId, at: new Date(at) });
  const zoneIds = zones.map(({ id }) => id);
  const tables = await tx
    .select({ id: diningTables.id })
    .from(diningTables)
    .where(inArray(diningTables.zoneId, zoneIds));
  return tables.map(({ id }) => id);
}

/** What can be told while the party or department is missing: nothing is closed until one department
 * is named or is the only choice. */
export async function previewEnd(
  tx: Transaction,
  slot: Pick<
    PreviewBookingInput,
    "bookingId" | "bookingDate" | "bookingTime" | "until" | "untilFor" | "departmentId" | "tables"
  >,
  core: Core,
) {
  const stay = await planStay(tx, slot, core.bookingRoom);
  const until = await shownEnd(tx, stay);
  const notes = arrivalNotes(stay, slot, new Date());
  const { lostUntil, departmentId } = stay;
  const closedTables =
    departmentId === null ? [] : await tablesClosedAt(tx, core, departmentId, stay.arrivesAt);
  return { tables: [], until, lostUntil, problem: null, alsoBooked: [], closedTables, ...notes };
}

/** What saving `input` would give, arranged as the save arranges it. Writes nothing. */
export async function previewBooking(tx: Transaction, input: PreviewBookingInput, core: Core) {
  const { id, ids, departmentId, businessDay, arranges, lostUntil, ...rest } = await plan(
    tx,
    input,
    core,
  );
  const edited: RoomGuest = {
    ...rest,
    id,
    partySize: input.partySize,
    tables: ids.map((tableId) => ({ id: tableId, name: "" })),
  };
  const now = new Date();
  const { inUse, question } = await readRoom(
    tx,
    core.bookingRoom,
    { departmentId, businessDay, now },
    [],
    undefined,
    edited,
  );
  const arrange = (bookings = question.bookings) =>
    arrangeRoom({ ...question, bookings, wanted: id, steps: SAVE_STEPS }).changes;
  const changes: ReturnType<typeof arrange> = arranges ? arrange() : new Map();
  for (const changed of changes.values()) await requireOneZone(tx, changed);

  const named = async (tableIds: readonly string[]) => {
    const rows = await tx
      .select({ id: diningTables.id, name: diningTables.label, zoneId: diningTables.zoneId })
      .from(diningTables)
      .where(inArray(diningTables.id, [...tableIds]));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return tableIds.map((tableId) => byId.get(tableId)!);
  };
  const shown = ({ id, name }: { id: string; name: string }) => ({ id, name });
  const clock = async (at: string | Date) => (await venueWallClockAt(tx, new Date(at))).time;

  const after = question.bookings.map((b) => ({ ...b, held: changes.get(b.id) ?? b.held }));
  const own = after.find((b) => b.id === id)!;
  const tables = await named(own.held);

  const others = [
    ...after
      .filter((b) => b.id !== id)
      .map((b) => ({ tableIds: b.held, from: b.from, until: b.until, bookingId: b.id })),
    ...question.busy.map((b, i) => ({ ...b, bookingId: inUse[i]!.bookingId })),
  ].sort((a, b) => a.from - b.from);

  async function taken() {
    for (const table of tables) {
      const other = others.find((b) => clash({ ...own, tableIds: [table.id] }, b));
      if (!other) continue;
      const [booking] =
        other.bookingId === null ? [] : await bookingsWhere(tx, eq(bookings.id, other.bookingId));
      return {
        bookingId: other.bookingId,
        problem: {
          kind: "taken" as const,
          tableName: table.name,
          from: await clock(booking?.arrivesAt ?? new Date(other.from)),
          until: booking ? await shownEnd(tx, booking) : null,
          guestName: booking?.contactName ?? null,
          free: await freeTables(table.zoneId),
        },
      };
    }
    return undefined;
  }

  /** Only tables free with everybody else staying where they are. */
  async function freeTables(zoneId: string) {
    for (const zoneIds of [[zoneId], null]) {
      const found = arrange(
        question.bookings.map((b) =>
          b.id === id ? { ...b, held: [], mayMove: true, zoneIds } : { ...b, mayMove: false },
        ),
      ).get(id);
      if (found) return (await named(found)).map(shown);
    }
    return [];
  }

  async function noneFree() {
    const served = await tx
      .selectDistinct({ id: floorZones.id, name: floorZones.name })
      .from(floorZones)
      .innerJoin(diningTables, eq(diningTables.zoneId, floorZones.id))
      .where(
        and(
          eq(floorZones.departmentId, departmentId),
          eq(floorZones.orderStart, "table"),
          tableInService(diningTables.id),
        ),
      );
    if (!served.length) return null;
    const zoneIds = own.zoneIds ?? served.map(({ id }) => id);
    let searched = served.filter(({ id }) => zoneIds.includes(id));
    const everywhere = searched.length === served.length;
    if (!searched.length)
      searched = await tx
        .select({ id: floorZones.id, name: floorZones.name })
        .from(floorZones)
        .where(inArray(floorZones.id, [...zoneIds]));
    return {
      kind: "none" as const,
      party: input.partySize,
      time: input.bookingTime.slice(0, 5),
      zones: everywhere ? null : searched.sort(compareNamedLabels).map(({ name }) => name),
    };
  }

  const clashing = await taken();
  // Where the save gives none of the tables staff chose, the booking becomes Waitron's.
  const sameDay =
    rest.chosenBy === "person" && own.held.some((tableId) => ids.includes(tableId))
      ? await bookingsWhere(
          tx,
          and(
            eq(bookings.businessDay, businessDay),
            inArray(bookings.status, [...HOLDS_TABLES, "seated"]),
          )!,
        )
      : [];
  return {
    tables: tables.map(shown),
    until: await shownEnd(tx, rest),
    lostUntil,
    problem: clashing?.problem ?? (arranges && tables.length === 0 ? await noneFree() : null),
    alsoBooked: sameDay
      .filter(
        (b) =>
          b.id !== id &&
          b.id !== clashing?.bookingId &&
          (changes.get(b.id) ?? b.tables.map((t) => t.id)).some((t) => t && own.held.includes(t)),
      )
      .map((b) => ({
        guestName: b.contactName,
        time: b.bookingTime.slice(0, 5),
        partySize: b.partySize,
      })),
    closedTables: await tablesClosedAt(tx, core, departmentId, rest.arrivesAt),
    ...arrivalNotes({ businessDay, arrivesAt: rest.arrivesAt }, input, now),
  };
}
