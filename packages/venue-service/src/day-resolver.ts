import { eq } from "drizzle-orm";
import { readVenueClockAndPlace, floorZones, type Transaction } from "@waitron/db";
import type { PreparedServiceDay } from "@waitron/module";
import { cutoverForBusinessDay, type BusinessDayClock } from "@waitron/shared";
import { layerPaint, layerZonePaint } from "./day-paint.js";
import { cutToOwnDay } from "./calendar-cut.js";
import { addDays, weekdayOf } from "./hours-rules.js";
import type { LocalDate } from "./hours-types.js";
import { serviceDayWallContext, type ServiceDayContext } from "./service-day-context.js";
import { seasonOn, type Season } from "./season-rules.js";
import { readDepartmentSeasonWeeks, readZoneSeasonWeeks, type SeasonDays } from "./season-weeks.js";
import { readSeasons } from "./seasons.js";
import {
  onDay,
  rangeSpan,
  serviceMomentAt,
  type ClosedRange,
  type ServiceMoment,
  type ServiceRange,
} from "./service-day.js";
import { holidayReadsAt, type HolidayReads } from "./holidays.js";
import { specialDayOccurrences, specialDaysOn, type SpecialDayOccurrence } from "./special-days.js";

import { storedSpecialDayOccurrences } from "./special-day-occurrences.js";

export interface ResolvedDepartmentDay {
  businessDay: LocalDate;
  seasonId: string | null;
  ranges: ServiceRange[];
}

function fromChangeover<T extends { startsAt: string; endsAt: string }>(
  ranges: readonly T[],
  cutover: string,
): T[] {
  return [...ranges].sort((a, b) => rangeSpan(a, cutover).start - rangeSpan(b, cutover).start);
}

const fromStart = <T extends ClosedRange>(ranges: readonly T[] | undefined, cutover: string): T[] =>
  (ranges ?? []).map((range) => onDay(range, cutover));

/** Each day's season ranges as {@link cutToOwnDay} draws them, `anchor` being the start in force
 *  when the days are read. */
export interface CalendarCut {
  anchor: string;
}

type WallDay = Pick<ServiceDayContext, "dayCutover" | "endMinute">;

/** Each day's own start and length for {@link cutSeason}; undefined when nothing is cut. */
function cutDays(
  clock: BusinessDayClock,
  businessDays: readonly LocalDate[],
  cut: CalendarCut | undefined,
): { anchor: string; days: ReadonlyMap<LocalDate, WallDay> } | undefined {
  // Without start changes every day's clock-face span (endMinute) is 1440 minutes from the
  // clock's one start, and that start is the anchor, so no range is cut.
  if (cut === undefined || clock.cutoverChanges.length === 0) return undefined;
  return {
    anchor: cut.anchor,
    days: new Map(businessDays.map((day) => [day, serviceDayWallContext(clock, day)])),
  };
}

function cutSeason<T extends ClosedRange>(
  ranges: readonly T[],
  cut: ReturnType<typeof cutDays>,
  day: LocalDate,
  painted: boolean,
): readonly T[] {
  if (cut === undefined || ranges.length === 0) return ranges;
  const own = cut.days.get(day)!;
  // The paint layer works on one 1440-minute day and skips a range crossing its changeover.
  const drawn = painted ? { ...own, endMinute: Math.min(own.endMinute, 1440) } : own;
  return ranges.flatMap((range) => cutToOwnDay(range, drawn, cut.anchor) ?? []);
}

function resolveDayRanges<T extends ClosedRange>(
  seasonRanges: readonly T[],
  special: SpecialDayOccurrence | null | undefined,
  wall: ReturnType<typeof cutDays>,
  day: LocalDate,
  cutover: string,
  overlay: (season: readonly T[], special: SpecialDayOccurrence) => T[],
): readonly T[] {
  if (special?.closedAllDay) return [];
  const season = cutSeason(fromStart(seasonRanges, cutover), wall, day, special != null);
  return special == null ? season : overlay(season, special);
}

/** Each day's season, and the special day standing on it, for the days it was read for. */
export interface DayPlan {
  seasonIdOn: ReadonlyMap<LocalDate, string | null>;
  special: ReadonlyMap<LocalDate, SpecialDayOccurrence | null>;
}

export async function readDayPlan(
  tx: Transaction,
  businessDays: readonly LocalDate[],
  venueSeasons?: readonly Season[],
  readDates?: HolidayReads["dates"],
): Promise<DayPlan> {
  const seasons = venueSeasons ?? (await readSeasons(tx));
  return {
    seasonIdOn: new Map(businessDays.map((day) => [day, seasonOn(seasons, day)?.id ?? null])),
    special: await specialDaysOn(tx, businessDays, readDates),
  };
}

/** A special day's name, its dates, and the plan of its stored dates, each date standing for this
 *  special day alone, whatever another repeating one would put there; null when the venue has
 *  no such special day. */
export async function readSpecialDayPlan(
  tx: Transaction,
  specialDayId: string,
): Promise<{ name: string; dates: SpecialDayOccurrence[]; plan: DayPlan } | null> {
  const found = await specialDayOccurrences(tx, specialDayId);
  if (found === null) return null;
  const dates = found.occurrences;
  return { name: found.name, dates, plan: storedSpecialPlan(dates, await readSeasons(tx)) };
}

function storedSpecialPlan(
  dates: readonly SpecialDayOccurrence[],
  seasons: readonly Season[],
): DayPlan {
  return {
    seasonIdOn: new Map(
      dates.map((d) => [d.storedDate, seasonOn(seasons, d.storedDate)?.id ?? null]),
    ),
    special: new Map(dates.map((d) => [d.storedDate, d])),
  };
}

export async function readStoredSpecialDayPlan(tx: Transaction): Promise<DayPlan> {
  const dates = await storedSpecialDayOccurrences(tx);
  return storedSpecialPlan(dates, dates.length ? await readSeasons(tx) : []);
}

/** A clock and day plan read once for several reads; `moment` is `at`'s place on the clock. */
export interface ServiceDay {
  clock: BusinessDayClock;
  at?: Date;
  moment?: ServiceMoment | null;
  plan?: DayPlan;
}

/** The clock, and the plan for the business day `at` falls in and the one before, read once for
 *  a department and its zones; no plan when the clock cannot place `at`. */
export async function readServiceDayPlan(tx: Transaction, at: Date): Promise<ServiceDay> {
  return serviceDayAt(tx, at, -1);
}

/** The clock and the plan of the business day `at` falls in, for the reads that take it. */
export async function readServiceDay(tx: Transaction, at: Date): Promise<PreparedServiceDay> {
  const day = await serviceDayAt(tx, at, 0);
  return { ...day, businessDay: day.moment?.businessDay ?? null } as ServiceDay &
    PreparedServiceDay;
}

export function serviceDayOf(prepared: PreparedServiceDay | undefined): ServiceDay | undefined {
  return prepared as (ServiceDay & PreparedServiceDay) | undefined;
}

/** `at`'s moment, reusing the one `prepared` worked out when it was read at the same instant. */
export function momentAt(
  at: Date,
  clock: BusinessDayClock,
  prepared: ServiceDay | undefined,
): ServiceMoment | null {
  return prepared?.moment !== undefined && prepared.at?.getTime() === at.getTime()
    ? prepared.moment
    : serviceMomentAt(at, clock);
}

async function serviceDayAt(tx: Transaction, at: Date, firstDay: 0 | -1): Promise<ServiceDay> {
  const { clock, place } = await readVenueClockAndPlace(tx);
  const moment = serviceMomentAt(at, clock);
  if (moment === null) return { clock, at, moment };
  const days = firstDay === 0 ? [] : [addDays(moment.businessDay, firstDay)];
  return {
    clock,
    at,
    moment,
    plan: await readDayPlan(
      tx,
      [...days, moment.businessDay],
      undefined,
      holidayReadsAt(tx, place).dates,
    ),
  };
}

async function planFor(
  tx: Transaction,
  businessDays: readonly LocalDate[],
  given: DayPlan | undefined,
): Promise<DayPlan> {
  if (given === undefined) return readDayPlan(tx, businessDays);
  for (const day of businessDays)
    if (!given.seasonIdOn.has(day) || !given.special.has(day))
      throw new Error(`the day plan does not cover ${day}`);
  return given;
}

/** The seasons and weekdays of the days that take their season's week. */
function seasonDays(plan: DayPlan, businessDays: readonly LocalDate[]): SeasonDays {
  const seasonIds = new Set<string>();
  const weekdays = new Set<number>();
  for (const day of businessDays) {
    const seasonId = plan.seasonIdOn.get(day);
    if (seasonId == null || plan.special.get(day)?.closedAllDay) continue;
    seasonIds.add(seasonId);
    weekdays.add(weekdayOf(day));
  }
  return { seasonIds: [...seasonIds], weekdays: [...weekdays] };
}

/** A special-day date closed all day has no hours, and otherwise has its paint laid over the
 *  season's day. Any other day has its season's week. */
export async function resolveDepartmentDays(
  tx: Transaction,
  departmentId: string,
  businessDays: readonly LocalDate[],
  clock: BusinessDayClock,
  given?: DayPlan,
): Promise<Map<LocalDate, ResolvedDepartmentDay>> {
  return (
    (await resolveDepartmentsDays(tx, [departmentId], businessDays, clock, given)).get(
      departmentId,
    ) ?? new Map()
  );
}

/** {@link resolveDepartmentDays} for several departments, reading their season weeks in one
 *  statement; keyed by department id. */
export async function resolveDepartmentsDays(
  tx: Transaction,
  departmentIds: readonly string[],
  businessDays: readonly LocalDate[],
  clock: BusinessDayClock,
  given?: DayPlan,
  cut?: CalendarCut,
): Promise<Map<string, Map<LocalDate, ResolvedDepartmentDay>>> {
  const resolved = new Map<string, Map<LocalDate, ResolvedDepartmentDay>>();
  if (businessDays.length === 0 || departmentIds.length === 0) return resolved;
  const plan = await planFor(tx, businessDays, given);
  const allWeeks = await readDepartmentSeasonWeeks(
    tx,
    departmentIds,
    clock.dayCutover,
    seasonDays(plan, businessDays),
  );
  const cutovers = new Map(businessDays.map((day) => [day, cutoverForBusinessDay(clock, day)]));
  const wall = cutDays(clock, businessDays, cut);
  for (const departmentId of departmentIds) {
    const weeks = allWeeks.get(departmentId) ?? new Map<string, ServiceRange[][]>();
    const days = new Map<LocalDate, ResolvedDepartmentDay>();
    for (const day of businessDays) {
      const seasonId = plan.seasonIdOn.get(day) ?? null;
      const cutover = cutovers.get(day)!;
      const ranges = resolveDayRanges(
        (seasonId === null ? undefined : weeks.get(seasonId)?.[weekdayOf(day)]) ?? [],
        plan.special.get(day),
        wall,
        day,
        cutover,
        (season, special) =>
          layerPaint(season, fromStart(special.paint.get(departmentId), cutover), cutover),
      );
      days.set(day, { businessDay: day, seasonId, ranges: fromChangeover(ranges, cutover) });
    }
    resolved.set(departmentId, days);
  }
  return resolved;
}

/** A special-day date closed all day closes no zone, and otherwise has its
 *  zone paint laid over the season's closures. Any other day has its season's week. */
export async function resolveZoneClosedDays(
  tx: Transaction,
  zoneIds: readonly string[] | undefined,
  businessDays: readonly LocalDate[],
  clock: BusinessDayClock,
  given?: DayPlan,
  cut?: CalendarCut,
): Promise<Map<string, Map<LocalDate, ClosedRange[]>>> {
  const resolved = new Map<string, Map<LocalDate, ClosedRange[]>>();
  if (zoneIds?.length === 0 || businessDays.length === 0) return resolved;
  const zones =
    zoneIds ??
    (
      await tx.select({ zoneId: floorZones.id }).from(floorZones).where(eq(floorZones.active, true))
    ).map((row) => row.zoneId);
  const plan = await planFor(tx, businessDays, given);
  const weeks = await readZoneSeasonWeeks(
    tx,
    zoneIds,
    clock.dayCutover,
    seasonDays(plan, businessDays),
  );
  const cutovers = new Map(businessDays.map((day) => [day, cutoverForBusinessDay(clock, day)]));
  const wall = cutDays(clock, businessDays, cut);
  for (const zoneId of zones) {
    const days = new Map<LocalDate, ClosedRange[]>();
    for (const day of businessDays) {
      const seasonId = plan.seasonIdOn.get(day) ?? null;
      const cutover = cutovers.get(day)!;
      const ranges = resolveDayRanges(
        (seasonId === null ? undefined : weeks.get(zoneId)?.get(seasonId)?.[weekdayOf(day)]) ?? [],
        plan.special.get(day),
        wall,
        day,
        cutover,
        (season, special) =>
          layerZonePaint(season, fromStart(special.zonePaint.get(zoneId), cutover), cutover),
      );
      days.set(day, fromChangeover(ranges, cutover));
    }
    resolved.set(zoneId, days);
  }
  return resolved;
}
