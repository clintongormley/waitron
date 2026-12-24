import { readCollectionSettings } from "./collection-settings.js";
import { firstUnusedCalendarColour } from "@waitron/shared";
import {
  writeHours,
  sameScheduleRanges,
  readBusinessDayScheduleRevision,
  readBusinessDayScheduleStatus,
} from "./business-day-schedule.js";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import {
  menus,
  floorPlanSets,
  floorZones,
  departments,
  kitchenStations,
  menuPeriods,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import {
  directIncludedMenus,
  documentSetMenuOffers,
  loadSectionGraph,
  readLiveDocuments,
  refuseSetMenu,
} from "@waitron/menu";
import { AppError, type BusinessDayClock, type MenuDeletePeriod } from "@waitron/shared";
import { starterName, type StarterStaffLanguage } from "@waitron/country-packs";

import { occurrenceKey } from "./floor-layout-due.js";
import {
  parseServiceDayWithPositions,
  rangeInForce,
  rangeSpan,
  rangeSpanInDay,
  serviceMinuteInstant,
  serviceMomentAt,
  type AtPosition,
  type ServiceMoment,
  type ServiceRange,
} from "./service-day.js";
import { addDays } from "./hours-rules.js";
import { CALENDAR_COLOURS, HOURS_RANGE_MAX_DAYS } from "./hours-types.js";
import {
  invalidLastOrders,
  invalidTimetable,
  menuPeriodName,
  parseMenuWeek,
} from "./menu-timetable-rules.js";
import type {
  DepartmentService,
  LastOrderAdjustment,
  OpeningHoursModel,
  MenuPeriodInput,
} from "./menu-timetable-types.js";
import { assertDepartment, resolveZoneContext } from "./operations.js";
import { readZoneClosedTimes } from "./zone-closed-times.js";
import { zoneOwnHours } from "./zone-own-hours.js";
import {
  readDayPlan,
  resolveZoneClosedDays,
  resolveDepartmentDays,
  type DayPlan,
} from "./day-resolver.js";
import {
  joinTouching,
  readDepartmentSeasonWeeks,
  seasonWeekList,
  seasonsHolding,
  targetSeasons,
  writeDepartmentSeasonWeeks,
} from "./season-weeks.js";
import { seasonOn, type Season } from "./season-rules.js";
import { readSeasons } from "./seasons.js";
import {
  scheduleCutovers,
  serviceDayContext,
  inForceClock,
  type ServiceDayContext,
} from "./service-day-context.js";
import { STARTER_PERIOD_NAMES } from "./starter-content.js";
import { readStarterStaffLanguage } from "./starter-language.js";
import "./errors.js";

export const OPEN_PERIOD_NAME = "Open";

/** Demo's starter period has no identifying column. Match only names Demo can seed. */
export const STARTER_OPEN_PERIOD_NAMES: readonly string[] = [
  OPEN_PERIOD_NAME,
  STARTER_PERIOD_NAMES[OPEN_PERIOD_NAME].es,
];

export async function placeOpenPeriod(
  tx: Transaction,
  departmentId: string,
  menuId: string,
  staffLanguage?: StarterStaffLanguage,
): Promise<void> {
  await assertDepartment(tx, departmentId);
  const [existing] = await tx
    .select({ id: menuPeriods.id })
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId))
    .limit(1);
  if (existing !== undefined) return;
  const language = staffLanguage ?? (await readStarterStaffLanguage(tx));
  const clockRevision = await readBusinessDayScheduleRevision(tx);
  const at = new Date();
  const dayStart = inForceClock(await readVenueClock(tx), at).dayCutover.slice(0, 5);
  const { id } = await saveMenuPeriod(tx, departmentId, {
    name: starterName(STARTER_PERIOD_NAMES, OPEN_PERIOD_NAME, language),
    menuId,
    staffMenuIds: [],
  });
  // A range cannot cross the business-day start.
  const cuts = dayStart > "10:00" ? ["10:00", dayStart, "00:00"] : ["10:00", "00:00"];
  const slots = cuts
    .slice(1)
    .map((endsAt, index) => ({ periodId: id, startsAt: cuts[index]!, endsAt }));
  await replaceMenuWeek(
    tx,
    departmentId,
    [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots })),
    at,
    clockRevision,
  );
}

export async function requirePeriod(tx: Transaction, periodId: string) {
  const [row] = await tx
    .select({
      id: menuPeriods.id,
      departmentId: menuPeriods.departmentId,
      name: menuPeriods.name,
      menuId: menuPeriods.menuId,
      floorPlanSetId: menuPeriods.floorPlanSetId,
    })
    .from(menuPeriods)
    .innerJoin(departments, eq(departments.id, menuPeriods.departmentId))
    .where(eq(menuPeriods.id, periodId));
  if (row === undefined) throw new AppError("menu_period.not_found", { periodId });
  await assertDepartment(tx, row.departmentId);
  return row;
}

/** Refuses a slot naming a period that is not the department's own. */
function assertOwnPeriods(
  own: ReadonlySet<string>,
  days: readonly { field: string; slots: readonly AtPosition<ServiceRange>[] }[],
): void {
  for (const { field, slots } of days)
    for (const slot of slots)
      if (!own.has(slot.periodId)) invalidTimetable(`${field}.${slot.position}.periodId`);
}

/** What staging a department week reads, for every listed department at once. */
export type DepartmentWeekReads = {
  active: ReadonlySet<string>;
  periods: ReadonlyMap<string, ReadonlySet<string>>;
  seasonWeeks: Awaited<ReturnType<typeof readDepartmentSeasonWeeks>>;
};

export async function readDepartmentWeekReads(
  tx: Transaction,
  departmentIds: readonly string[],
  clock: BusinessDayClock,
): Promise<DepartmentWeekReads> {
  const ids = [...new Set(departmentIds)];
  if (ids.length === 0) return { active: new Set(), periods: new Map(), seasonWeeks: new Map() };
  const activeRows = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(and(inArray(departments.id, ids), eq(departments.active, true)));
  const periodRows = await tx
    .select({ id: menuPeriods.id, departmentId: menuPeriods.departmentId })
    .from(menuPeriods)
    .where(inArray(menuPeriods.departmentId, ids));
  const periods = new Map(ids.map((id) => [id, new Set<string>()]));
  for (const row of periodRows) periods.get(row.departmentId)!.add(row.id);
  return {
    active: new Set(activeRows.map((row) => row.id)),
    periods,
    seasonWeeks: await readDepartmentSeasonWeeks(tx, ids, clock.dayCutover),
  };
}

export async function departmentDay(
  tx: Transaction,
  departmentId: string,
  moment: ServiceMoment | null,
  clock: BusinessDayClock,
  plan?: DayPlan,
) {
  const rows = await tx
    .select({
      id: menuPeriods.id,
      name: menuPeriods.name,
      menuId: menuPeriods.menuId,
      onlineMenu: menuPeriods.onlineMenu,
      zoneMenus: menuPeriods.zoneMenus,
      staffMenuIds: menuPeriods.staffMenuIds,
      lastOrders: menuPeriods.lastOrders,
    })
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId))
    .orderBy(asc(menuPeriods.name), asc(menuPeriods.id));
  const periods = rows.map(({ id, name, menuId, onlineMenu, zoneMenus, lastOrders }) => ({
    zoneMenus,
    onlineMenu,
    id,
    name,
    menuId,
    lastOrders,
  }));
  const staff = rows
    .flatMap((row) =>
      row.staffMenuIds.map((menuId, position) => ({
        periodId: row.id,
        menuId,
        position,
      })),
    )
    .sort((a, b) => a.position - b.position || a.menuId.localeCompare(b.menuId))
    .map(({ periodId, menuId }) => ({ periodId, menuId }));
  if (moment === null) return { periods, staff, ranges: [] };
  const days = await resolveDepartmentDays(tx, departmentId, [moment.businessDay], clock, plan);
  return { periods, staff, ranges: days.get(moment.businessDay)!.ranges };
}

export function serviceRuns(ranges: readonly ServiceRange[]): ServiceRange[] {
  const runs: ServiceRange[] = [];
  for (const range of ranges) {
    const last = runs.at(-1);
    if (last?.periodId === range.periodId && last.endsAt === range.startsAt)
      last.endsAt = range.endsAt;
    else runs.push({ ...range });
  }
  return runs;
}

function keepOpenSubject(
  ranges: readonly ServiceRange[],
  day: Awaited<ReturnType<typeof departmentDay>>,
  moment: ServiceMoment,
  cutover: string,
  context: ServiceDayContext,
): DepartmentService["keepOpen"] {
  const runs = serviceRuns(ranges);
  const running = rangeInForce(runs, moment.minute, cutover, context);
  const run =
    running ??
    runs
      .slice()
      .reverse()
      .find((range) => rangeSpanInDay(range, context).end <= moment.minute);
  if (run === undefined) return null;
  const period = day.periods.find((entry) => entry.id === run.periodId)!;
  return {
    periodId: period.id,
    periodName: period.name,
    endsAt: run.endsAt,
    running: running !== null,
  };
}

export function collectionPeriods(day: Awaited<ReturnType<typeof departmentDay>>) {
  return day.periods.flatMap((period) => {
    const menuId = period.onlineMenu === null ? period.menuId : period.onlineMenu.menuId;
    return menuId === null ? [] : [{ ...period, menuId }];
  });
}

export async function resolveDepartmentService(
  tx: Transaction,
  departmentId: string,
  at: Date,
  prepared?: { clock?: BusinessDayClock; plan?: DayPlan; collection?: boolean; zone?: ServiceZone },
): Promise<DepartmentService> {
  await assertDepartment(tx, departmentId);
  const clock = prepared?.clock ?? (await readVenueClock(tx));
  const moment = serviceMomentAt(at, clock);
  const day = await departmentDay(tx, departmentId, moment, clock, prepared?.plan);
  return serviceForDay(departmentId, at, clock, moment, day, prepared?.collection, prepared?.zone);
}

type ServiceZone = { zoneId: string; counter: boolean } | "all";
type DepartmentDay = Awaited<ReturnType<typeof departmentDay>>;
type ServicePeriod = DepartmentDay["periods"][number];

type MenuChoice = Pick<ServicePeriod, "menuId" | "zoneMenus">;

function mainMenuForPeriod(period: MenuChoice, zoneId?: string): string {
  return period.zoneMenus.find((choice) => choice.zoneId === zoneId)?.menuId ?? period.menuId;
}

export function periodMainMenus(period: MenuChoice, zone?: ServiceZone) {
  const main = mainMenuForPeriod(period, zone === "all" ? undefined : zone?.zoneId);
  return zone === "all" || zone?.counter
    ? [...new Set([main, period.menuId, ...period.zoneMenus.map((choice) => choice.menuId)])]
    : [main];
}

export function serviceForDay(
  departmentId: string,
  at: Date,
  clock: BusinessDayClock,
  moment: ServiceMoment | null,
  day: DepartmentDay,
  collection = false,
  zone?: ServiceZone,
): DepartmentService {
  const periods: ServicePeriod[] = collection ? collectionPeriods(day) : day.periods;
  const staff = collection ? [] : day.staff;
  const menusOf = (periodId: string): string[] => {
    const period = periods.find((entry) => entry.id === periodId)!;
    return [
      ...periodMainMenus(period, zone),
      ...staff.filter((entry) => entry.periodId === periodId).map((entry) => entry.menuId),
    ];
  };
  const closed: DepartmentService = {
    departmentId,
    open: false,
    periodId: null,
    periodOccurrenceKey: null,
    nextPeriod: null,
    periodName: null,
    customerMenuId: null,
    orderableMenuIds: [],
    endedMenus: [],
    keepOpen: null,
  };
  if (moment === null && collection) return closed;
  if (moment === null)
    return {
      ...closed,
      open: true,
      orderableMenuIds: [...new Set(periods.flatMap((period) => menusOf(period.id)))],
    };

  const context = serviceDayContext(clock, moment.businessDay);
  const ranges = collection
    ? day.ranges.filter((range) => periods.some((period) => period.id === range.periodId))
    : day.ranges;
  const runs = serviceRuns(ranges);
  const running = rangeInForce(runs, moment.minute, context.dayCutover, context);
  const next = runs.find((run) => {
    const { start, end } = rangeSpanInDay(run, context);
    return start > moment.minute && start < end;
  });
  const period =
    running === null ? undefined : periods.find((entry) => entry.id === running.periodId);
  const orderableMenuIds = [
    ...new Set(
      runs.flatMap((range) => {
        const span = rangeSpan(range, context.dayCutover);
        const boundaryEnd = range.endsAt === context.dayCutover && context.endMinute === 1440;
        return moment.minute >= span.start &&
          (boundaryEnd || moment.minute < Math.min(span.end, context.endMinute))
          ? menusOf(range.periodId)
          : [];
      }),
    ),
  ];
  const endedPeriod = new Map<string, Omit<DepartmentService["endedMenus"][number], "menuId">>();
  for (const range of runs.filter((run) => rangeSpanInDay(run, context).end <= moment.minute)) {
    const periodName = periods.find((entry) => entry.id === range.periodId)!.name;
    const sourceMenuIds = menusOf(range.periodId);
    for (const menuId of sourceMenuIds)
      endedPeriod.set(menuId, { periodId: range.periodId, periodName, sourceMenuIds });
  }
  const lastOrders = {
    departmentId,
    minute: moment.minute,
    dayEnd: context.endMinute,
    runs: runs.map((run) => {
      const period = periods.find(({ id }) => id === run.periodId)!;
      const span = rangeSpanInDay(run, context);
      return {
        periodId: period.id,
        periodName: period.name,
        occurrenceKey: occurrenceKey(departmentId, moment.businessDay, run),
        menuIds: menusOf(period.id),
        start: span.start,
        end: Math.min(span.end, context.endMinute),
        offsets: period.lastOrders,
      };
    }),
    clock: {
      timeZone: clock.timeZone,
      businessDay: moment.businessDay,
      dayCutover: context.dayCutover,
      at: at.toISOString(),
    },
  };
  return {
    departmentId,
    lastOrders,
    open: period !== undefined,
    periodId: period?.id ?? null,
    periodOccurrenceKey:
      period === undefined || running === null
        ? null
        : occurrenceKey(departmentId, moment.businessDay, running),
    periodName: period?.name ?? null,
    nextPeriod:
      next === undefined
        ? null
        : {
            name: periods.find((entry) => entry.id === next.periodId)!.name,
            startsAt: next.startsAt,
            endsAt: next.endsAt,
          },
    customerMenuId: period
      ? mainMenuForPeriod(period, zone === "all" ? undefined : zone?.zoneId)
      : null,
    orderableMenuIds,
    keepOpen: keepOpenSubject(ranges, day, moment, context.dayCutover, context),
    endedMenus: collection
      ? []
      : [...endedPeriod]
          .filter(([menuId]) => !orderableMenuIds.includes(menuId))
          .map(([menuId, ended]) => ({ menuId, ...ended })),
  };
}

/** `defaultMenuId` when it is served or null, else the first served menu. */
export function servedDefault(
  defaultMenuId: string | null,
  servedMenuIds: readonly string[],
): string | null {
  return defaultMenuId === null || servedMenuIds.includes(defaultMenuId)
    ? defaultMenuId
    : (servedMenuIds[0] ?? null);
}

async function zoneService(tx: Transaction, zoneId: string, at: Date): Promise<DepartmentService> {
  const zone = await resolveZoneContext(tx, zoneId);
  return resolveDepartmentService(tx, zone.departmentId, at, {
    zone: { zoneId, counter: zone.serviceMode !== "table_tab" },
  });
}

export async function closedOrderMenus(
  tx: Transaction,
  zoneId: string,
  at: Date,
  previous?: Map<
    string,
    { day: string; checkedAt: number; run: { periodId: string; occurrenceKey: string } | null }
  >,
) {
  const { departmentId, serviceMode } = await resolveZoneContext(tx, zoneId);
  const zone = { zoneId, counter: serviceMode !== "table_tab" };
  const clock = await readVenueClock(tx);
  const moment = serviceMomentAt(at, clock);
  if (!moment) return;
  const day = await departmentDay(tx, departmentId, moment, clock);
  const service = serviceForDay(departmentId, at, clock, moment, day, false, zone);
  if (service.open || !day.periods.length) return;
  const runs = service.lastOrders!.runs.filter((run) => run.start < run.end);
  const today = runs.find((run) => run.start > moment.minute) ?? runs.at(-1);
  if (today) return { occurrenceKey: today.occurrenceKey, menuIds: today.menuIds };

  // Keep only the previous service identity so menu edits remain visible on each poll.
  const cached = previous?.get(departmentId);
  const elapsed = at.getTime() - (cached?.checkedAt ?? 0);
  let run =
    cached?.day === moment.businessDay && elapsed >= 0 && elapsed < 60_000 ? cached.run : undefined;
  if (run === undefined) {
    run = null;
    for (const [offset, count] of [
      [1, 7],
      [8, HOURS_RANGE_MAX_DAYS - 7],
    ] as const) {
      const dates = Array.from({ length: count }, (_, i) =>
        addDays(moment.businessDay, -offset - i),
      );
      const days = await resolveDepartmentDays(tx, departmentId, dates, clock);
      for (const date of dates) {
        const context = serviceDayContext(clock, date);
        const last = serviceRuns(days.get(date)!.ranges)
          .reverse()
          .find((range) => {
            const { start, end } = rangeSpanInDay(range, context);
            return start < end;
          });
        if (last) {
          run = { periodId: last.periodId, occurrenceKey: occurrenceKey(departmentId, date, last) };
          break;
        }
      }
      if (run) break;
    }
    previous?.set(departmentId, { day: moment.businessDay, checkedAt: at.getTime(), run });
  }
  const period = day.periods.find((p) => p.id === run?.periodId);
  if (period && run)
    return {
      occurrenceKey: run.occurrenceKey,
      menuIds: [
        ...periodMainMenus(period, zone),
        ...day.staff.filter((s) => s.periodId === period.id).map((s) => s.menuId),
      ],
    };
}

export async function resolveZoneMainMenu(
  tx: Transaction,
  zoneId: string,
  at: Date,
): Promise<string | null> {
  return (await zoneService(tx, zoneId, at)).customerMenuId;
}

export async function resolveNextDepartmentMenu(
  tx: Transaction,
  departmentId: string,
  at: Date,
  zoneId?: string,
  published?: ReadonlySet<string>,
) {
  const clock = await readVenueClock(tx);
  const moment = serviceMomentAt(at, clock);
  if (!moment) return null;
  const { periods } = await departmentDay(tx, departmentId, null, clock);
  if (!periods.length) return null;

  // Avoid resolving a year of dates when the weekly timetable has an opening.
  for (const [offset, count] of [
    [0, 8],
    [8, HOURS_RANGE_MAX_DAYS - 8],
  ] as const) {
    const dates = Array.from({ length: count }, (_, i) => addDays(moment.businessDay, offset + i));
    const plan = await readDayPlan(tx, dates);
    const days = await resolveDepartmentDays(tx, departmentId, dates, clock, plan);
    const closures = zoneId
      ? (await resolveZoneClosedDays(tx, [zoneId], dates, clock, plan)).get(zoneId)
      : undefined;
    for (const { businessDay, ranges } of days.values()) {
      if (!ranges.length) continue;
      const context = serviceDayContext(clock, businessDay);
      for (const { start, end, periodId } of zoneOwnHours(
        ranges,
        closures?.get(businessDay) ?? [],
        context,
      ).ranges) {
        if (start >= end || (businessDay === moment.businessDay && start <= moment.minute))
          continue;
        const menuId = mainMenuForPeriod(
          periods.find((period) => period.id === periodId)!,
          zoneId,
        );
        if (published && !published.has(menuId)) continue;
        const opens = serviceMinuteInstant(
          clock.timeZone,
          businessDay,
          context.dayCutover,
          start,
          at,
        );
        return { menuId, opensAt: opens.toISOString() };
      }
    }
  }
  return null;
}

export async function resolveDefaultMenu(
  tx: Transaction,
  zoneId: string,
  at: Date,
  servedMenuIds: readonly string[],
): Promise<string | null> {
  const service = await zoneService(tx, zoneId, at);
  return servedDefault(
    service.customerMenuId,
    servedMenuIds.filter((id) => service.orderableMenuIds.includes(id)),
  );
}

export async function saveMenuPeriod(
  tx: Transaction,
  departmentId: string,
  period: MenuPeriodInput,
): Promise<{ id: string }> {
  return writeMenuPeriod(tx, departmentId, null, period);
}

async function writeMenuPeriod(
  tx: Transaction,
  departmentId: string,
  periodId: string | null,
  period: MenuPeriodInput,
): Promise<{ id: string }> {
  const name = menuPeriodName(period.name);
  await assertDepartment(tx, departmentId);
  if (
    period.colour !== undefined &&
    (typeof period.colour !== "string" || !CALENDAR_COLOURS.includes(period.colour))
  )
    throw new AppError("menu_period.invalid", { field: "colour" });
  const staffMenuIds = period.staffMenuIds;
  if (!Array.isArray(staffMenuIds))
    throw new AppError("menu_period.invalid", { field: "staffMenuIds" });
  if (staffMenuIds.includes(period.menuId) || new Set(staffMenuIds).size !== staffMenuIds.length)
    throw new AppError("menu_period.invalid", { field: "staffMenuIds" });
  const zoneMenus = period.zoneMenus ?? [];
  const seen = new Set<string>();
  for (const { zoneId, menuId } of zoneMenus) {
    if (
      seen.has(zoneId) ||
      menuId === period.menuId ||
      staffMenuIds.includes(menuId) ||
      (await resolveZoneContext(tx, zoneId)).departmentId !== departmentId
    )
      throw new AppError("menu_period.invalid", { field: "zoneMenus" });
    seen.add(zoneId);
  }
  const onlineId = period.onlineMenu?.menuId;
  for (const menuId of new Set([
    period.menuId,
    ...staffMenuIds,
    ...zoneMenus.map((choice) => choice.menuId),
    ...(onlineId == null ? [] : [onlineId]),
  ])) {
    const [menu] = await tx
      .select({ id: menus.id })
      .from(menus)
      .where(and(eq(menus.id, menuId), eq(menus.active, true)));
    if (menu === undefined) throw new AppError("menu.not_found", { menuId });
    await refuseSetMenu(tx, menuId);
  }
  if (periodId !== null) {
    const [own] = await tx
      .select({ id: menuPeriods.id })
      .from(menuPeriods)
      .where(and(eq(menuPeriods.id, periodId), eq(menuPeriods.departmentId, departmentId)));
    if (own === undefined) throw new AppError("menu_period.not_found", { periodId });
  }
  const [taken] = await tx
    .select({ id: menuPeriods.id })
    .from(menuPeriods)
    .where(
      and(
        eq(menuPeriods.departmentId, departmentId),
        eq(menuPeriods.name, name),
        periodId === null ? undefined : ne(menuPeriods.id, periodId),
      ),
    );
  if (taken !== undefined) throw new AppError("menu_period.name_taken", { departmentId, name });
  const used = await tx
    .select({ colour: menuPeriods.colour })
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId));
  const colour = period.colour ?? firstUnusedCalendarColour(used);
  const floorPlanSetId = period.floorPlanSetId ?? null;
  if (floorPlanSetId !== null) {
    const [own] = await tx
      .select({ setId: floorPlanSets.id })
      .from(floorPlanSets)
      .where(
        and(eq(floorPlanSets.id, floorPlanSetId), eq(floorPlanSets.departmentId, departmentId)),
      );
    if (own === undefined) throw new AppError("menu_period.invalid", { field: "floorPlanSetId" });
  }
  const lastOrders =
    period.lastOrders === undefined ? undefined : await currentLastOrders(tx, period.lastOrders);
  const values = {
    name,
    menuId: period.menuId,
    onlineMenu: period.onlineMenu,
    staffMenuIds,
    zoneMenus: [...zoneMenus],
    colour,
    floorPlanSetId,
    ...(lastOrders === undefined ? {} : { lastOrders }),
  };
  let id = periodId;
  if (periodId === null) {
    const [row] = await tx
      .insert(menuPeriods)
      .values({ departmentId, ...values })
      .returning({ id: menuPeriods.id });
    id = row!.id;
  } else {
    await tx.update(menuPeriods).set(values).where(eq(menuPeriods.id, periodId));
  }
  return { id: id! };
}

async function currentLastOrders(tx: Transaction, offsets: readonly LastOrderAdjustment[]) {
  const ids = offsets.flatMap((entry) => (entry.kind === "station" ? [entry.stationId] : []));
  const stations =
    ids.length === 0
      ? []
      : await tx
          .select({ id: kitchenStations.id, active: kitchenStations.active })
          .from(kitchenStations)
          .where(inArray(kitchenStations.id, ids));
  if (stations.length !== ids.length) invalidLastOrders();
  const active = new Set(stations.filter((station) => station.active).map((station) => station.id));
  return offsets.filter(
    (entry) =>
      entry.minutes !== 0 && (entry.kind === "no_preparation" || active.has(entry.stationId)),
  );
}

export async function updateMenuPeriod(
  tx: Transaction,
  periodId: string,
  period: Partial<MenuPeriodInput>,
): Promise<void> {
  const stored = await requirePeriod(tx, periodId);
  const [appearance] = await tx
    .select({
      colour: menuPeriods.colour,
      zoneMenus: menuPeriods.zoneMenus,
      staffMenuIds: menuPeriods.staffMenuIds,
    })
    .from(menuPeriods)
    .where(eq(menuPeriods.id, periodId));
  await writeMenuPeriod(tx, stored.departmentId, periodId, {
    onlineMenu: period.onlineMenu,
    zoneMenus: period.zoneMenus ?? appearance!.zoneMenus,
    name: period.name === undefined ? stored.name : period.name,
    menuId: period.menuId === undefined ? stored.menuId : period.menuId,
    colour: period.colour === undefined ? appearance!.colour : period.colour,
    staffMenuIds:
      period.staffMenuIds === undefined ? appearance!.staffMenuIds : period.staffMenuIds,
    floorPlanSetId:
      period.floorPlanSetId === undefined ? stored.floorPlanSetId : period.floorPlanSetId,
    lastOrders: period.lastOrders,
  });
}

async function menuDeleteChanges(tx: Transaction, menuId: string) {
  const periods = (await readActivePeriods(tx)).filter(
    (period) =>
      period.menuId === menuId ||
      period.staffMenuIds.includes(menuId) ||
      period.zoneMenus.some((choice) => choice.menuId === menuId) ||
      period.onlineMenu?.menuId === menuId,
  );
  if (periods.length === 0) return [];
  const affected = periods.flatMap((p) => p.zoneMenus.filter((choice) => choice.menuId === menuId));
  const zones = affected.length
    ? await tx
        .select({ id: floorZones.id, name: floorZones.name })
        .from(floorZones)
        .where(
          inArray(
            floorZones.id,
            affected.map((choice) => choice.zoneId),
          ),
        )
    : [];
  const collection = (await readCollectionSettings(tx)).doc.enabled;
  const departmentNames = new Map((await readActiveDepartments(tx)).map((d) => [d.id, d.name]));
  const fullMenus = await tx
    .select({ id: menus.id, name: menus.name })
    .from(menus)
    .where(and(eq(menus.active, true), eq(menus.kind, "menu")))
    .orderBy(asc(menus.name), asc(menus.id));
  const documents = await readLiveDocuments(
    tx,
    fullMenus.map((menu) => menu.id),
  );
  const sellable = (id: string) => {
    const document = documents.get(id)?.document;
    return (
      document !== undefined &&
      (Object.keys(document.offers).length > 0 || documentSetMenuOffers(document).length > 0)
    );
  };
  return periods.map((period) => {
    const starting = period.menuId === menuId;
    const staffMenuIds = period.staffMenuIds.filter((id) => id !== menuId);
    const online = period.onlineMenu?.menuId === menuId;
    const losesLastChoice =
      (starting || period.staffMenuIds.includes(menuId)) &&
      sellable(menuId) &&
      !(starting ? staffMenuIds : [period.menuId, ...staffMenuIds]).some(sellable);
    const sellsOnline = online || (starting && period.onlineMenu === null);
    const requiresSellable = losesLastChoice || (collection && sellsOnline && sellable(menuId));
    let replacement: MenuDeletePeriod["replacement"] = online ? "online" : null;
    if (starting) replacement = online ? "starting_online" : "starting";
    else if (losesLastChoice) replacement = online ? "staff_online" : "staff";
    const losing = zones.filter((zone) =>
      period.zoneMenus.some((choice) => choice.zoneId === zone.id && choice.menuId === menuId),
    );
    const impact: MenuDeletePeriod = {
      ...(losing.length ? { zones: losing } : {}),
      id: period.id,
      name: period.name,
      departmentName: departmentNames.get(period.departmentId)!,
      starting,
      replacement,
      removesStaffMenu: period.staffMenuIds.includes(menuId) && !losesLastChoice,
      requiresSellable,
      choices: fullMenus.filter(
        ({ id }) =>
          id !== menuId &&
          (!requiresSellable || sellable(id)) &&
          (starting ||
            !losesLastChoice ||
            !period.zoneMenus.some((choice) => choice.menuId === id)),
      ),
    };
    return { period, staffMenuIds, impact };
  });
}

export async function readMenuDeletePeriods(
  tx: Transaction,
  menuId: string,
): Promise<MenuDeletePeriod[]> {
  return (await menuDeleteChanges(tx, menuId)).map(({ impact }) => impact);
}

export async function replaceDeletedPeriodMenus(
  tx: Transaction,
  menuId: string,
  replacements: Readonly<Record<string, string>>,
): Promise<void> {
  const changes = await menuDeleteChanges(tx, menuId);
  for (const periodId of Object.keys(replacements))
    if (!changes.some(({ impact }) => impact.id === periodId && impact.replacement !== null))
      throw new AppError("menu_period.delete_replacement", { periodId });
  for (const { period, staffMenuIds, impact } of changes) {
    const selected = replacements[period.id];
    if (impact.replacement !== null && !impact.choices.some((choice) => choice.id === selected))
      throw new AppError("menu_period.delete_replacement", { periodId: period.id });
    await updateMenuPeriod(tx, period.id, {
      onlineMenu: period.onlineMenu?.menuId === menuId ? { menuId: selected! } : undefined,
      menuId: impact.starting ? selected : period.menuId,
      zoneMenus: period.zoneMenus.filter(
        (choice) => choice.menuId !== menuId && (!impact.starting || choice.menuId !== selected),
      ),
      staffMenuIds: impact.starting
        ? staffMenuIds.filter((id) => id !== selected)
        : selected === undefined || impact.replacement === "online"
          ? staffMenuIds
          : [...staffMenuIds, selected],
    });
  }
}

export async function replaceMenuWeek(
  tx: Transaction,
  departmentId: string,
  days: unknown,
  at: Date,
  expectedClockRevision: number,
  // Named-season writes let fixtures exercise live readers against different seasons.
  options: { seasonId?: string } = {},
): Promise<void> {
  const clock = await readVenueClock(tx);
  const inForce = inForceClock(clock, at);
  const staged = await stageMenuWeek(tx, departmentId, days, inForce, options.seasonId);
  await writeHours(
    tx,
    { at, clock, changeKind: staged.changed ? "time" : "metadata", expectedClockRevision },
    staged.write,
  );
}

/** A department week checked and compared with what its seasons hold, written by `write`. */
export async function stageMenuWeek(
  tx: Transaction,
  departmentId: string,
  days: unknown,
  clock: BusinessDayClock,
  season: string | Season | undefined,
  reads?: DepartmentWeekReads,
): Promise<{ changed: boolean; write: () => Promise<void> }> {
  const week = parseMenuWeek(days, (value, field) => {
    const parsed = scheduleCutovers(clock).map((cutover) =>
      parseServiceDayWithPositions(value, field, cutover),
    );
    return parsed[0]!;
  });
  const known = reads ?? (await readDepartmentWeekReads(tx, [departmentId], clock));
  if (!known.active.has(departmentId)) throw new AppError("department.not_found", { departmentId });
  assertOwnPeriods(
    known.periods.get(departmentId)!,
    week.slots.map((slots, weekday) => ({ field: `days.${week.indexOf[weekday]}.slots`, slots })),
  );
  const targets = typeof season === "object" ? [season] : await targetSeasons(tx, season);
  const samePeriod = (a: ServiceRange, b: ServiceRange) => a.periodId === b.periodId;
  const seasonWeek = week.slots.map((slots) => joinTouching(slots, samePeriod));
  const seasonsNow = known.seasonWeeks.get(departmentId);
  const changed = targets.some((season) =>
    seasonWeek.some(
      (ranges, weekday) =>
        !sameScheduleRanges(
          joinTouching(seasonsNow?.get(season.id)?.[weekday] ?? [], samePeriod),
          ranges,
        ),
    ),
  );
  const holding = seasonsHolding(
    seasonsNow,
    targets.map((season) => season.id),
    seasonWeek,
  );
  return {
    changed,
    write: () =>
      writeDepartmentSeasonWeeks(
        tx,
        departmentId,
        targets.flatMap((season) => (holding.has(season.id) ? [] : [season.id])),
        seasonWeek,
      ),
  };
}

/** The venue's active departments, the default first. */
export async function readActiveDepartments(tx: Transaction) {
  return tx
    .select({ id: departments.id, name: departments.name, active: departments.active })
    .from(departments)
    .where(eq(departments.active, true))
    .orderBy(desc(departments.isDefault), asc(departments.name), asc(departments.id));
}

/** The menu periods of the venue's active departments. */
export async function readActivePeriods(tx: Transaction) {
  return tx
    .select({
      id: menuPeriods.id,
      departmentId: menuPeriods.departmentId,
      name: menuPeriods.name,
      colour: menuPeriods.colour,
      menuId: menuPeriods.menuId,
      floorPlanSetId: menuPeriods.floorPlanSetId,
      onlineMenu: menuPeriods.onlineMenu,
      zoneMenus: menuPeriods.zoneMenus,
      staffMenuIds: menuPeriods.staffMenuIds,
      lastOrders: menuPeriods.lastOrders,
    })
    .from(menuPeriods)
    .innerJoin(departments, eq(departments.id, menuPeriods.departmentId))
    .where(eq(departments.active, true))
    .orderBy(asc(menuPeriods.name), asc(menuPeriods.id));
}

export async function readOpeningHoursModel(tx: Transaction, at: Date): Promise<OpeningHoursModel> {
  const clock = await readVenueClock(tx);
  const moment = serviceMomentAt(at, clock);
  const status = await readBusinessDayScheduleStatus(tx, clock, at);
  const cutover =
    moment === null ? clock.dayCutover : serviceDayContext(clock, moment.businessDay).dayCutover;
  const departmentRows = await readActiveDepartments(tx);
  const periods = await readActivePeriods(tx);
  const seasonList = await readSeasons(tx);
  const currentSeasonId =
    moment === null ? null : (seasonOn(seasonList, moment.businessDay)?.id ?? null);
  const seasonWeeks = await readDepartmentSeasonWeeks(
    tx,
    departmentRows.map((department) => department.id),
    cutover,
  );
  const zones = await readZoneClosedTimes(tx, cutover, seasonList);
  const menuRows = await tx
    .select({ id: menus.id, name: menus.name, active: menus.active })
    .from(menus)
    .where(eq(menus.kind, "menu"))
    .orderBy(asc(menus.name), asc(menus.id));
  const graph = await loadSectionGraph(tx);
  const menuNames = new Map(menuRows.map((menu) => [menu.id, menu.name]));
  const plan =
    moment === null ? undefined : await readDayPlan(tx, [moment.businessDay], seasonList);
  const runningPeriods = new Map<string, string | null>();
  if (plan !== undefined) {
    for (const { id } of departmentRows)
      runningPeriods.set(
        id,
        (await resolveDepartmentService(tx, id, at, { clock, plan })).periodId,
      );
  }
  return {
    ...status,
    collectionAvailable: (await readCollectionSettings(tx)).doc.enabled,
    timeZone: clock.timeZone,
    clockReadable: moment !== null,
    dayCutover: cutover,
    menus: menuRows.map((menu) => ({
      ...menu,
      includes: directIncludedMenus(graph, menu.id).map((id) => menuNames.get(id)!),
    })),
    seasons: seasonList,
    currentSeasonId,
    departments: departmentRows.map((department) => {
      const stored = seasonWeeks.get(department.id);
      const weeks = seasonWeekList(seasonList, stored);
      const shape = (week: ServiceRange[][]) => week.map((slots, weekday) => ({ weekday, slots }));
      return {
        ...department,
        runningPeriodId: runningPeriods.get(department.id) ?? null,
        zones: zones
          .filter((zone) => zone.departmentId === department.id)
          .map(({ id, name, seasonWeeks }) => ({ id, name, seasonWeeks })),
        periods: periods
          .filter((period) => period.departmentId === department.id)
          .map(
            ({
              id,
              name,
              colour,
              menuId,
              onlineMenu,
              zoneMenus,
              floorPlanSetId,
              staffMenuIds,
              lastOrders,
            }) => ({
              id,
              name,
              colour,
              menuId,
              ...(zoneMenus.length ? { zoneMenus } : {}),
              ...(onlineMenu === null ? {} : { onlineMenu }),
              floorPlanSetId,
              staffMenuIds,
              ...(lastOrders.length ? { lastOrders } : {}),
            }),
          ),
        seasonWeeks: weeks.map((entry) => ({
          seasonId: entry.seasonId,
          week: shape(entry.week),
        })),
      };
    }),
  };
}
