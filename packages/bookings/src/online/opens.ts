import { businessDayAt, businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import { addDays, serviceMinuteInstant, weekdayOf } from "@waitron/venue-service";

/** When new dates open to guests. `weekday` counts from Sunday, 0; `at` is `HH:MM`. */
export type Opens =
  | { kind: "daily"; days: number }
  | { kind: "weekly"; weekday: number; at: string; weeks: number }
  | { kind: "monthly"; day: number; at: string; months: 1 | 2 | 3 };

/** The first day of the month `months` after `day`'s. */
function monthStart(day: string, months: number): string {
  const [year, month] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}

/** The opening in the week or month `step` after `today`'s, and the last day open from then on. */
function openingAt(
  opens: Exclude<Opens, { kind: "daily" }>,
  today: string,
  step: number,
  timeZone: string,
): { at: Date; until: string } {
  let day: string;
  let until: string;
  if (opens.kind === "weekly") {
    const monday = addDays(today, 7 * step - ((weekdayOf(today) + 6) % 7));
    day = addDays(monday, (opens.weekday + 6) % 7);
    until = addDays(monday, 7 * opens.weeks - 1);
  } else {
    const lastOfMonth = addDays(monthStart(today, step + 1), -1);
    day = addDays(monthStart(today, step), opens.day - 1);
    if (day > lastOfMonth) day = lastOfMonth;
    until = addDays(monthStart(today, step + opens.months + 1), -1);
  }
  // Asked from the day before, a repeated time is its first occurrence.
  const before = new Date(`${addDays(day, -1)}T00:00:00Z`);
  return { at: serviceMinuteInstant(timeZone, day, opens.at, 0, before), until };
}

function openDates(opens: Opens, now: Date, clock: BusinessDayClock) {
  const today = businessDayAt(clock, now);
  if (opens.kind === "daily") {
    const until = addDays(today, opens.days);
    const at = new Date(businessDayBounds(clock, today).endAt);
    return { until, next: { at, until: addDays(until, 1) } };
  }
  // After midnight the business day can still be in the week or month before the calendar's.
  const openings = [-1, 0, 1, 2].map((step) => openingAt(opens, today, step, clock.timeZone));
  const next = openings.findIndex(({ at }) => at > now);
  return { until: openings[next - 1]!.until, next: openings[next]! };
}

/** The last business day a guest may book. */
export function furthestDay(opens: Opens, now: Date, clock: BusinessDayClock): string {
  return openDates(opens, now, clock).until;
}

/** The next moment days are added, and the first and last of them. */
export function nextOpening(
  opens: Opens,
  now: Date,
  clock: BusinessDayClock,
): { at: Date; from: string; to: string } {
  const { until, next } = openDates(opens, now, clock);
  return { at: next.at, from: addDays(until, 1), to: next.until };
}
