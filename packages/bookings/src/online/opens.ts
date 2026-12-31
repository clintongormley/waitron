import { businessDayAt, businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import { addDays, serviceMinuteInstant, weekdayOf } from "@waitron/venue-service/hours-occurrences";

/** When new dates open to guests. `weekday` counts from Sunday, 0; `at` is `HH:MM`. */
export type Opens =
  | { kind: "daily"; days: number }
  | { kind: "weekly"; weekday: number; at: string; weeks: number }
  | { kind: "monthly"; day: number; at: string; months: 1 | 2 | 3 };

/** Day `date` of the month `months` after `day`'s; 0 is the last day of the month before that. */
function dayInMonth(day: string, months: number, date: number): string {
  const [year, month] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + months, date)).toISOString().slice(0, 10);
}

/** The last business day a guest may book, and the next moment days are added, `from` to `to`. */
export function openDates(
  opens: Opens,
  now: Date,
  clock: BusinessDayClock,
): { furthest: string; next: { at: Date; from: string; to: string } } {
  const today = businessDayAt(clock, now);
  if (opens.kind === "daily") {
    const furthest = addDays(today, opens.days);
    const added = addDays(furthest, 1);
    const at = new Date(businessDayBounds(clock, today).endAt);
    return { furthest, next: { at, from: added, to: added } };
  }
  // After midnight the business day can still be in the week or month before the calendar's.
  const openings = [-1, 0, 1, 2].map((step) => release(opens, today, step, clock));
  const index = openings.findIndex(({ at }) => at > now);
  const furthest = openings[index - 1]!.until;
  const { at, until } = openings[index]!;
  return { furthest, next: { at, from: addDays(furthest, 1), to: until } };
}

function release(
  opens: Exclude<Opens, { kind: "daily" }>,
  today: string,
  step: number,
  clock: BusinessDayClock,
) {
  let day: string;
  let until: string;
  if (opens.kind === "weekly") {
    const monday = addDays(today, 7 * step - ((weekdayOf(today) + 6) % 7));
    day = addDays(monday, (opens.weekday + 6) % 7);
    until = addDays(monday, 7 * opens.weeks - 1);
  } else {
    const lastOfMonth = dayInMonth(today, step + 1, 0);
    day = dayInMonth(today, step, opens.day);
    if (day > lastOfMonth) day = lastOfMonth;
    until = dayInMonth(today, step + opens.months + 1, 0);
  }
  // Asked from the day before, a repeated time is its first occurrence.
  const before = new Date(`${addDays(day, -1)}T00:00:00Z`);
  return { at: serviceMinuteInstant(clock.timeZone, day, opens.at, 0, before), until };
}

export function opensAt(opens: Opens, date: string, clock: BusinessDayClock): Date {
  if (opens.kind === "daily")
    return new Date(businessDayBounds(clock, addDays(date, -opens.days)).startAt);
  // Weekly releases include the week of release. Monthly ones start with the following month.
  return release(opens, date, opens.kind === "weekly" ? 1 - opens.weeks : -opens.months, clock).at;
}
