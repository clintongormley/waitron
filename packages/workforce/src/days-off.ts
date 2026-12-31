import { addDay, businessDayBoundaryAt, type BusinessDayClock } from "@waitron/shared";
import type { RulesOn } from "./work-rules.js";
import type { PlannedShift } from "./roster-validation.js";

type Shift = Pick<PlannedShift, "startsAt" | "endsAt" | "shiftId"> & { businessDay: string };
type Lookup = (day: string) => Pick<RulesOn, "figures" | "source"> | null;
const HALF_DAY_WITHOUT_LIMIT = 240;
const REST = 36 * 3600000;

// One person's shifts in start order. Allocated rest is unavailable even if next week's rule differs.
export function daysOff(
  personId: string,
  shifts: readonly Shift[],
  weeks: readonly string[],
  clock: BusinessDayClock,
  lookup: Lookup,
  planned: ReadonlyMap<string, number>,
) {
  const minutes = new Map<string, number>();
  const work = shifts.filter((s) => lookup(s.businessDay));
  for (const { businessDay, shiftId } of work)
    minutes.set(businessDay, (minutes.get(businessDay) ?? 0) + (planned.get(shiftId) ?? 0));
  const boundary = (day: string) => Date.parse(businessDayBoundaryAt(clock, day));
  let takenUntil = -Infinity;
  const warnings = [];
  for (const weekStart of weeks) {
    const days = Array.from({ length: 7 }, (_, i) => addDay(weekStart, i));
    if (!days.some((d) => minutes.has(d))) continue;
    let rules;
    for (const day of days.slice().reverse()) {
      rules = lookup(day);
      if (rules) break;
    }
    const pattern = rules?.figures?.daysOff;
    if (!rules?.figures || !pattern) continue;
    const free = (day: string) => !minutes.has(day) && boundary(day) >= takenUntil;
    let kept = false;
    if (pattern === "two_together") {
      for (const day of [addDay(weekStart, -1), ...days]) {
        if (free(day) && free(addDay(day, 1))) {
          takenUntil = boundary(addDay(day, 2));
          kept = true;
          break;
        }
      }
    } else if (pattern === "day_and_half") {
      const start = boundary(weekStart),
        end = boundary(addDay(weekStart, 7));
      let since = takenUntil;
      for (const shift of work) {
        const until = Date.parse(shift.startsAt);
        if (until > start && since < end && until - since >= REST) {
          takenUntil = since + REST;
          kept = true;
          break;
        }
        since = Math.max(since, Date.parse(shift.endsAt));
      }
      if (!kept && since < end) {
        takenUntil = since + REST;
        kept = true;
      }
    } else {
      const first = days.find(free);
      const half =
        rules.figures.maxDayMinutes === null
          ? HALF_DAY_WITHOUT_LIMIT
          : rules.figures.maxDayMinutes / 2;
      const second = days.find(
        (d) =>
          d !== first &&
          boundary(d) >= takenUntil &&
          (free(d) || (pattern === "day_and_half_day" && minutes.get(d)! <= half)),
      );
      if (first && second) {
        takenUntil = boundary(addDay(first > second ? first : second, 1));
        kept = true;
      }
    }
    if (!kept)
      warnings.push({
        kind: "days_off" as const,
        personId,
        weekStart,
        pattern,
        source: rules.source("daysOff"),
      });
  }
  return warnings;
}
