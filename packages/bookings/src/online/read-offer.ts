import { readVenueClock, type Transaction } from "@waitron/db";
import type { BookingRoom, GuestTimeAsk } from "@waitron/module";
import { businessDayAt } from "@waitron/shared";
import { addDays, rangeDates, resolveDepartmentsDays } from "@waitron/venue-service";
import { and, eq } from "drizzle-orm";
import { bookingsWhere } from "../booking-rows.js";
import { bookings as bookingRows } from "../schema/bookings.js";
import { readRoom } from "../settle-room.js";
import {
  offerAt,
  firstOffer,
  offerTimes,
  offerWord,
  type BookingDay,
  type ChangedBooking,
  type DayWord,
  type GuestAsk,
  type OfferedTime,
} from "./offer.js";
import { openDates } from "./opens.js";
import { readPaintedDays } from "./painted-day.js";
import { pausedDay } from "./pause.js";
import { activeZoneIds } from "./profiles.js";
import { arrivalsOn, type BookingRefusal } from "./refusals.js";
import { readOnlineBookingSettings } from "./settings.js";
import { timeRows } from "./time-rows.js";

type DepartmentAsk = Omit<GuestAsk, "changing"> & {
  departmentId: string;
  /** Without effect unless it is a booking of the department still booked; a request is not. */
  changing?: string;
};

async function changedBooking(
  tx: Transaction,
  { departmentId, changing }: DepartmentAsk,
): Promise<ChangedBooking | undefined> {
  if (changing === undefined) return undefined;
  const [row] = await bookingsWhere(
    tx,
    and(
      eq(bookingRows.id, changing),
      eq(bookingRows.departmentId, departmentId),
      eq(bookingRows.status, "booked"),
    )!,
  );
  return (
    row && {
      id: row.id,
      from: Date.parse(row.arrivesAt),
      until: Date.parse(row.untilAt),
      held: row.tables.flatMap(({ id }) => (id === null ? [] : [id])),
      chosenBy: row.chosenBy,
    }
  );
}

/** Reads what `days` share. A day on which no guest can book is answered with the reason. */
async function dayReader(
  tx: Transaction,
  room: BookingRoom,
  ask: DepartmentAsk,
  days: readonly string[],
  now: Date,
) {
  const { departmentId, party, zoneId } = ask;
  const guest: GuestAsk = { party, zoneId, changing: await changedBooking(tx, ask) };
  const { doc: settings } = await readOnlineBookingSettings(tx, departmentId);
  const clock = await readVenueClock(tx);
  const { furthest } = openDates(settings.opens, now, clock);
  const paused = await pausedDay(tx, departmentId, businessDayAt(clock, now));
  const open = settings.enabled ? days.filter((day) => day <= furthest) : [];
  const painted = await readPaintedDays(tx, departmentId, open);
  const hours = await resolveDepartmentsDays(tx, [departmentId], [...painted.keys()], clock);
  const noSuchZone = zoneId !== null && !(await activeZoneIds(tx, departmentId)).has(zoneId);

  async function read(businessDay: string): Promise<BookingDay | "off" | "not_open" | "paused"> {
    const day = painted.get(businessDay);
    const { ranges } = hours.get(departmentId)?.get(businessDay) ?? { ranges: [] };
    let arrivals = day ? arrivalsOn(day, ranges, businessDay, clock.timeZone) : [];
    if (!day || arrivals.length === 0) return settings.enabled ? "not_open" : "off";
    if (businessDay === paused) return "paused";
    // A profile without a list of zones takes guests in all of them, so also in one that is gone.
    if (noSuchZone)
      arrivals = arrivals.map((each) => ({ ...each, profile: { ...each.profile, zones: [] } }));
    const { layoutOf, question } = await readRoom(
      tx,
      room,
      { departmentId, businessDay, now },
      arrivals.map(({ time, at }) => [time, at]),
      day,
    );
    const { layouts, busy, bookings } = question;
    return { day, arrivals, clock, settings, furthest, now, bookings, busy, layouts, layoutOf };
  }
  return { guest, read };
}

/** The times a guest may choose on `businessDay`. */
export async function offerDay(
  tx: Transaction,
  room: BookingRoom,
  ask: DepartmentAsk,
  businessDay: string,
  now: Date,
): Promise<readonly OfferedTime[]> {
  const { guest, read } = await dayReader(tx, room, ask, [businessDay], now);
  const day = await read(businessDay);
  return typeof day === "string" ? [] : offerTimes(day, guest);
}

/** What a calendar says of each business day from `from` to `to`. */
export async function offerDays(
  tx: Transaction,
  room: BookingRoom,
  ask: DepartmentAsk,
  from: string,
  to: string,
  now: Date,
): Promise<ReadonlyMap<string, DayWord>> {
  const days = rangeDates(from, to);
  const { guest, read } = await dayReader(tx, room, ask, days, now);
  const words = new Map<string, DayWord>();
  for (const businessDay of days) {
    const day = await read(businessDay);
    words.set(businessDay, typeof day === "string" ? "closed" : await offerWord(day, guest));
  }
  return words;
}

/** Whether a guest may book `time` on the calendar's `date`, by the rules and the room of now. */
export async function checkOffer(
  tx: Transaction,
  room: BookingRoom,
  ask: DepartmentAsk & { date: string; time: string },
  now: Date,
): Promise<OfferedTime | BookingRefusal> {
  const businessDay = (await room.arrival(tx, ask))?.businessDay;
  const { guest, read } = await dayReader(tx, room, ask, businessDay ? [businessDay] : [], now);
  const day = await read(businessDay ?? "");
  if (typeof day === "string") return day;
  const arrival = day.arrivals.find(({ date, time }) => date === ask.date && time === ask.time);
  return offerAt(day, guest, arrival);
}

const OTHER_TIMES = 4;

/** What else is free on the day asked for: the nearest times, and the areas free at that time. */
export async function alternatives(
  tx: Transaction,
  room: BookingRoom,
  ask: GuestTimeAsk,
  now: Date,
) {
  const { departmentId, zoneId, date, time } = ask;
  const businessDay = (await room.arrival(tx, ask))?.businessDay;
  if (businessDay === undefined) return { times: [], zones: [] };
  const offers = await offerDay(tx, room, { ...ask, zoneId: null }, businessDay, now);
  const isAsked = (offer: OfferedTime) => offer.date === date && offer.time === time;
  const clock = (at: { date: string; time: string }) => Date.parse(`${at.date}T${at.time}Z`);
  const away = (offer: OfferedTime) => Math.abs(clock(offer) - clock(ask));
  const nearest = offers
    .filter((offer) => !isAsked(offer) && (zoneId === null || offer.zoneIds.includes(zoneId)))
    .sort((a, b) => away(a) - away(b))
    .slice(0, OTHER_TIMES)
    .sort((a, b) => clock(a) - clock(b))
    .map((offer) => (zoneId === null ? offer : { ...offer, zoneIds: [zoneId] }));
  const free = zoneId === null ? [] : (offers.find(isAsked)?.zoneIds ?? []);
  const { zones } = await room.day(tx, { departmentId, businessDay });
  return {
    times: await timeRows(tx, room, departmentId, businessDay, nearest),
    zones: zones
      .filter(({ id }) => id !== zoneId && free.includes(id))
      .map(({ id, name }) => ({ id, name })),
  };
}

export async function nextForTwo(
  tx: Transaction,
  room: BookingRoom,
  departmentId: string,
  today: string,
  furthest: string,
  now: Date,
) {
  const couple = { departmentId, party: 2, zoneId: null };
  for (let from = today; from <= furthest; from = addDays(from, 31)) {
    const end = addDays(from, 30);
    const days = rangeDates(from, end < furthest ? end : furthest);
    const { guest, read } = await dayReader(tx, room, couple, days, now);
    for (const date of days) {
      const day = await read(date);
      if (typeof day === "string") continue;
      const first = await firstOffer(day, guest);
      if (first) return { date: first.date, time: first.time };
    }
  }
  return null;
}
