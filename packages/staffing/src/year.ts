import { readVenueClock, type Transaction } from "@waitron/db";
import { cutoverForBusinessDay } from "@waitron/shared";
import { addDays, readDayPlan, readSeasons, venueLocalMoment } from "@waitron/venue-service";
import { serviceMinuteClock } from "./rota-data.js";
import { resolveStaffing } from "./paint.js";
import { blockSpan } from "./slots.js";
import { listStaffRoles } from "./staff-roles.js";
import { readBreakRule, readSeasonContracts } from "@waitron/workforce";
import { plannedMinutes } from "@waitron/workforce/contract-hours";

interface SeasonHours {
  name: string;
  start: string;
  end: string;
  contracted: Record<string, number>;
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
  if (!days.length) return { seasons, hasContracts: false, roles: [] };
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
        contracted: {},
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
  const roles = await listStaffRoles(tx);
  const contracts = await readSeasonContracts(tx, year, at, seasons);
  const people = contracts
    .map(({ personId, seasons: availability, unbooked }) => ({
      availability,
      unbooked,
      ids: roles.filter((role) => role.holderIds.includes(personId)).map((role) => role.id),
    }))
    .filter((person) => person.ids.length);
  const spare = seasons.map(
    ({ required }, index) =>
      people.reduce((sum, p) => sum + p.availability[index]!.minutes, 0) -
      Object.values(required).reduce((a, b) => a + b, 0),
  );
  for (const { availability, unbooked } of people) {
    let remaining = unbooked;
    for (const i of [...availability.keys()].sort((a, b) => spare[b]! - spare[a]!)) {
      const season = availability[i]!;
      if (!season.perDay) continue;
      const days = Math.min(remaining, season.minutes / season.perDay);
      const taken = Math.round(days * season.perDay);
      season.minutes -= taken;
      spare[i] = spare[i]! - taken;
      remaining -= days;
    }
  }
  for (const [index, { required, contracted }] of seasons.entries()) {
    const staff = people.map(({ availability, ids }) => ({
      ids,
      left: availability[index]!.minutes,
      used: new Map<string, number>(),
    }));
    // A holder already counted elsewhere can switch if another holder can cover those minutes.
    function cover(id: string, wanted: number, seen: Set<string>): number {
      if (seen.has(id)) return 0;
      seen.add(id);
      for (const person of staff) {
        if (!person.ids.includes(id)) continue;
        let found = Math.min(wanted, person.left);
        if (found > 0) person.left -= found;
        else {
          for (const [other, used] of person.used) {
            if (!used) continue;
            found = cover(other, Math.min(wanted, used), seen);
            if (found > 0) {
              person.used.set(other, used - found);
              break;
            }
          }
        }
        if (found > 0) {
          person.used.set(id, (person.used.get(id) ?? 0) + found);
          return found;
        }
      }
      return 0;
    }
    for (const [id, needed] of Object.entries(required)) {
      let left = needed;
      while (left > 0) {
        const covered = cover(id, left, new Set());
        if (!covered) break;
        left -= covered;
      }
      if (needed > left) contracted[id] = needed - left;
    }
    for (const { ids, left } of staff) {
      if (left > 0) contracted[ids[0]!] = (contracted[ids[0]!] ?? 0) + left;
    }
  }
  return {
    seasons,
    hasContracts: contracts.length > 0,
    roles: roles.map(({ id, name }) => ({ id, name })),
  };
}
