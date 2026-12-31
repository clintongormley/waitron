import { readVenueClock, type Transaction } from "@waitron/db";
import { cutoverForBusinessDay } from "@waitron/shared";
import { addDays, readDayPlan, readSeasons, venueLocalMoment } from "@waitron/venue-service";
import { serviceMinuteClock } from "./rota-data.js";
import { resolveStaffing } from "./paint.js";
import { blockSpan } from "./slots.js";
import { readBreakRule } from "@waitron/workforce";
import { plannedMinutes } from "@waitron/workforce/contract-hours";

interface SeasonHours {
  name: string;
  start: string;
  end: string;
  required: Record<string, number>;
}

export async function readStaffingYear(tx: Transaction, year: number, at: Date) {
  const clock = await readVenueClock(tx);
  const today = venueLocalMoment(at, clock)?.civilDate;
  const first = year + "-01-01";
  const days: string[] = [];
  for (
    let day = today && today > first ? today : first;
    day <= year + "-12-31";
    day = addDays(day, 1)
  )
    days.push(day);

  const seasons: SeasonHours[] = [];
  if (!days.length) return { seasons };
  const calendar = await readSeasons(tx);
  const plan = await readDayPlan(tx, days, calendar);
  const paint = await resolveStaffing(tx, days, { plan, cutover: clock.dayCutover });
  const rule = await readBreakRule(tx);
  let previous: string | undefined;
  for (const day of days) {
    const id = plan.seasonIdOn.get(day);
    if (!id) continue;
    if (previous !== id) {
      seasons.push({
        name: calendar.find((s) => s.id === id)!.name,
        start: day,
        end: day,
        required: {},
      });
      previous = id;
    }
    const season = seasons.at(-1)!;
    season.end = day;
    if (plan.special.get(day)?.closedAllDay) continue;
    const cutover = cutoverForBusinessDay(clock, day);
    const minute = serviceMinuteClock(clock.timeZone, day, cutover);
    const instant = (wall: number) => new Date((minute?.(wall) ?? wall) * 60_000).toISOString();
    for (const blocks of paint.get(day)!.values()) {
      // Only positions continuing in the same area and role share a break.
      const shifts = blocks.flatMap((block, index) => {
        const { start, end } = blockSpan(block, cutover);
        const startsAt = instant(start);
        const endsAt = instant(end > start ? end : 1440);
        return Array.from({ length: block.headcount }, (_, position) => ({
          role: block.staffRoleId,
          personId: block.staffRoleId + ":" + position,
          shiftId: index + ":" + position,
          startsAt,
          endsAt,
        }));
      });
      const minutes = plannedMinutes(shifts, rule);
      for (const { role, shiftId } of shifts)
        season.required[role] = (season.required[role] ?? 0) + minutes.get(shiftId)!;
    }
  }
  return { seasons };
}
