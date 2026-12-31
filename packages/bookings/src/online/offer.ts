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
import { keptFrom, keptUntil, type PaintedDay } from "./arrival-times.js";
import {
  refusalOf,
  staffReason,
  type Arrival,
  type BookingRefusal,
  type StaffReason,
} from "./refusals.js";
import type { OnlineBookingSettings } from "./settings.js";
import { zoneLimits } from "./size-check.js";

/** Never more than the save takes, or a time could be offered that the save cannot find. */
export const OFFER_STEPS = 100;

export interface DayBooking extends RoomBooking {
  /** Not told by `mayMove`: Waitron also stops moving its own choice shortly before the arrival. */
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
  /** Every booking of the day that holds a table or waits for one. */
  bookings: readonly DayBooking[];
  busy: RoomQuestion["busy"];
  layouts: ReadonlyMap<string, RoomLayout>;
  /** The layout in force at each arrival, by the arrival's time. */
  layoutOf: ReadonlyMap<string, string>;
}

export interface GuestAsk {
  party: number;
  /** null: anywhere. */
  zoneId: string | null;
  /** The booking being changed. */
  changing?: string;
}

export interface OfferedTime {
  date: string;
  time: string;
  businessDay: string;
  /** The areas with a table for the party. */
  zoneIds: readonly string[];
  /** HH:MM; null: the rest of the service. */
  until: string | null;
  untilAt: Date;
  asks: StaffReason | null;
  asksLimit: number | null;
}

export type DayWord = "open" | "full" | "closed" | "too_many";

/** What a guest who asks for one arrival is offered; it is undefined as for `refusalOf`. */
export function offerAt(
  day: BookingDay,
  ask: GuestAsk,
  arrival: Arrival | undefined,
  steps = OFFER_STEPS,
  facts = roomFacts(day.layouts),
): OfferedTime | BookingRefusal {
  const { party, changing } = ask;
  const others = day.bookings.filter(({ id }) => id !== changing);
  const guestsThen = others
    .filter(({ from }) => from === arrival?.at.getTime())
    .reduce((guests, other) => guests + other.party, 0);
  const refusal = refusalOf(ask, arrival, { ...day, guestsThen });
  if (refusal !== null) return refusal;
  const { businessDay, date, time, at, profile } = arrival!;
  const kept = keptUntil(keptFrom(day.day, time)!, at, businessDay, day.clock);
  const layout = day.layoutOf.get(time)!;
  const changed = day.bookings.find(({ id }) => id === changing);
  const limits = zoneLimits(profile, party);
  const wanted = {
    id: changing ?? "new",
    party,
    from: at.getTime(),
    until: kept.until.getTime(),
    layout,
    zoneLimits: limits,
    held: changed?.held ?? [],
  };
  const walkInTables = new Map(profile.zones?.map(({ zoneId, walkInTables: n }) => [zoneId, n]));
  const { tables, units } = day.layouts.get(layout)!;
  const places = [...tables.map(({ id, zoneId }) => ({ zoneId, tableIds: [id] })), ...units];
  const finds = (zoneId: string, mayMove: boolean) =>
    findsPlace(
      {
        layouts: day.layouts,
        busy: day.busy,
        bookings: [...others, { ...wanted, zoneIds: [zoneId], mayMove }],
        walkInTables,
        wanted: wanted.id,
        steps,
      },
      facts,
    );
  // The save keeps tables a person chose while they serve, over any number that limits their area.
  const keepsChosen = (zoneId: string) =>
    changed?.chosenBy === "person" &&
    (limits === null || limits.has(zoneId)) &&
    changed.held.every((id) =>
      places.some((place) => place.zoneId === zoneId && place.tableIds.includes(id)),
    ) &&
    finds(zoneId, false);
  const zoneIds = [...new Set(places.map(({ zoneId }) => zoneId))].filter(
    (zoneId) =>
      (ask.zoneId === null || zoneId === ask.zoneId) &&
      (keepsChosen(zoneId) || finds(zoneId, true)),
  );
  if (zoneIds.length === 0) return "full";
  return {
    date,
    time,
    businessDay,
    zoneIds,
    until: kept.openEnded ? null : venueLocalMoment(kept.until, day.clock)!.timeOfDay,
    untilAt: kept.until,
    ...staffReason(profile.accept, party, at, day.now),
  };
}

/** The day's answers in order; it gives way before each, so that a sale is not kept waiting. */
async function* answers(day: BookingDay, ask: GuestAsk) {
  const facts = roomFacts(day.layouts);
  for (const arrival of day.arrivals) {
    await setImmediate();
    yield { arrival, answer: offerAt(day, ask, arrival, OFFER_STEPS, facts) };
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
export async function offerWord(
  day: BookingDay,
  { party, zoneId, changing }: GuestAsk,
): Promise<DayWord> {
  const empty = { ...day, bookings: [], busy: [] };
  let word: DayWord = "closed";
  for await (const { arrival, answer } of answers(day, { party, zoneId, changing })) {
    if (typeof answer !== "string") return "open";
    if (word === "full" || answer === "off" || answer === "not_open" || answer === "too_late")
      continue;
    const alone = answer === "too_many" ? answer : offerAt(empty, { party, zoneId }, arrival);
    word = typeof alone === "string" ? "too_many" : "full";
  }
  return word;
}
