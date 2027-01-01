import type { BusinessDayClock } from "@waitron/shared";
import { civilDateOf, validateTimeZone, venueMomentAt } from "@waitron/reporting";
import { offsetMinutes } from "./hours-occurrences.js";
import type { LocalDate } from "./hours-types.js";

export interface VenueLocalMoment {
  readonly civilDate: LocalDate;
  readonly weekday: number;
  readonly timeOfDay: string;
  readonly businessDay: string;
}

/**
 * The venue's wall clock at `at`: its calendar date, which owns opening hours, and separately its
 * business day, which turns at the cutover and owns manual station overrides. `null` for a clock
 * that cannot be read.
 */
export function venueLocalMoment(at: Date, clock: BusinessDayClock): VenueLocalMoment | null {
  const moment = venueMomentAt(at, clock);
  if (moment === null) return null;
  return { civilDate: civilDateOf(at, clock.timeZone), ...moment };
}

// The cutover for a given date does not depend on the zone. Use the stored clock to find today.
export function wallClock(stored: BusinessDayClock): BusinessDayClock {
  try {
    validateTimeZone(stored.timeZone);
    return stored;
  } catch {
    return { ...stored, timeZone: "UTC" };
  }
}

const MINUTE_MS = 60_000;

/** The instants after `from`, up to `to`, at which the venue's clock jumps forward or back. */
export function clockChangesBetween(from: Date, to: Date, timeZone: string): Date[] {
  const step = 3 * 60 * MINUTE_MS;
  const changes: Date[] = [];
  for (let start = from.getTime(); start < to.getTime(); start += step) {
    const end = Math.min(start + step, to.getTime());
    if (offsetMinutes(start, timeZone) === offsetMinutes(end, timeZone)) continue;
    let low = Math.floor(start / MINUTE_MS);
    let high = Math.floor(end / MINUTE_MS);
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (offsetMinutes(middle * MINUTE_MS, timeZone) === offsetMinutes(start, timeZone))
        low = middle;
      else high = middle;
    }
    changes.push(new Date(high * MINUTE_MS));
  }
  return changes;
}
