import {
  calendarDateOfTime,
  localTimeOccurrences,
  type ServiceRange,
} from "@waitron/venue-service";
import { arrivalTimes, type ArrivalTime, type PaintedDay } from "./arrival-times.js";
import type { BookingProfile } from "./profile.js";
import type { OnlineBookingSettings } from "./settings.js";
import { zoneLimits } from "./size-check.js";

/** Why a guest cannot book a time; `asks_staff` only for a guest who changes a booking. */
export type BookingRefusal = "off" | "not_open" | "too_late" | "too_many" | "full" | "asks_staff";

/** Why staff must accept a booking. */
export type StaffReason = "partySize" | "notice" | "always";

/** A time guests may choose; `date` is the calendar's, the next day's after midnight. */
export interface Arrival extends ArrivalTime {
  businessDay: string;
  date: string;
  at: Date;
}

/** The business day's arrival times: none the clock skips, and the first of one it repeats. */
export function arrivalsOn(
  day: PaintedDay,
  open: readonly ServiceRange[],
  businessDay: string,
  timeZone: string,
): Arrival[] {
  return arrivalTimes(day, open).flatMap(({ time, profile }) => {
    const date = calendarDateOfTime(businessDay, time, day.dayCutover);
    const [at] = localTimeOccurrences(date, time, timeZone);
    return at === undefined ? [] : [{ businessDay, date, time, at, profile }];
  });
}

const sooner = (at: Date, now: Date, minutes: number) =>
  at.getTime() - now.getTime() < minutes * 60_000;

/** `asksLimit` is in guests for `partySize` and in hours for `notice`. */
export function staffReason(
  accept: BookingProfile["accept"],
  party: number,
  at: Date,
  now: Date,
): { asks: StaffReason | null; asksLimit: number | null } {
  if (accept.kind === "never") return { asks: null, asksLimit: null };
  if (accept.kind === "always") return { asks: "always", asksLimit: null };
  const { partiesOver, lessThanHours } = accept;
  if (partiesOver !== null && party > partiesOver)
    return { asks: "partySize", asksLimit: partiesOver };
  if (lessThanHours !== null && sooner(at, now, lessThanHours * 60))
    return { asks: "notice", asksLimit: lessThanHours };
  return { asks: null, asksLimit: null };
}

/**
 * The first rule that refuses the booking, before any search for a table. `arrival` is undefined
 * when the time asked for is not one of its day's.
 */
export function refusalOf(
  { party, zoneId, changing }: { party: number; zoneId: string | null; changing?: string },
  arrival: Arrival | undefined,
  {
    settings,
    furthest,
    guestsThen,
    now,
  }: {
    settings: Pick<OnlineBookingSettings, "enabled" | "lastBookingMinutes">;
    /** The last business day open to guests, from `openDates`. */
    furthest: string;
    /** Guests already arriving at that instant, without those of the booking being changed. */
    guestsThen: number;
    now: Date;
  },
): BookingRefusal | null {
  if (!settings.enabled) return "off";
  if (arrival === undefined || arrival.businessDay > furthest) return "not_open";
  const { at, profile } = arrival;
  if (sooner(at, now, settings.lastBookingMinutes)) return "too_late";
  const zones = zoneLimits(profile, party);
  if (zones !== null && (zoneId === null ? zones.size === 0 : !zones.has(zoneId)))
    return "too_many";
  const most = profile.arrivals.kind === "any" ? profile.arrivals.guestsPerTime : null;
  if (most !== null && party > most) return "too_many";
  if (most !== null && guestsThen + party > most) return "full";
  if (changing !== undefined && staffReason(profile.accept, party, at, now).asks !== null)
    return "asks_staff";
  return null;
}
