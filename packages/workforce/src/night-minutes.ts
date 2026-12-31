import type { RuleFigures } from "@waitron/country";
import { addDay, calendarDateKey, formatClockTime, type BusinessDayClock } from "@waitron/shared";
import { localTimeOccurrences } from "@waitron/venue-service/hours-occurrences";
import type { PlannedShift } from "./roster-validation.js";
import type { RulesOn } from "./work-rules.js";
type Shift = Pick<PlannedShift, "startsAt" | "endsAt">;
type Night = Pick<RuleFigures["night"], "startMinute" | "endMinute">;
const minute = 60000;

export function nightMinutes(
  shift: Shift,
  { startMinute, endMinute }: Night,
  { timeZone }: BusinessDayClock,
) {
  const start = Date.parse(shift.startsAt),
    end = Date.parse(shift.endsAt);
  const from = formatClockTime(startMinute * minute, "UTC"),
    to = formatClockTime(endMinute * minute, "UTC");
  const last = calendarDateKey(end, timeZone);
  let total = 0;
  for (
    let day = addDay(calendarDateKey(start, timeZone), from > to ? -1 : 0);
    day <= last;
    day = addDay(day, 1)
  ) {
    const starts = localTimeOccurrences(day, from, timeZone);
    const ends = localTimeOccurrences(from > to ? addDay(day, 1) : day, to, timeZone);
    if (starts.length !== 1 || ends.length !== 1) {
      // A skipped or repeated boundary has no unique instant. Count each worked minute by its clock reading.
      let worked = 0;
      for (let at = start; at < end; at += minute) {
        const time = formatClockTime(at, timeZone);
        if (from > to ? time >= from || time < to : time >= from && time < to) worked++;
      }
      return worked;
    }
    total += Math.max(0, Math.min(end, ends[0]!.getTime()) - Math.max(start, starts[0]!.getTime()));
  }
  return total / minute;
}
export function nightWarning(
  shift: Shift & { personId: string; shiftId: string; businessDay: string },
  rules: { figures: { night: Night & { warn: boolean } } | null; source: RulesOn["source"] } | null,
  clock: BusinessDayClock,
) {
  const night = rules?.figures?.night;
  if (!rules || !night?.warn) return [];
  const minutes = nightMinutes(shift, night, clock);
  const { personId, shiftId, businessDay } = shift;
  const { startMinute, endMinute } = night;
  return minutes
    ? [
        {
          kind: "night" as const,
          personId,
          shiftId,
          businessDay,
          minutes,
          startMinute,
          endMinute,
          source: rules.source("night"),
        },
      ]
    : [];
}
