import { effectiveOrderStart } from "./zone-order-start.js";
import { and, eq, inArray, or } from "drizzle-orm";
import {
  floorPlanSets,
  departments,
  menuPeriods,
  readVenueClock,
  floorZones,
  type Transaction,
} from "@waitron/db";
import type {
  DueFloorLayout,
  PreparedServiceDay,
  ScheduledFloorLayout,
  VenueServiceContribution,
  ZoneFloorLayout,
} from "@waitron/module";
import { classifySavedTimeZone, type BusinessDayClock } from "@waitron/shared";
import { momentAt, resolveDepartmentsDays, serviceDayOf, type DayPlan } from "./day-resolver.js";
import { serviceRuns } from "./menu-timetable.js";
import {
  calendarDateOfTime,
  rangeSpanInDay,
  type ServiceMoment,
  type ServiceRange,
} from "./service-day.js";
import { localTimeOccurrences } from "./hours-occurrences.js";
import { serviceDayContext, type ServiceDayContext } from "./service-day-context.js";

export interface RecordedRun {
  periodId: string;
  startsAt: string;
}

export interface DueDay {
  runs: readonly ServiceRange[];
}

export function occurrenceKey(
  departmentId: string,
  businessDay: string,
  run: ServiceRange,
): string {
  return JSON.stringify([departmentId, businessDay, run.periodId, run.startsAt]);
}

export function recordedRun(
  key: string | null,
  departmentId: string,
  businessDay: string,
): RecordedRun | null {
  if (key === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(key);
  } catch {
    return null;
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length !== 4 ||
    !parsed.every((part) => typeof part === "string")
  )
    return null;
  const [department, day, periodId, startsAt] = parsed as string[];
  return department === departmentId && day === businessDay
    ? { periodId: periodId!, startsAt: startsAt! }
    : null;
}

export function matchRecorded(day: DueDay, recorded: RecordedRun): ServiceRange | null {
  return (
    day.runs.find(
      (run) => run.periodId === recorded.periodId && run.startsAt === recorded.startsAt,
    ) ?? null
  );
}

/** Running → next later today → last that ran today; never a run starting earlier than the
 *  recorded one, which applies only while the record still matches a run. */
export function dueRun(input: {
  day: DueDay;
  minute: number;
  context: ServiceDayContext;
  recorded: RecordedRun | null;
}): ServiceRange | null {
  const { day, minute, context, recorded } = input;
  const matched = recorded === null ? null : matchRecorded(day, recorded);
  const floor = matched === null ? -Infinity : rangeSpanInDay(matched, context).start;
  const runs = day.runs
    .map((run) => ({ run, span: rangeSpanInDay(run, context) }))
    .filter(({ span }) => span.start >= floor);
  const running = runs.find(({ span }) => span.start <= minute && minute < span.end);
  const next = runs.find(({ span }) => span.start > minute);
  const last = runs.filter(({ span }) => span.end <= minute).at(-1);
  return (running ?? next ?? last)?.run ?? null;
}

const NO_LAYOUT: DueFloorLayout = {
  setId: null,
  setName: null,
  occurrence: null,
  periodName: null,
};

async function tableDepartments(tx: Transaction, zoneIds: readonly string[]) {
  if (zoneIds.length === 0) return new Map<string, string>();
  const rows = await tx
    .select({
      zoneId: floorZones.id,
      departmentId: floorZones.departmentId,
      zoneOrderStart: floorZones.orderStart,
      departmentOrderStart: departments.orderStart,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(
      and(
        eq(departments.active, true),
        eq(floorZones.active, true),
        inArray(floorZones.id, [...new Set(zoneIds)]),
      ),
    );
  return new Map(
    rows.flatMap((row) =>
      effectiveOrderStart(row.zoneOrderStart, row.departmentOrderStart) === "table"
        ? [[row.zoneId, row.departmentId] as const]
        : [],
    ),
  );
}

/** The due run's period's set, else the department's default; zone closed times do not affect the due layout. */
export async function dueFloorLayouts(
  tx: Transaction,
  zones: readonly {
    zoneId: string;
    recordedOccurrence: string | null;
    recordedSetId?: string | null;
  }[],
  at: Date,
  prepared?: PreparedServiceDay,
): Promise<ReadonlyMap<string, ZoneFloorLayout>> {
  const departmentOf = await tableDepartments(
    tx,
    zones.map(({ zoneId }) => zoneId),
  );
  const departmentIds = [...new Set(departmentOf.values())];
  const recordedSetIds = [
    ...new Set(
      zones.flatMap(({ recordedSetId }) => (recordedSetId == null ? [] : [recordedSetId])),
    ),
  ];
  const sets =
    departmentIds.length === 0 && recordedSetIds.length === 0
      ? []
      : await tx
          .select({
            setId: floorPlanSets.id,
            departmentId: floorPlanSets.departmentId,
            name: floorPlanSets.name,
            isDefault: floorPlanSets.isDefault,
          })
          .from(floorPlanSets)
          .innerJoin(departments, eq(departments.id, floorPlanSets.departmentId))
          .where(
            and(
              eq(departments.active, true),
              or(
                inArray(floorPlanSets.departmentId, departmentIds),
                inArray(floorPlanSets.id, recordedSetIds),
              ),
            ),
          );
  const setName = new Map(sets.map((set) => [set.setId, set.name]));
  const result = new Map<string, ZoneFloorLayout>(
    zones.map(({ zoneId, recordedSetId }) => [
      zoneId,
      {
        due: NO_LAYOUT,
        planned: false,
        recordedSetName: recordedSetId == null ? null : (setName.get(recordedSetId) ?? null),
      },
    ]),
  );
  const withSets = departmentIds.filter((id) => sets.some((set) => set.departmentId === id));
  if (withSets.length === 0) return result;
  const periods = await tx
    .select({ id: menuPeriods.id, name: menuPeriods.name, setId: menuPeriods.floorPlanSetId })
    .from(menuPeriods)
    .where(inArray(menuPeriods.departmentId, withSets));
  const periodOf = new Map(periods.map((row) => [row.id, row]));
  const day = serviceDayOf(prepared);
  const clock = day?.clock ?? (await readVenueClock(tx));
  const moment = momentAt(at, clock, day);
  const today =
    moment === null
      ? null
      : await dueDays(
          tx,
          withSets,
          moment,
          clock,
          day?.moment?.businessDay === moment.businessDay ? day.plan : undefined,
        );
  for (const departmentId of withSets) {
    const own = sets.filter((set) => set.departmentId === departmentId);
    const fallback = own.find((set) => set.isDefault);
    for (const { zoneId, recordedOccurrence } of zones) {
      if (departmentOf.get(zoneId) !== departmentId) continue;
      const run =
        today === null
          ? null
          : dueRun({
              day: today.days.get(departmentId)!,
              minute: today.moment.minute,
              context: today.context,
              recorded: recordedRun(recordedOccurrence, departmentId, today.moment.businessDay),
            });
      const period = run === null ? undefined : periodOf.get(run.periodId);
      const set = own.find((entry) => entry.setId === period?.setId) ?? fallback;
      result.set(zoneId, {
        ...result.get(zoneId)!,
        planned: true,
        due: {
          setId: set?.setId ?? null,
          setName: set?.name ?? null,
          occurrence:
            run === null ? null : occurrenceKey(departmentId, today!.moment.businessDay, run),
          periodName: period?.name ?? null,
        },
      });
    }
  }
  return result;
}

/** Each department's runs on `moment`'s business day, read with a number of statements
 *  independent of how many departments there are. */
async function dueDays(
  tx: Transaction,
  departmentIds: readonly string[],
  moment: ServiceMoment,
  clock: BusinessDayClock,
  plan: DayPlan | undefined,
): Promise<{ moment: ServiceMoment; context: ServiceDayContext; days: Map<string, DueDay> }> {
  const { businessDay } = moment;
  const context = serviceDayContext(clock, businessDay);
  const resolved = await resolveDepartmentsDays(tx, departmentIds, [businessDay], clock, plan);
  const days = new Map<string, DueDay>();
  for (const departmentId of departmentIds)
    days.set(departmentId, {
      runs: serviceRuns(resolved.get(departmentId)!.get(businessDay)!.ranges),
    });
  return { moment, context, days };
}

/** A booking uses the timetable at its wall time, before staff apply it to the live floor. */
export const scheduledFloorLayouts: VenueServiceContribution["scheduledFloorLayouts"] = async (
  tx,
  slots,
) => {
  if (slots.length === 0) return [];
  const clock = await readVenueClock(tx);
  if (classifySavedTimeZone(clock.timeZone).kind !== "valid") return slots.map(() => undefined);
  const departmentOf = await tableDepartments(
    tx,
    slots.map(({ zoneId }) => zoneId),
  );
  const departmentIds = [...new Set(departmentOf.values())];
  if (departmentIds.length === 0) return slots.map(() => undefined);
  const times = slots.map(({ date, time }) => {
    const [at] = localTimeOccurrences(date, time, clock.timeZone);
    if (at === undefined) return undefined;
    at.setUTCSeconds(Number(time.slice(6)));
    const moment = momentAt(at, clock, undefined);
    return moment === null ? undefined : { at, moment };
  });
  const days = [...new Set(times.flatMap((slot) => slot?.moment.businessDay ?? []))];
  const resolved = await resolveDepartmentsDays(tx, departmentIds, days, clock);
  const sets = await tx
    .select()
    .from(floorPlanSets)
    .where(inArray(floorPlanSets.departmentId, departmentIds));
  const defaultOf = new Map(
    sets.filter(({ isDefault }) => isDefault).map((set) => [set.departmentId, set]),
  );
  const setOf = new Map(sets.map((set) => [set.id, set]));
  const periods = await tx
    .select({ id: menuPeriods.id, setId: menuPeriods.floorPlanSetId })
    .from(menuPeriods)
    .where(inArray(menuPeriods.departmentId, departmentIds));
  const periodSet = new Map(periods.map(({ id, setId }) => [id, setId]));
  const contexts = new Map(days.map((day) => [day, serviceDayContext(clock, day)]));
  return slots.map(({ zoneId }, index): ScheduledFloorLayout | undefined => {
    const departmentId = departmentOf.get(zoneId);
    const slot = times[index];
    if (departmentId === undefined || slot === undefined) return undefined;
    const { businessDay, minute } = slot.moment;
    const context = contexts.get(businessDay)!;
    const run = dueRun({
      day: { runs: serviceRuns(resolved.get(departmentId)!.get(businessDay)!.ranges) },
      minute,
      context,
      recorded: null,
    });
    const setId = run === null ? null : periodSet.get(run.periodId);
    const set = (setId == null ? undefined : setOf.get(setId)) ?? defaultOf.get(departmentId);
    if (set === undefined) return undefined;
    const startsAt =
      run === null
        ? null
        : (localTimeOccurrences(
            calendarDateOfTime(businessDay, run.startsAt, context.dayCutover),
            run.startsAt,
            clock.timeZone,
          )[0] ?? null);
    return {
      setId: set.id,
      setName: set.name,
      at: slot.at,
      inEffect: startsAt === null || slot.at >= startsAt,
    };
  });
};
