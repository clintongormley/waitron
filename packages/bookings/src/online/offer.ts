import { setImmediate } from "node:timers/promises";
import type { BusinessDayClock } from "@waitron/shared";
import { venueLocalMoment } from "@waitron/venue-service";
import {
  findsPlace,
  roomFacts,
  type RoomBooking,
  type RoomLayout,
  type RoomQuestion,
} from "../arrange/arrange-room.js";
import { overlap, type Stay } from "../arrange/room-clash.js";
import { keptFrom, keptUntil, type PaintedDay } from "./arrival-times.js";
import {
  refusalOf,
  staffReason,
  type Arrival,
  type BookingRefusal,
  type StaffReason,
} from "./refusals.js";
import type { OnlineBookingSettings } from "./settings.js";
import { walkInTablesOf, zoneLimits } from "./size-check.js";

/** Never more than the save takes, or a time could be offered that the save cannot find. */
export const OFFER_STEPS = 100;

/** A booking as it is before a guest changes it. */
export interface ChangedBooking extends Stay {
  id: string;
  held: readonly string[];
  chosenBy: "person" | "waitron";
}

/** All that decides what guests are offered on one business day. */
export interface BookingDay {
  day: PaintedDay;
  /** From `arrivalsOn`. */
  arrivals: readonly Arrival[];
  clock: BusinessDayClock;
  settings: Pick<OnlineBookingSettings, "enabled" | "lastBookingMinutes">;
  /** The last business day open to guests, from `openDates`. */
  furthest: string;
  now: Date;
  /** The day's bookings whose guests have not sat down; those who have are in `busy`. */
  bookings: readonly RoomBooking[];
  busy: RoomQuestion["busy"];
  layouts: ReadonlyMap<string, RoomLayout>;
  /** The layout in force at each arrival, by the arrival's time. */
  layoutOf: ReadonlyMap<string, string>;
}

export interface GuestAsk {
  party: number;
  /** null: anywhere. */
  zoneId: string | null;
  /** The booking being changed, also where it is one of another day. */
  changing?: ChangedBooking;
}

export interface OfferedTime {
  date: string;
  time: string;
  businessDay: string;
  /** The areas with a table for the party. */
  zoneIds: readonly string[];
  /** The booking being changed can keep its own tables. */
  stays: boolean;
  /** HH:MM; null: the rest of the service. */
  until: string | null;
  untilAt: Date;
  sitting: boolean;
  asks: StaffReason | null;
  asksLimit: number | null;
}

export type DayWord = "open" | "full" | "closed" | "too_many";

/**
 * What a guest who asks for one arrival is offered. `arrival` is undefined when the time asked for
 * is not one of its day's.
 */
export function offerAt(
  day: BookingDay,
  ask: GuestAsk,
  arrival: Arrival | undefined,
  facts = roomFacts(day.layouts),
): OfferedTime | BookingRefusal {
  const { party, changing } = ask;
  const others = day.bookings.filter(({ id }) => id !== changing?.id);
  const guestsThen = others
    .filter(({ from }) => from === arrival?.at.getTime())
    .reduce((guests, other) => guests + other.party, 0);
  const refusal = refusalOf(ask, arrival, { ...day, guestsThen });
  if (refusal !== null) return refusal;
  const { businessDay, date, time, at, profile } = arrival!;
  const kept = keptUntil(keptFrom(day.day, time)!, at, businessDay, day.clock);
  const layout = day.layoutOf.get(time)!;
  const limits = zoneLimits(profile, party);
  const stay = { from: at.getTime(), until: kept.until.getTime() };
  // Tables Waitron chose are the guest's own only for a stay that meets the one they were for.
  const own = changing && (changing.chosenBy === "person" || overlap(changing, stay));
  const held = own ? changing.held : [];
  const wanted = { id: changing?.id ?? "new", party, ...stay, layout, zoneLimits: limits };
  const walkInTables = walkInTablesOf(profile);
  const { tables, units } = day.layouts.get(layout)!;
  const places = [...tables.map(({ id, zoneId }) => ({ zoneId, tableIds: [id] })), ...units];
  // A save that looks for other tables has dropped the guest's own.
  const finds = (zoneId: string, keeping: readonly string[]) =>
    findsPlace(
      {
        layouts: day.layouts,
        busy: day.busy,
        bookings: [
          ...others,
          { ...wanted, zoneIds: [zoneId], held: keeping, mayMove: keeping.length === 0 },
        ],
        walkInTables,
        wanted: wanted.id,
        steps: OFFER_STEPS,
      },
      facts,
    );
  // Its own tables may be kept over any number that limits their area.
  const keepsHeld = (zoneId: string) =>
    held.length > 0 &&
    (limits === null || limits.has(zoneId)) &&
    held.every((id) =>
      places.some((place) => place.zoneId === zoneId && place.tableIds.includes(id)),
    ) &&
    finds(zoneId, held);
  const asked = [...new Set(places.map(({ zoneId }) => zoneId))].filter(
    (zoneId) => ask.zoneId === null || zoneId === ask.zoneId,
  );
  const home = asked.find(keepsHeld);
  const zoneIds = asked.filter((zoneId) => zoneId === home || finds(zoneId, []));
  if (zoneIds.length === 0) return "full";
  return {
    date,
    time,
    businessDay,
    zoneIds,
    stays: home !== undefined,
    until: kept.openEnded ? null : venueLocalMoment(kept.until, day.clock)!.timeOfDay,
    untilAt: kept.until,
    sitting: profile.arrivals.kind === "sittings",
    ...staffReason(profile.accept, party, at, day.now),
  };
}

/** The day's answers in order; it gives way before each, so that a sale is not kept waiting. */
async function* answers(day: BookingDay, ask: GuestAsk) {
  const facts = roomFacts(day.layouts);
  for (const arrival of day.arrivals) {
    await setImmediate();
    yield { arrival, answer: offerAt(day, ask, arrival, facts) };
  }
}

/** The times of the day a guest may choose. */
export async function offerTimes(day: BookingDay, ask: GuestAsk): Promise<OfferedTime[]> {
  const offered: OfferedTime[] = [];
  for await (const { answer } of answers(day, ask))
    if (typeof answer !== "string") offered.push(answer);
  return offered;
}

/**
 * The first of these that holds for any arrival. "open": it is offered. "full": it is not, but
 * would be in an empty room. "too_many": guests can still arrive then. Otherwise "closed".
 */
export async function offerWord(day: BookingDay, ask: GuestAsk): Promise<DayWord> {
  const empty = { ...day, bookings: [], busy: [] };
  let word: DayWord = "closed";
  for await (const { arrival, answer } of answers(day, ask)) {
    if (typeof answer !== "string") return "open";
    if (word === "full" || answer === "off" || answer === "not_open" || answer === "too_late")
      continue;
    const alone = answer === "too_many" ? answer : offerAt(empty, ask, arrival);
    word = typeof alone === "string" ? "too_many" : "full";
  }
  return word;
}

export async function firstOffer(day: BookingDay, ask: GuestAsk) {
  for await (const { answer } of answers(day, ask)) if (typeof answer !== "string") return answer;
  return null;
}
