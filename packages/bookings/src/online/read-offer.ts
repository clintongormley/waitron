import { readVenueClock, type Transaction } from "@waitron/db";
import type { BookingRoom } from "@waitron/module";
import { addDays, resolveDepartmentsDays } from "@waitron/venue-service";
import { readRoom } from "../settle-room.js";
import {
  offerAt,
  offerTimes,
  offerWord,
  type BookingDay,
  type DayWord,
  type GuestAsk,
  type OfferedTime,
} from "./offer.js";
import { openDates } from "./opens.js";
import { readPaintedDays } from "./painted-day.js";
import { activeZoneIds } from "./profiles.js";
import { arrivalsOn, type BookingRefusal } from "./refusals.js";
import { readOnlineBookingSettings } from "./settings.js";

export type DepartmentAsk = GuestAsk & { departmentId: string };

/** Reads what `days` share. A day on which no guest can arrive is answered with the reason. */
async function dayReader(
  tx: Transaction,
  room: BookingRoom,
  { departmentId, zoneId }: DepartmentAsk,
  days: readonly string[],
  now: Date,
) {
  const { doc: settings } = await readOnlineBookingSettings(tx, departmentId);
  const clock = await readVenueClock(tx);
  const { furthest } = openDates(settings.opens, now, clock);
  const open = settings.enabled ? days.filter((day) => day <= furthest) : [];
  const painted = await readPaintedDays(tx, departmentId, open);
  const hours = await resolveDepartmentsDays(tx, [departmentId], [...painted.keys()], clock);
  const noSuchZone = zoneId !== null && !(await activeZoneIds(tx, departmentId)).has(zoneId);

  return async (businessDay: string): Promise<BookingDay | "off" | "not_open"> => {
    const day = painted.get(businessDay);
    const { ranges } = hours.get(departmentId)?.get(businessDay) ?? { ranges: [] };
    let arrivals = day ? arrivalsOn(day, ranges, businessDay, clock.timeZone) : [];
    if (!day || arrivals.length === 0) return settings.enabled ? "not_open" : "off";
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
  };
}

/** The times a guest may choose on `businessDay`. */
export async function offerDay(
  tx: Transaction,
  room: BookingRoom,
  ask: DepartmentAsk,
  businessDay: string,
  now: Date,
): Promise<readonly OfferedTime[]> {
  const day = await (await dayReader(tx, room, ask, [businessDay], now))(businessDay);
  return typeof day === "string" ? [] : offerTimes(day, ask);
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
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  const read = await dayReader(tx, room, ask, days, now);
  const words = new Map<string, DayWord>();
  for (const businessDay of days) {
    const day = await read(businessDay);
    words.set(businessDay, typeof day === "string" ? "closed" : await offerWord(day, ask));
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
  const read = await dayReader(tx, room, ask, businessDay ? [businessDay] : [], now);
  const day = await read(businessDay ?? "");
  if (typeof day === "string") return day;
  const arrival = day.arrivals.find(({ date, time }) => date === ask.date && time === ask.time);
  return offerAt(day, ask, arrival);
}
