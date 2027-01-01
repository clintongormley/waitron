import { persons } from "@waitron/identity";
import { asc, inArray } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { businessDayAt, cutoverForBusinessDay } from "@waitron/shared";
import { addDays, readDayPlan, readSeasons } from "@waitron/venue-service";
import { serviceMinuteClock } from "./rota-data.js";
import { resolveStaffing } from "./paint.js";
import { blockSpan } from "./slots.js";
import { listStaffRoles } from "./staff-roles.js";
import { readBreakRule, readSeasonContracts } from "@waitron/workforce";
import { plannedMinutes } from "@waitron/workforce/contract-hours";

interface SeasonHours {
  painted: boolean;
  id: string;
  name: string;
  start: string;
  end: string;
  contracted: Record<string, number>;
  required: Record<string, number>;
}

export async function readStaffingYear(tx: Transaction, year: number, at: Date) {
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, at);
  const first = year + "-01-01";
  const days: string[] = [];
  for (
    let day = today && today > first ? today : first;
    day <= year + "-12-31";
    day = addDays(day, 1)
  )
    days.push(day);

  const seasons: SeasonHours[] = [];
  async function readYear() {
    const { people, contracts } = await readSeasonContracts(tx, year, at, seasons);
    const byId = new Map(people.map((person) => [person.personId, person]));
    const names = await tx
      .select({ id: persons.id, name: persons.displayName })
      .from(persons)
      .where(inArray(persons.id, [...byId.keys()]))
      .orderBy(asc(persons.displayName), asc(persons.id));
    return { contracts, people: names.map(({ id, name }) => ({ ...byId.get(id)!, name })) };
  }
  if (!days.length)
    return { today, seasons, hasContracts: false, roles: [], people: (await readYear()).people };
  const calendar = await readSeasons(tx);
  const plan = await readDayPlan(tx, days, calendar);
  const paintedSeasons = new Set<string>();
  const paint = await resolveStaffing(tx, days, {
    paintedSeasons,
    plan,
    cutover: clock.dayCutover,
  });
  const rule = await readBreakRule(tx);
  let previous: string | undefined;
  for (const day of days) {
    const id = plan.seasonIdOn.get(day);
    if (!id) continue;
    if (previous !== id) {
      seasons.push({
        id,
        painted: paintedSeasons.has(id),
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
      const ending = new Map<string, string[]>();
      const shifts = blocks.flatMap((block, index) => {
        const { start, end } = blockSpan(block, cutover);
        const startsAt = instant(start);
        const endsAt = instant(end > start ? end : 1440);
        const key = block.staffRoleId + ":" + endsAt;
        const positions = ending.get(key) ?? [];
        ending.set(key, positions);
        return Array.from({ length: block.headcount }, (_, position) => {
          const personId =
            ending.get(block.staffRoleId + ":" + startsAt)?.pop() ?? index + ":" + position;
          positions.push(personId);
          return {
            role: block.staffRoleId,
            personId,
            shiftId: index + ":" + position,
            startsAt,
            endsAt,
          };
        });
      });
      const minutes = plannedMinutes(shifts, rule);
      for (const { role, shiftId } of shifts)
        season.required[role] = (season.required[role] ?? 0) + minutes.get(shiftId)!;
    }
  }
  const roles = await listStaffRoles(tx);
  const { contracts, people: yearPeople } = await readYear();
  const people = contracts
    .map(({ personId, seasons: availability, unbooked }) => ({
      availability,
      unbooked,
      ids: roles.filter((role) => role.holderIds.includes(personId)).map((role) => role.id),
    }))
    .filter((person) => person.ids.length);
  function allocate({ required }: SeasonHours, index: number, absent?: number) {
    const contracted: Record<string, number> = {};
    const staff = people.map(({ availability, ids }, i) => ({
      ids,
      left: i === absent ? 0 : availability[index]!.minutes,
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
              person.used.set(other, person.used.get(other)! - found);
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
    return { staff, contracted, covered: Object.values(contracted).reduce((a, b) => a + b, 0) };
  }

  for (const [person, { availability, unbooked }] of people.entries()) {
    if (!unbooked) continue;
    let remaining = unbooked;
    // Only the cover lost without this person needs their hours, even if they were assigned first.
    const free = seasons.map((season, i) => {
      const minutes = availability[i]!.minutes;
      if (!minutes) return 0;
      const needed = allocate(season, i).covered - allocate(season, i, person).covered;
      return minutes - needed;
    });
    const order = [...availability.keys()].sort((a, b) => free[b]! - free[a]!);
    for (const spareOnly of [true, false]) {
      for (const i of order) {
        const season = availability[i]!;
        if (!remaining || !season.perDay) continue;
        const days = Math.min(remaining, (spareOnly ? free[i]! : season.minutes) / season.perDay);
        season.minutes -= Math.round(days * season.perDay);
        remaining -= days;
      }
    }
  }
  for (const [index, season] of seasons.entries()) {
    const { staff, contracted } = allocate(season, index);
    for (const { ids, left } of staff) {
      if (left > 0) contracted[ids[0]!] = (contracted[ids[0]!] ?? 0) + left;
    }
    season.contracted = contracted;
  }
  return {
    today,
    seasons,
    people: yearPeople,
    hasContracts: contracts.length > 0,
    roles: roles.map(({ id, name }) => ({ id, name })),
  };
}
