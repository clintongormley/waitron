import { and, eq, inArray, or } from "drizzle-orm";
import {
  floorPlanSets,
  departments,
  menuPeriods,
  readVenueClock,
  floorZones,
  type Transaction,
} from "@waitron/db";
import type { DueFloorLayout, PreparedServiceDay, ZoneFloorLayout } from "@waitron/module";
import type { BusinessDayClock } from "@waitron/shared";
import {
  momentAt,
  resolveDepartmentsDays,
  serviceDayOf,
  type DayPlan,
  type ServiceDay,
} from "./day-resolver.js";
import { localTimeOccurrences } from "./hours-occurrences.js";
import { addDays } from "./hours-rules.js";
import { serviceRuns } from "./menu-timetable.js";
import {
  minuteOfServiceDay,
  rangeInForce,
  rangeSpanInDay,
  serviceMomentAt,
  type ServiceMoment,
  type ServiceRange,
} from "./service-day.js";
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

function laterRunningPeriod(
  day: DueDay,
  minute: number,
  context: ServiceDayContext,
  recorded: RecordedRun | null,
): ServiceRange | null {
  if (recorded === null) return null;
  const running = rangeInForce(day.runs, minute, context.dayCutover, context);
  if (running === null) return null;
  const lastStart = minuteOfServiceDay(recorded.startsAt, context.dayCutover);
  const { start } = rangeSpanInDay(running, context);
  if (!(start > lastStart)) return null;
  if (running.periodId === recorded.periodId && matchRecorded(day, recorded) === null) {
    // A timetable edit can change the recorded service's start while it is in use.
    const alreadyRan = day.runs.some((run) => {
      const { end } = rangeSpanInDay(run, context);
      return run.periodId === recorded.periodId && lastStart < end && end <= start;
    });
    if (!alreadyRan) return null;
  }
  return running;
}

export interface FloorBookingWindow {
  fromDate: string;
  throughDate: string;
  /** The instant the window was read at; a party whose stay is over by then is no longer expected. */
  now: Date;
  /**
   * Whether a booking then belongs to the window's service. For the live floor and Seat, also any
   * booking already due that business day; the reader drops those whose stay is over.
   */
  includes(date: string, time: string): boolean;
}

export async function floorBookingWindows(
  tx: Transaction,
  departmentId: string,
  now: Date,
  forLayout?: { setId: string; occurrence: string | null },
): Promise<ReadonlyMap<string, FloorBookingWindow>> {
  const clock = await readVenueClock(tx);
  const moment = momentAt(now, clock, undefined);
  if (moment === null) return new Map();
  const { businessDay } = moment;
  const { days, context } = await dueDays(tx, [departmentId], moment, clock, undefined);
  const { runs } = days.get(departmentId)!;
  const sets = await tx
    .select({ id: floorPlanSets.id, isDefault: floorPlanSets.isDefault })
    .from(floorPlanSets)
    .where(eq(floorPlanSets.departmentId, departmentId));
  const defaultSet = sets.find(({ isDefault }) => isDefault)?.id;
  const periods = await tx
    .select({ id: menuPeriods.id, setId: menuPeriods.floorPlanSetId })
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId));
  const setOf = new Map(periods.map(({ id, setId }) => [id, setId]));
  const spans = new Map<string, { start: number; end: number }[]>();
  // A late guest's table is still taken on the live floor after their own service ends.
  if (forLayout !== undefined)
    spans.set(forLayout.setId, [{ start: -Infinity, end: moment.minute + 1 }]);
  // Take-offs follow the applied service, even if its period now points to a different layout.
  for (const run of runs) {
    if (
      forLayout !== undefined &&
      forLayout.occurrence !== occurrenceKey(departmentId, businessDay, run)
    )
      continue;
    const setId = forLayout?.setId ?? setOf.get(run.periodId) ?? defaultSet;
    if (setId === undefined) continue;
    const span = rangeSpanInDay(run, context);
    const held = spans.get(setId);
    if (held === undefined) spans.set(setId, [span]);
    else held.push(span);
  }
  const untimedSet = forLayout?.setId ?? defaultSet;
  if (runs.length === 0 && untimedSet !== undefined && forLayout?.occurrence == null) {
    spans.set(untimedSet, [{ start: -Infinity, end: Infinity }]);
  }

  return new Map(
    [...spans].map(([setId, periods]) => [
      setId,
      bookingWindow(clock, moment, now, (minute) =>
        periods.some(({ start, end }) => start <= minute && minute < end),
      ),
    ]),
  );
}

export async function seatBookingWindow(tx: Transaction, departmentId: string, now: Date) {
  const clock = await readVenueClock(tx);
  const moment = momentAt(now, clock, undefined);
  if (moment === null) return undefined;
  const { days, context } = await dueDays(tx, [departmentId], moment, clock, undefined);
  const spans = days.get(departmentId)!.runs.map((run) => rangeSpanInDay(run, context));
  return bookingWindow(
    clock,
    moment,
    now,
    (minute) =>
      minute <= moment.minute ||
      spans.length === 0 ||
      spans.some(
        ({ start, end }) =>
          start <= moment.minute && moment.minute < end && start <= minute && minute < end,
      ),
    now.getTime() + 120 * 60_000,
  );
}

function bookingWindow(
  clock: BusinessDayClock,
  { businessDay }: ServiceMoment,
  now: Date,
  matches: (minute: number) => boolean,
  walkInEndsAt?: number,
): FloorBookingWindow {
  return {
    fromDate: businessDay,
    throughDate: addDays(businessDay, 1),
    now,
    includes(date, time) {
      return localTimeOccurrences(date, time, clock.timeZone).some((instant) => {
        if (
          walkInEndsAt !== undefined &&
          instant.getTime() >= now.getTime() &&
          instant.getTime() < walkInEndsAt
        )
          return true;
        const booking = serviceMomentAt(instant, clock);
        return booking?.businessDay === businessDay && matches(booking.minute);
      });
    },
  };
}

const NO_LAYOUT: DueFloorLayout = {
  setId: null,
  setName: null,
  occurrence: null,
  periodName: null,
};

/** The due run's period's set, else the department's default; zone closed times do not affect the due layout. */
export async function dueFloorLayouts(
  tx: Transaction,
  zones: readonly {
    zoneId: string;
    recordedOccurrence: string | null;
    recordedSetId?: string | null;
    resetForStartedPeriod?: boolean;
  }[],
  at: Date,
  prepared?: PreparedServiceDay,
): Promise<ReadonlyMap<string, ZoneFloorLayout>> {
  const layouts = await readFloorLayouts(tx, zones, at, serviceDayOf(prepared));
  return layouts();
}

export async function readFloorLayouts(
  tx: Transaction,
  zones: Parameters<typeof dueFloorLayouts>[1],
  at: Date,
  day?: ServiceDay,
): Promise<(moment?: ServiceMoment | null) => ReadonlyMap<string, ZoneFloorLayout>> {
  const zoneRows =
    zones.length === 0
      ? []
      : await tx
          .select({
            zoneId: floorZones.id,
            departmentId: floorZones.departmentId,
            zoneOrderStart: floorZones.orderStart,
          })
          .from(floorZones)
          .innerJoin(departments, eq(departments.id, floorZones.departmentId))
          .where(
            and(
              eq(departments.active, true),
              eq(floorZones.active, true),
              inArray(
                floorZones.id,
                zones.map(({ zoneId }) => zoneId),
              ),
            ),
          );
  const placed = zoneRows.filter((row) => row.zoneOrderStart !== "counter");
  const departmentOf = new Map(placed.map((row) => [row.zoneId, row.departmentId]));
  const departmentIds = [...new Set(placed.map((row) => row.departmentId))];
  const onlyStartedPeriods = zones.every(({ resetForStartedPeriod }) => resetForStartedPeriod);
  const startedDay =
    onlyStartedPeriods && departmentIds.length > 0
      ? await readLayoutDay(tx, departmentIds, at, day)
      : null;
  if (onlyStartedPeriods) {
    const needsLayout =
      startedDay !== null &&
      zones.some(({ zoneId, recordedOccurrence }) => {
        const departmentId = departmentOf.get(zoneId);
        return (
          departmentId !== undefined &&
          layoutRun(startedDay, departmentId, recordedOccurrence, true) !== null
        );
      });
    if (!needsLayout) return () => new Map();
  }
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
  const base = new Map<string, ZoneFloorLayout>(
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
  if (withSets.length === 0) return () => base;
  const periods = await tx
    .select({ id: menuPeriods.id, name: menuPeriods.name, setId: menuPeriods.floorPlanSetId })
    .from(menuPeriods)
    .where(inArray(menuPeriods.departmentId, withSets));
  const periodOf = new Map(periods.map((row) => [row.id, row]));
  const initial = startedDay ?? (await readLayoutDay(tx, withSets, at, day));
  return (moment = initial?.moment) => {
    const today = initial && moment ? { ...initial, moment } : null;
    const result = new Map(base);
    for (const departmentId of withSets) {
      const own = sets.filter((set) => set.departmentId === departmentId);
      const fallback = own.find((set) => set.isDefault);
      for (const { zoneId, recordedOccurrence, resetForStartedPeriod } of zones) {
        if (departmentOf.get(zoneId) !== departmentId) continue;
        const run =
          today === null
            ? null
            : layoutRun(today, departmentId, recordedOccurrence, resetForStartedPeriod ?? false);
        if (resetForStartedPeriod && run === null) continue;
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
  };
}

async function readLayoutDay(
  tx: Transaction,
  departmentIds: string[],
  at: Date,
  day: ServiceDay | undefined,
) {
  const clock = day?.clock ?? (await readVenueClock(tx));
  const moment = momentAt(at, clock, day);
  return moment === null
    ? null
    : dueDays(
        tx,
        departmentIds,
        moment,
        clock,
        day?.plan?.special.has(moment.businessDay) ? day.plan : undefined,
      );
}

function layoutRun(
  today: { days: Map<string, DueDay>; moment: ServiceMoment; context: ServiceDayContext },
  departmentId: string,
  recordedOccurrence: string | null,
  resetForStartedPeriod: boolean,
): ServiceRange | null {
  const day = today.days.get(departmentId)!;
  const { minute, businessDay } = today.moment;
  const recorded = recordedRun(recordedOccurrence, departmentId, businessDay);
  return resetForStartedPeriod
    ? laterRunningPeriod(day, minute, today.context, recorded)
    : dueRun({ day, minute, recorded, context: today.context });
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
