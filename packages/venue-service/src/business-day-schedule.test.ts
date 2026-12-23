import { seedVenueSettings, seedBusinessDay, seedZone } from "@waitron/db/testing/seed.js";
import { readZoneClosingStates } from "./operations.js";
import { replaceZoneClosedWeek } from "./zone-closed-times.js";
import { saveSeasonWeeks } from "./season-weeks.js";
import { deletePeriod } from "./period-delete.js";
import { deleteSpecialDay, saveSpecialDay } from "./special-days.js";
import { readSeasons, saveSeasons } from "./seasons.js";
import {
  replaceMenuWeek,
  saveMenuPeriod,
  updateMenuPeriod,
  readOpeningHoursModel,
  resolveDepartmentService,
} from "./menu-timetable.js";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  menus,
  departments,
  settings as businessDaySettingsTable,
  dayCutoverChanges,
  menuPeriods,
  seasons,
  specialDayDates,
  specialDays,
  withTransaction,
  openingHours,
  type Transaction,
  floorZones,
  readVenueClock,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { type BusinessDayClock } from "@waitron/shared";
import {
  businessDayClockConflicts,
  assertBusinessDayClockChange,
  assertBusinessDayScheduleWrite,
  writeHours,
} from "./business-day-schedule.js";
import { inForceClock, settledClock } from "./service-day-context.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const before: BusinessDayClock = {
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  cutoverChanges: [],
};
const E = "2026-11-04";
const candidate = (time: string): BusinessDayClock => ({
  ...before,
  cutoverChanges: [{ effectiveBusinessDay: E, dayCutover: time }],
});
const at = new Date("2026-11-02T12:00:00Z");
/** Saves a new special day on `date` painting the fixture's department (period) or zone (closed). */
const paintDate = (
  v: {
    departmentId: string;
    periodId: string;
    zoneId?: string;
  },
  target: "menu" | "zone",
  date: string,
  ranges: { startsAt: string; endsAt: string }[],
  when: Date,
  revision: number,
  repeatsYearly = false,
) =>
  withTransaction(suite.db, (tx) =>
    saveSpecialDay(
      tx,
      null,
      {
        name: "Special day",
        repeatsYearly,
        dates: [{ date, closedAllDay: false }],
        ...(target === "menu"
          ? {
              paint: [
                {
                  departmentId: v.departmentId,
                  date,
                  ranges: ranges.map((r) => ({ periodId: v.periodId, ...r })),
                },
              ],
            }
          : {
              zonePaint: [
                { zoneId: v.zoneId!, date, ranges: ranges.map((r) => ({ kind: "closed", ...r })) },
              ],
            }),
      },
      when,
      revision,
    ),
  ).then(() => undefined);
async function fixture(
  ranges: { startsAt: string; endsAt: string }[],
  options: {
    date?: string;
    annual?: boolean;
    disabled?: boolean;
    closed?: boolean;
    zone?: boolean;
  } = {},
) {
  return withTransaction(suite.db, async (tx) => {
    await seedVenueSettings(tx, {
      name: "Clock venue",
      invoiceLocales: ["en"],
    });
    await seedBusinessDay(tx, { timeZone: before.timeZone, dayCutover: "05:00:00" });
    const departmentId = randomUUID();
    const [otherDepartment] = await tx
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.name, "Service"));
    await tx.insert(departments).values({
      id: departmentId,
      name: otherDepartment === undefined ? "Service" : `Service ${departmentId}`,
      tradingName: "Service",
      active: !options.disabled,
    });
    const menuId = randomUUID();
    await tx.insert(menus).values({ id: menuId, name: "Menu" });
    const periodId = randomUUID();
    await tx.insert(menuPeriods).values({
      id: periodId,
      departmentId,
      menuId,
      name: "Service",
    });
    // One season covers the whole year, so every weekday range is in it.
    const [winter] = await tx
      .select({ id: seasons.id })
      .from(seasons)
      .where(eq(seasons.name, "Winter"));
    const seasonId = winter?.id ?? randomUUID();
    if (winter === undefined)
      await tx.insert(seasons).values({ id: seasonId, name: "Winter", startsOn: "12-01" });
    const specialDayId = options.date === undefined ? undefined : randomUUID();
    const specialDayDateId = randomUUID();
    if (specialDayId !== undefined) {
      await tx.insert(specialDays).values({
        id: specialDayId,
        name: "Named day",
        repeatsYearly: options.annual ?? false,
      });
      await tx.insert(specialDayDates).values({
        id: specialDayDateId,
        specialDayId,
        date: options.date!,
        closedAllDay: options.closed ?? false,
      });
    }
    let zoneId: string | undefined;
    if (options.zone) {
      zoneId = randomUUID();
      await seedZone(tx, { id: zoneId, name: "Zone", active: !options.disabled });
      await tx
        .update(floorZones)
        .set({ departmentId: departmentId })
        .where(eq(floorZones.id, zoneId));
      if (ranges.length && specialDayId) {
        await tx.insert(openingHours).values(
          ranges.map((r) => ({
            zoneId,
            specialDayDateId,
            kind: "closed" as const,
            startsAt: `${r.startsAt}:00`,
            endsAt: `${r.endsAt}:00`,
          })),
        );
      } else if (ranges.length) {
        await tx.insert(openingHours).values(
          ranges.map((r) => ({
            zoneId,
            seasonId,
            weekday: 3,
            kind: "closed" as const,
            startsAt: `${r.startsAt}:00`,
            endsAt: `${r.endsAt}:00`,
          })),
        );
      }
    } else if (specialDayId) {
      if (ranges.length)
        await tx.insert(openingHours).values(
          ranges.map((r) => ({
            kind: "period" as const,
            specialDayDateId,
            departmentId,
            periodId,
            startsAt: `${r.startsAt}:00`,
            endsAt: `${r.endsAt}:00`,
          })),
        );
    } else {
      await seasonDay(tx, { departmentId, seasonId, weekday: 3, periodId, ranges });
    }
    return { departmentId, periodId, seasonId, specialDayId, zoneId };
  });
}
const range = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });
/** Raw rows, bypassing the writers' checks, so a case can hold ranges no writer accepts. */
async function seasonDay(
  tx: Transaction,
  day: {
    departmentId: string;
    seasonId: string;
    weekday: number;
    periodId: string;
    ranges: { startsAt: string; endsAt: string }[];
  },
) {
  if (day.ranges.length)
    await tx.insert(openingHours).values(
      day.ranges.map((r) => ({
        kind: "period" as const,
        seasonId: day.seasonId,
        weekday: day.weekday,
        departmentId: day.departmentId,
        periodId: day.periodId,
        startsAt: `${r.startsAt}:00`,
        endsAt: `${r.endsAt}:00`,
      })),
    );
}
/** Raw special-day rows painting one department, bypassing the special-day writer's checks. */
async function paintedDay(
  tx: Transaction,
  v: { departmentId: string },
  day: {
    name: string;
    date: string;
    repeatsYearly?: boolean;
    closedAllDay?: boolean;
    ranges: { periodId: string | null; startsAt: string; endsAt: string }[];
  },
) {
  const specialDayId = randomUUID(),
    dateId = randomUUID();
  await tx.insert(specialDays).values({
    id: specialDayId,
    name: day.name,
    repeatsYearly: day.repeatsYearly ?? false,
  });
  await tx.insert(specialDayDates).values({
    id: dateId,
    specialDayId,
    date: day.date,
    closedAllDay: day.closedAllDay ?? false,
  });
  if (day.ranges.length > 0)
    await tx.insert(openingHours).values(
      day.ranges.map((r) => ({
        kind: r.periodId === null ? ("closed" as const) : ("period" as const),
        specialDayDateId: dateId,
        departmentId: v.departmentId,
        periodId: r.periodId,
        startsAt: `${r.startsAt}:00`,
        endsAt: `${r.endsAt}:00`,
      })),
    );
  return specialDayId;
}
/** The fixture's venue with its hours written through the public week writers on one weekday,
 *  for the cases that read the sale path. */
async function writtenFixture(
  ranges: { startsAt: string; endsAt: string }[],
  options: Parameters<typeof fixture>[1] & { weekday: number; dayCutover?: string },
) {
  const v = await fixture([], options);
  await withTransaction(suite.db, async (tx) => {
    if (options.dayCutover !== undefined)
      await seedBusinessDay(tx, { dayCutover: `${options.dayCutover}:00` });
    const on = <T>(entries: T[]) =>
      Array.from({ length: 7 }, (_, weekday) => (weekday === options.weekday ? entries : []));
    if (options.zone)
      await replaceZoneClosedWeek(
        tx,
        v.zoneId!,
        on(ranges).map((entries, weekday) => ({ weekday, ranges: entries })),
        1,
        at,
      );
    else
      await replaceMenuWeek(
        tx,
        v.departmentId,
        on(ranges.map((r) => ({ periodId: v.periodId, ...r }))).map((slots, weekday) => ({
          weekday,
          slots,
        })),
        at,
        1,
      );
  });
  return v;
}
const check = (time: string) =>
  withTransaction(suite.db, (tx) => assertBusinessDayClockChange(tx, before, candidate(time), E));

describe("business-day schedule compatibility", () => {
  it.each([
    ["03:00", "22:00", "04:30"],
    ["07:00", "05:00", "08:00"],
  ])("refuses under %s a range from %s to %s across it", async (time, startsAt, endsAt) => {
    const v = await fixture([range(startsAt, endsAt)]);
    await expect(check(time)).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflictCount: 1,
        conflicts: [
          {
            departmentId: v.departmentId,
            periodId: v.periodId,
            weekday: 3,
            rangeIndex: 0,
            reason: "range",
          },
        ],
      },
    });
  });
  it.each([
    ["05:45", "05:50", "06:00", "transition_strip"],
    ["05:50", "06:00", "05:40", "overlap"],
  ])(
    "reports %s–%s when the start changes to %s with reason %s",
    async (startsAt, endsAt, dayCutover, reason) => {
      await writtenFixture([range(startsAt, endsAt)], { weekday: 3, dayCutover: "05:50" });
      const oldClock = { ...before, dayCutover: "05:50" };
      await expect(
        withTransaction(suite.db, (tx) =>
          assertBusinessDayClockChange(
            tx,
            oldClock,
            { ...oldClock, cutoverChanges: [{ effectiveBusinessDay: E, dayCutover }] },
            E,
          ),
        ),
      ).rejects.toMatchObject({
        code: "venue.business_day_hours_conflict",
        params: {
          conflicts: [expect.objectContaining({ startsAt, endsAt, reason })],
        },
      });
    },
  );

  it("refuses a range whose endpoint changes calendar-day ownership", async () => {
    await fixture([range("22:00", "04:30")]);
    await expect(check("03:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: { conflictCount: 1 },
    });
    await expect(check("07:00")).resolves.toBeUndefined();
  });
  it.each(["03:00", "07:00"])("keeps an ordinary daytime range under %s", async (time) => {
    await fixture([range("09:00", "17:00")]);
    await expect(check(time)).resolves.toBeUndefined();
  });
  it.each([
    { disabled: true },
    { annual: true, date: "2025-12-25" },
    { closed: true, date: "2026-12-25" },
    { zone: true, disabled: true },
  ])("reads dormant raw ranges %j", async (options) => {
    const v = await fixture([range("05:00", "08:00")], options);
    await expect(check("07:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflicts: [
          expect.objectContaining({
            departmentId: v.departmentId,
            ...(v.zoneId === undefined ? {} : { zoneId: v.zoneId }),
          }),
        ],
      },
    });
  });
  it("ignores past one-off ranges but validates future dates", async () => {
    await fixture([range("05:00", "08:00")], { date: "2026-10-10" });
    await expect(check("07:00")).resolves.toBeUndefined();
    await fixture([range("05:00", "08:00")], { date: E });
    await expect(check("07:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
    });
  });
  it("rejects overlapping raw ranges rather than relying on prior authoring", async () => {
    await fixture([range("09:00", "17:00"), range("16:00", "18:00")]);
    await expect(check("07:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflictCount: 2,
        conflicts: [
          expect.objectContaining({ reason: "overlap" }),
          expect.objectContaining({ reason: "overlap" }),
        ],
      },
    });
  });
  it("names only the range that crosses the new start, leaving its day's other range clear", async () => {
    await fixture([range("13:00", "16:00"), range("22:00", "04:30")]);
    await expect(check("03:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflictCount: 1,
        conflicts: [
          { startsAt: "22:00", endsAt: "04:30", weekday: 3, rangeIndex: 1, reason: "range" },
        ],
      },
    });
  });
  it("marks a stored range already invalid under the old start as overlap, not as crossing the new one", async () => {
    await fixture([range("13:00", "16:00"), range("04:00", "06:00")]);
    await expect(check("03:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflictCount: 1,
        conflicts: [{ startsAt: "04:00", endsAt: "06:00", reason: "overlap" }],
      },
    });
  });
  it("checks the other ranges of a day with a crossing range for their own clashes", async () => {
    await fixture([range("13:00", "16:00"), range("20:00", "23:30")]);
    await expect(check("21:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflictCount: 2,
        conflicts: [
          { startsAt: "13:00", endsAt: "16:00", rangeIndex: 0, reason: "endpoint_day" },
          { startsAt: "20:00", endsAt: "23:30", rangeIndex: 1, reason: "range" },
        ],
      },
    });
  });
  it("marks each one-range night that crosses the new start (mockup 04)", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, async (tx) => {
      for (const [weekday, endsAt] of [
        [5, "04:00"],
        [6, "04:30"],
      ] as const)
        await seasonDay(tx, { ...v, weekday, ranges: [range("21:00", endsAt)] });
    });
    await expect(check("03:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: {
        conflictCount: 2,
        conflicts: [
          { startsAt: "21:00", endsAt: "04:00", weekday: 5, reason: "range" },
          { startsAt: "21:00", endsAt: "04:30", weekday: 6, reason: "range" },
        ],
      },
    });
  });
  it("bounds conflict references without losing the total", async () => {
    await fixture(Array.from({ length: 24 }, () => range("05:00", "05:00")));
    await expect(check("07:00")).rejects.toMatchObject({
      code: "venue.business_day_hours_conflict",
      params: { conflictCount: 24, unlistedCount: 4, conflicts: expect.any(Array) },
    });
    try {
      await check("07:00");
    } catch (error) {
      expect((error as { params: { conflicts: unknown[] } }).params.conflicts).toHaveLength(20);
    }
  });
});
describe("schedule clock guard", () => {
  it("allows time writes while a change waits, allows metadata, and retains revision after cancellation", async () => {
    await fixture([]);
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: E, dayCutover: "07:00:00" });
    });
    const guard = (kind: "time" | "metadata", revision: number) =>
      withTransaction(suite.db, (tx) => assertBusinessDayScheduleWrite(tx, kind, revision));
    await expect(guard("time", 2)).resolves.toBeUndefined();
    await expect(guard("metadata", 0)).resolves.toBeUndefined();
    await expect(guard("time", 1)).rejects.toMatchObject({
      code: "hours.clock_changed",
      params: {},
    });
    await withTransaction(suite.db, (tx) =>
      tx.delete(dayCutoverChanges).where(eq(dayCutoverChanges.effectiveBusinessDay, E)),
    );
    await expect(guard("time", 1)).rejects.toMatchObject({ code: "hours.clock_changed" });
    await expect(guard("time", 2)).resolves.toBeUndefined();
    for (const revision of [-1, NaN, 0.5, undefined])
      await expect(guard("time", revision as number)).rejects.toMatchObject({
        code: "hours.clock_changed",
      });
  });
});

describe("service boundaries remain chronological", () => {
  it.each([
    ["2026-10-25T00:45:00Z", "2026-10-25T01:30:00Z"],
    ["2026-03-29T01:10:00Z", "2026-03-29T01:30:00Z"],
  ])("keeps an initial 02:30 all-day period running at %s", async (instant, end) => {
    const v = await writtenFixture([range("02:30", "02:30")], { weekday: 6, dayCutover: "02:30" });
    const read = (time: string) =>
      withTransaction(suite.db, (tx) =>
        resolveDepartmentService(tx, v.departmentId, new Date(time)),
      );
    const running = await read(instant);
    expect(running.open).toBe(true);
    expect(running.orderableMenuIds).toHaveLength(1);
    expect(running.endedMenus).toEqual([]);
    expect(running.keepOpen).toMatchObject({ periodId: v.periodId, running: true });
    expect((await read(end)).open).toBe(false);
  });
});

describe("every time writer stays open while a change waits", () => {
  async function pending() {
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: E, dayCutover: "07:00:00" });
    });
  }
  it("accepts normal and special-day menu ranges and an equivalent week", async () => {
    const v = await fixture([range("09:00", "17:00")], { date: "2026-12-25" });
    await pending();
    await expect(
      paintDate(v, "menu", "2026-12-26", [range("09:00", "18:00")], at, 2),
    ).resolves.toBeUndefined();
    const week = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      slots: weekday === 3 ? [{ periodId: v.periodId, ...range("09:00", "17:00") }] : [],
    }));
    const empty = week.map((day) => ({ ...day, slots: [] }));
    await expect(
      withTransaction(suite.db, (tx) => replaceMenuWeek(tx, v.departmentId, empty, at, 1)),
    ).resolves.toBeUndefined();
    await expect(
      withTransaction(suite.db, (tx) => replaceMenuWeek(tx, v.departmentId, week, at, 2)),
    ).resolves.toBeUndefined();
  });
  it("accepts a name and colour change", async () => {
    const v = await fixture([range("09:00", "17:00")]);
    await pending();
    await expect(
      withTransaction(suite.db, (tx) =>
        updateMenuPeriod(tx, v.periodId, {
          name: "Lunch",
          colour: "blue",
        }),
      ),
    ).resolves.toBeUndefined();
  });
  it("accepts zone closed weeks and dates", async () => {
    const v = await fixture([range("09:00", "10:00")], { zone: true, date: "2026-12-25" });
    await pending();
    await expect(
      withTransaction(suite.db, (tx) =>
        replaceZoneClosedWeek(
          tx,
          v.zoneId!,
          Array.from({ length: 7 }, (_, weekday) => ({
            weekday,
            ranges: weekday === 3 ? [range("12:00", "13:00")] : [],
          })),
          2,
          at,
        ),
      ),
    ).resolves.toBeUndefined();
    await expect(
      paintDate(v, "zone", "2026-12-26", [range("12:00", "13:00")], at, 2),
    ).resolves.toBeUndefined();
  });
});

describe("a waiting change checks the hours written while it waits", () => {
  async function waiting(
    _v: Awaited<ReturnType<typeof fixture>>,
    dayCutover = "03:00",
    later?: { effectiveBusinessDay: string; dayCutover: string },
  ) {
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx.insert(dayCutoverChanges).values({
        effectiveBusinessDay: E,
        dayCutover: `${dayCutover}:00`,
      });
      if (later !== undefined)
        await tx.insert(dayCutoverChanges).values({
          effectiveBusinessDay: later.effectiveBusinessDay,
          dayCutover: `${later.dayCutover}:00`,
        });
    });
  }
  const weekOf = (
    periodId: string,
    weekday: number,
    ranges: { startsAt: string; endsAt: string }[],
  ) =>
    Array.from({ length: 7 }, (_, day) => ({
      weekday: day,
      slots: day === weekday ? ranges.map((r) => ({ periodId, ...r })) : [],
    }));
  const stored = (v: Awaited<ReturnType<typeof fixture>>) =>
    withTransaction(suite.db, async (tx) =>
      (
        await tx
          .select({
            weekday: openingHours.weekday,
            startsAt: openingHours.startsAt,
            endsAt: openingHours.endsAt,
          })
          .from(openingHours)
          .where(eq(openingHours.departmentId, v.departmentId))
      )
        .map((row) => `${row.weekday} ${row.startsAt}-${row.endsAt}`)
        .sort(),
    );
  const writeWeek = (
    v: Awaited<ReturnType<typeof fixture>>,
    weekday: number,
    ranges: { startsAt: string; endsAt: string }[],
  ) =>
    withTransaction(suite.db, (tx) =>
      replaceMenuWeek(tx, v.departmentId, weekOf(v.periodId, weekday, ranges), at, 2),
    );

  it("stores a week that fits the waiting start", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(writeWeek(v, 3, [range("09:00", "17:00")])).resolves.toBeUndefined();
    expect(await stored(v)).toEqual(["3 09:00:00-17:00:00"]);
  });
  it("refuses a week crossing the waiting start, naming the range, and writes nothing", async () => {
    const v = await fixture([range("12:00", "15:00")]);
    await waiting(v);
    const before = await stored(v);
    await expect(writeWeek(v, 6, [range("21:00", "04:30")])).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        unlistedCount: 0,
        conflicts: [
          expect.objectContaining({
            weekday: 6,
            startsAt: "21:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await stored(v)).toEqual(before);
  });
  it("stores a week ending before the waiting start", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(writeWeek(v, 6, [range("21:00", "02:45")])).resolves.toBeUndefined();
    expect(await stored(v)).toEqual(["6 21:00:00-02:45:00"]);
  });
  it("accepts an unchanged week resubmitted while a range in it clashes with the waiting start", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, (tx) =>
      seasonDay(tx, { ...v, weekday: 6, ranges: [range("21:00", "04:30")] }),
    );
    await waiting(v);
    expect(await stored(v)).toEqual(["6 21:00:00-04:30:00"]);
    await expect(writeWeek(v, 6, [range("21:00", "04:30")])).resolves.toBeUndefined();
    expect(await stored(v)).toEqual(["6 21:00:00-04:30:00"]);
  });
  it("stores a whole-day range while a change waits", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(writeWeek(v, 3, [range("05:00", "05:00")])).resolves.toBeUndefined();
    expect(await stored(v)).toEqual(["3 05:00:00-05:00:00"]);
  });
  it("with two changes waiting, refuses a week crossing only the second, naming it, and stores one fitting both", async () => {
    const v = await fixture([]);
    await waiting(v, "03:00", { effectiveBusinessDay: "2026-11-11", dayCutover: "01:00" });
    await expect(writeWeek(v, 6, [range("21:00", "02:30")])).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "01:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-11T00:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            weekday: 6,
            startsAt: "21:00",
            endsAt: "02:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await stored(v)).toEqual([]);
    await expect(writeWeek(v, 6, [range("21:00", "00:30")])).resolves.toBeUndefined();
    expect(await stored(v)).toEqual(["6 21:00:00-00:30:00"]);
  });
  it("shows the earlier start in the hours model when two changes wait", async () => {
    const v = await fixture([]);
    await waiting(v, "03:00", { effectiveBusinessDay: "2026-11-05", dayCutover: "07:00" });
    const model = await withTransaction(suite.db, (tx) => readOpeningHoursModel(tx, at));
    expect(model.pending).toEqual({
      effectiveBusinessDay: E,
      dayCutover: "03:00",
      startsAt: "2026-11-04T02:00:00.000Z",
    });
  });
  it("accepts a period rename beside a stored range that clashes with the waiting start", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, (tx) =>
      seasonDay(tx, { ...v, weekday: 6, ranges: [range("21:00", "04:30")] }),
    );
    await waiting(v);
    await expect(
      withTransaction(suite.db, (tx) => updateMenuPeriod(tx, v.periodId, { name: "Late" })),
    ).resolves.toBeUndefined();
  });
  describe("a special day edit beside a stored range that clashes with the waiting start", () => {
    const clashing = async () => {
      const v = await fixture([], { date: "2026-12-20", zone: true });
      await withTransaction(suite.db, (tx) =>
        seasonDay(tx, { ...v, weekday: 6, ranges: [range("21:00", "04:30")] }),
      );
      await waiting(v);
      return v;
    };
    const save = (
      v: Awaited<ReturnType<typeof fixture>>,
      revision: number,
      change: { closedAllDay?: boolean; paint?: boolean } = {},
    ) =>
      withTransaction(suite.db, (tx) =>
        saveSpecialDay(
          tx,
          v.specialDayId!,
          {
            name: "Renamed day",
            repeatsYearly: false,
            dates: [{ date: "2026-12-20", closedAllDay: change.closedAllDay ?? false }],
            ...(change.paint
              ? {
                  paint: [
                    {
                      departmentId: v.departmentId,
                      date: "2026-12-20",
                      ranges: [{ periodId: v.periodId, ...range("12:00", "16:00") }],
                    },
                  ],
                }
              : {}),
          },
          at,
          revision,
        ),
      );
    it("accepts a rename", async () => {
      const v = await clashing();
      await expect(save(v, 2)).resolves.toMatchObject({ name: "Renamed day" });
    });
    it("accepts a rename against a stale clock revision", async () => {
      const v = await clashing();
      await expect(save(v, 1)).resolves.toMatchObject({ name: "Renamed day" });
    });
    it("still refuses a save that also changes a date's closed-all-day", async () => {
      const v = await clashing();
      await expect(save(v, 2, { closedAllDay: true })).rejects.toMatchObject({
        code: "hours.clock_change_conflict",
      });
    });
    it("still refuses a save that also paints", async () => {
      const v = await clashing();
      await expect(save(v, 2, { paint: true })).rejects.toMatchObject({
        code: "hours.clock_change_conflict",
      });
    });
    it("still checks the clock revision of a save that changes a date", async () => {
      const v = await clashing();
      await expect(save(v, 1, { closedAllDay: true })).rejects.toMatchObject({
        code: "hours.clock_changed",
      });
    });
    const renamed = { name: "Renamed day", repeatsYearly: false };
    const onDate = (date: string) => ({ dates: [{ date, closedAllDay: false }] });
    const stale = (id: string | null, input: object, when = at) =>
      withTransaction(suite.db, (tx) => saveSpecialDay(tx, id, input, when, 1));
    it.each<[string, (v: Awaited<ReturnType<typeof clashing>>) => [string | null, object]]>([
      ["a new special day", () => [null, { ...renamed, ...onDate("2026-12-21") }]],
      [
        "a save that changes repeats yearly",
        (v) => [v.specialDayId!, { ...renamed, ...onDate("2026-12-20"), repeatsYearly: true }],
      ],
      [
        "a save that replaces its date with another",
        (v) => [v.specialDayId!, { ...renamed, ...onDate("2026-12-21") }],
      ],
      [
        "a save that clears a department's paint",
        (v) => [
          v.specialDayId!,
          {
            ...renamed,
            ...onDate("2026-12-20"),
            paint: [{ departmentId: v.departmentId, date: "2026-12-20", ranges: [] }],
          },
        ],
      ],
      [
        "a save that clears a zone's paint",
        (v) => [
          v.specialDayId!,
          {
            ...renamed,
            ...onDate("2026-12-20"),
            zonePaint: [{ zoneId: v.zoneId!, date: "2026-12-20", ranges: [] }],
          },
        ],
      ],
    ])("still checks the clock revision of %s", async (_, request) => {
      const v = await clashing();
      await expect(stale(...request(v))).rejects.toMatchObject({ code: "hours.clock_changed" });
    });
    it("refuses a stale save as a stale clock when its paint does not fit the start since taken effect", async () => {
      const v = await clashing();
      await expect(
        stale(
          v.specialDayId!,
          {
            ...renamed,
            ...onDate("2026-12-20"),
            paint: [
              {
                departmentId: v.departmentId,
                date: "2026-12-20",
                ranges: [{ periodId: v.periodId, ...range("21:00", "04:30") }],
              },
            ],
          },
          new Date("2026-11-05T12:00:00Z"),
        ),
      ).rejects.toMatchObject({ code: "hours.clock_changed" });
    });
    it("refuses a stale save of a special day that is gone as a stale clock", async () => {
      await clashing();
      await expect(
        stale(randomUUID(), { ...renamed, ...onDate("2026-12-20") }),
      ).rejects.toMatchObject({ code: "hours.clock_changed" });
    });
    it("refuses a stale save with a blank name as a stale clock", async () => {
      const v = await clashing();
      await expect(
        stale(v.specialDayId!, { ...renamed, ...onDate("2026-12-20"), name: "" }),
      ).rejects.toMatchObject({ code: "hours.clock_changed" });
    });
  });
  it("creates a period with no ranges while a change waits", async () => {
    const v = await fixture([]);
    await waiting(v);
    const menuId = randomUUID();
    await withTransaction(suite.db, (tx) => tx.insert(menus).values({ id: menuId, name: "Late" }));
    await expect(
      withTransaction(suite.db, (tx) =>
        saveMenuPeriod(tx, v.departmentId, {
          name: "Late",
          menuId,
          staffMenuIds: [],
        }),
      ),
    ).resolves.toMatchObject({ id: expect.any(String) });
  });
  it("answers a week clashing only under the waiting start as a waiting-change conflict", async () => {
    const v = await fixture([]);
    await waiting(v);
    const week = weekOf(v.periodId, 5, [range("01:00", "03:00")]);
    week[6]!.slots = [{ periodId: v.periodId, ...range("03:00", "04:00") }];
    await expect(
      withTransaction(suite.db, (tx) => replaceMenuWeek(tx, v.departmentId, week, at, 2)),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 2,
        conflicts: [
          expect.objectContaining({
            weekday: 5,
            startsAt: "01:00",
            endsAt: "03:00",
            reason: "transition_strip",
          }),
          expect.objectContaining({
            weekday: 6,
            startsAt: "03:00",
            endsAt: "04:00",
            reason: "endpoint_day",
          }),
        ],
      },
    });
    expect(await stored(v)).toEqual([]);
  });
  const storedZone = (v: Awaited<ReturnType<typeof fixture>>) =>
    withTransaction(suite.db, async (tx) =>
      (
        await tx
          .select({
            weekday: openingHours.weekday,
            startsAt: openingHours.startsAt,
            endsAt: openingHours.endsAt,
          })
          .from(openingHours)
          .where(eq(openingHours.zoneId, v.zoneId!))
      )
        .map((row) => `${row.weekday} ${row.startsAt}-${row.endsAt}`)
        .sort(),
    );
  const writeZoneWeek = (
    v: Awaited<ReturnType<typeof fixture>>,
    ranges: { startsAt: string; endsAt: string }[],
  ) =>
    withTransaction(suite.db, (tx) =>
      replaceZoneClosedWeek(
        tx,
        v.zoneId!,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          ranges: weekday === 6 ? ranges : [],
        })),
        2,
        at,
      ),
    );
  const writeSeasonWeek = (
    v: Awaited<ReturnType<typeof fixture>>,
    weekday: number,
    ranges: { startsAt: string; endsAt: string }[],
  ) =>
    withTransaction(suite.db, (tx) =>
      saveSeasonWeeks(
        tx,
        v.seasonId,
        {
          departments: [
            { departmentId: v.departmentId, days: weekOf(v.periodId, weekday, ranges) },
          ],
        },
        at,
        2,
      ),
    );
  /** A second period, "Brunch", in the fixture's department, holding no ranges. */
  const secondPeriod = (v: Awaited<ReturnType<typeof fixture>>) =>
    withTransaction(suite.db, async (tx) => {
      const [period] = await tx
        .select({ menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, v.periodId));
      const id = randomUUID();
      await tx
        .insert(menuPeriods)
        .values({ id, departmentId: v.departmentId, menuId: period!.menuId, name: "Brunch" });
      return id;
    });
  const periodsLeft = (v: Awaited<ReturnType<typeof fixture>>) =>
    withTransaction(suite.db, async (tx) =>
      (
        await tx
          .select({ id: menuPeriods.id })
          .from(menuPeriods)
          .where(eq(menuPeriods.departmentId, v.departmentId))
      )
        .map((row) => row.id)
        .sort(),
    );
  const removePeriod = (periodId: string) =>
    withTransaction(suite.db, (tx) => deletePeriod(tx, periodId, null, at, 2));
  /** Fri 01:00–03:00 and Sat 03:00–04:00 each fit 05:00; under the waiting 03:00 Friday's ends on
   *  the new start and Saturday's opens on the day before. */
  const waitingStartClash = {
    dayCutover: "03:00",
    timeZone: "Europe/Madrid",
    startsAt: "2026-11-04T02:00:00.000Z",
    conflictCount: 2,
    conflicts: [
      expect.objectContaining({
        weekday: 5,
        startsAt: "01:00",
        endsAt: "03:00",
        reason: "transition_strip",
      }),
      expect.objectContaining({
        weekday: 6,
        startsAt: "03:00",
        endsAt: "04:00",
        reason: "endpoint_day",
      }),
    ],
  };
  /** A second department, "Bar", with one period holding raw ranges on `weekday`. */
  const otherDepartment = (
    v: Awaited<ReturnType<typeof fixture>>,
    weekday: number,
    ranges: { startsAt: string; endsAt: string }[],
  ) =>
    withTransaction(suite.db, async (tx) => {
      const departmentId = randomUUID();
      await tx.insert(departments).values({
        id: departmentId,
        name: "Bar",
        tradingName: "Bar",
      });
      const menuId = randomUUID();
      await tx.insert(menus).values({ id: menuId, name: "Bar menu" });
      const periodId = randomUUID();
      await tx.insert(menuPeriods).values({ id: periodId, departmentId, menuId, name: "Bar" });
      await seasonDay(tx, { departmentId, seasonId: v.seasonId, weekday, periodId, ranges });
      return { departmentId, periodId };
    });

  it("refuses a zone closed week crossing the waiting start, naming the zone, and writes nothing", async () => {
    const v = await fixture([], { zone: true });
    await waiting(v);
    await expect(writeZoneWeek(v, [range("22:00", "04:30")])).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            zoneId: v.zoneId,
            zoneName: "Zone",
            weekday: 6,
            startsAt: "22:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await storedZone(v)).toEqual([]);
    await expect(writeZoneWeek(v, [range("12:00", "13:00")])).resolves.toBeUndefined();
    expect(await storedZone(v)).toEqual(["6 12:00:00-13:00:00"]);
  });
  it("refuses a season week crossing the waiting start, writing nothing, and stores one that fits", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(writeSeasonWeek(v, 6, [range("21:00", "04:30")])).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            departmentId: v.departmentId,
            weekday: 6,
            startsAt: "21:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await stored(v)).toEqual([]);
    await expect(writeSeasonWeek(v, 3, [range("09:00", "17:00")])).resolves.toBeUndefined();
    expect(await stored(v)).toEqual(["3 09:00:00-17:00:00"]);
  });
  it("refuses a clean season week while another department holds a clash, naming that department", async () => {
    const v = await fixture([]);
    const bar = await otherDepartment(v, 6, [range("21:00", "04:30")]);
    await waiting(v);
    await expect(writeSeasonWeek(v, 3, [range("09:00", "17:00")])).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            departmentId: bar.departmentId,
            departmentName: "Bar",
            periodId: bar.periodId,
            weekday: 6,
            startsAt: "21:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await stored(v)).toEqual([]);
  });
  it("refuses deleting a period while another of its department's periods clashes, and deletes the clashing one", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, (tx) =>
      seasonDay(tx, { ...v, weekday: 6, ranges: [range("21:00", "04:30")] }),
    );
    const otherPeriod = await secondPeriod(v);
    await waiting(v);
    const kept = await stored(v);
    await expect(removePeriod(otherPeriod)).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            periodId: v.periodId,
            weekday: 6,
            startsAt: "21:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await periodsLeft(v)).toEqual([v.periodId, otherPeriod].sort());
    expect(await stored(v)).toEqual(kept);
    expect(kept).toEqual(["6 21:00:00-04:30:00"]);
    await expect(removePeriod(v.periodId)).resolves.toBeUndefined();
    expect(await periodsLeft(v)).toEqual([otherPeriod]);
    expect(await stored(v)).toEqual([]);
  });
  it("answers a period delete beside hours clashing only under the waiting start as a waiting-change conflict", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, async (tx) => {
      await seasonDay(tx, { ...v, weekday: 5, ranges: [range("01:00", "03:00")] });
      await seasonDay(tx, { ...v, weekday: 6, ranges: [range("03:00", "04:00")] });
    });
    const otherPeriod = await secondPeriod(v);
    await waiting(v);
    const kept = await stored(v);
    await expect(removePeriod(otherPeriod)).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: waitingStartClash,
    });
    expect(await periodsLeft(v)).toEqual([v.periodId, otherPeriod].sort());
    expect(await stored(v)).toEqual(kept);
  });
  it("answers a season save's zone week crossing the waiting start as a waiting-change conflict", async () => {
    const v = await fixture([], { zone: true });
    await waiting(v);
    await expect(
      withTransaction(suite.db, (tx) =>
        saveSeasonWeeks(
          tx,
          v.seasonId,
          {
            zones: [
              {
                zoneId: v.zoneId!,
                days: Array.from({ length: 7 }, (_, weekday) => ({
                  weekday,
                  ranges: weekday === 6 ? [range("22:00", "04:30")] : [],
                })),
              },
            ],
          },
          at,
          2,
        ),
      ),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            zoneId: v.zoneId,
            weekday: 6,
            startsAt: "22:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await storedZone(v)).toEqual([]);
  });
  const specialDayNames = () =>
    withTransaction(suite.db, async (tx) =>
      (await tx.select({ name: specialDays.name }).from(specialDays)).map((row) => row.name).sort(),
    );
  const seasonNames = () =>
    withTransaction(suite.db, async (tx) => (await readSeasons(tx)).map((s) => s.name));
  const addSeason = () =>
    withTransaction(suite.db, (tx) =>
      saveSeasons(
        tx,
        { save: [{ name: "Summer", startsOn: "06-01", colour: "blue" }], delete: [] },
        at,
        2,
      ),
    );
  const removeSpecialDay = (id: string) =>
    withTransaction(suite.db, (tx) => deleteSpecialDay(tx, id, at, 2));

  it("refuses a one-off special day crossing the waiting start on its date, naming it, and stores one that fits", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(
      paintDate(v, "menu", "2026-11-04", [range("22:00", "04:30")], at, 2),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            departmentId: v.departmentId,
            specialDayName: "Special day",
            date: "2026-11-04",
            startsAt: "22:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await specialDayNames()).toEqual([]);
    await expect(
      paintDate(v, "menu", "2026-11-04", [range("09:00", "17:00")], at, 2),
    ).resolves.toBeUndefined();
    expect(await specialDayNames()).toEqual(["Special day"]);
  });
  it("refuses a repeating special day crossing the waiting start, parsing it under the start in force", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(
      paintDate(v, "menu", "2026-12-25", [range("22:00", "04:30")], at, 2, true),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        conflicts: [
          expect.objectContaining({
            specialDayName: "Special day",
            startsAt: "22:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await specialDayNames()).toEqual([]);
  });
  it("refuses a special day's zone paint crossing the waiting start, and stores one that fits", async () => {
    const v = await fixture([], { zone: true });
    await waiting(v);
    await expect(
      paintDate(v, "zone", "2026-11-04", [range("22:00", "04:30")], at, 2),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            zoneId: v.zoneId,
            specialDayName: "Special day",
            date: "2026-11-04",
            startsAt: "22:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await specialDayNames()).toEqual([]);
    await expect(
      paintDate(v, "zone", "2026-11-04", [range("09:00", "17:00")], at, 2),
    ).resolves.toBeUndefined();
    expect(await specialDayNames()).toEqual(["Special day"]);
  });
  it("answers a special day clashing only under the waiting start as a waiting-change conflict", async () => {
    const v = await fixture([]);
    await waiting(v);
    await expect(
      withTransaction(suite.db, (tx) =>
        saveSpecialDay(
          tx,
          null,
          {
            name: "Late weekend",
            repeatsYearly: false,
            dates: [
              { date: "2026-11-06", closedAllDay: false },
              { date: "2026-11-07", closedAllDay: false },
            ],
            paint: [
              {
                departmentId: v.departmentId,
                date: "2026-11-06",
                ranges: [{ periodId: v.periodId, ...range("01:00", "03:00") }],
              },
              {
                departmentId: v.departmentId,
                date: "2026-11-07",
                ranges: [{ periodId: v.periodId, ...range("03:00", "04:00") }],
              },
            ],
          },
          at,
          2,
        ),
      ),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 2,
        conflicts: [
          expect.objectContaining({
            specialDayName: "Late weekend",
            date: "2026-11-06",
            startsAt: "01:00",
            endsAt: "03:00",
            reason: "transition_strip",
          }),
          expect.objectContaining({
            specialDayName: "Late weekend",
            date: "2026-11-07",
            startsAt: "03:00",
            endsAt: "04:00",
            reason: "endpoint_day",
          }),
        ],
      },
    });
    expect(await specialDayNames()).toEqual([]);
  });
  it("refuses deleting a special day while another holds a clash, and deletes the clashing one", async () => {
    const v = await fixture([]);
    const [clashing, clean] = await withTransaction(suite.db, async (tx) => [
      await paintedDay(tx, v, {
        name: "Fiesta",
        date: "2026-11-20",
        ranges: [{ periodId: v.periodId, startsAt: "22:00", endsAt: "04:30" }],
      }),
      await paintedDay(tx, v, {
        name: "Market",
        date: "2026-12-10",
        ranges: [{ periodId: v.periodId, startsAt: "09:00", endsAt: "17:00" }],
      }),
    ]);
    await waiting(v);
    await expect(removeSpecialDay(clean!)).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({
            specialDayId: clashing,
            specialDayName: "Fiesta",
            date: "2026-11-20",
            startsAt: "22:00",
            endsAt: "04:30",
            reason: "range",
          }),
        ],
      },
    });
    expect(await specialDayNames()).toEqual(["Fiesta", "Market"]);
    await expect(removeSpecialDay(clashing!)).resolves.toBeUndefined();
    expect(await specialDayNames()).toEqual(["Market"]);
  });
  it("answers a special-day delete beside hours clashing only under the waiting start as a waiting-change conflict", async () => {
    const v = await fixture([]);
    const clean = await withTransaction(suite.db, async (tx) => {
      await seasonDay(tx, { ...v, weekday: 5, ranges: [range("01:00", "03:00")] });
      await seasonDay(tx, { ...v, weekday: 6, ranges: [range("03:00", "04:00")] });
      return paintedDay(tx, v, { name: "Market", date: "2026-12-10", ranges: [] });
    });
    await waiting(v);
    await expect(removeSpecialDay(clean)).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: waitingStartClash,
    });
    expect(await specialDayNames()).toEqual(["Market"]);
  });
  it("refuses adding a season while a stored range clashes, since the new season copies it", async () => {
    const clash = { weekday: 6, startsAt: "21:00", endsAt: "04:30", reason: "range" };
    const v = await fixture([]);
    await withTransaction(suite.db, (tx) =>
      seasonDay(tx, { ...v, weekday: 6, ranges: [range("21:00", "04:30")] }),
    );
    await waiting(v);
    await expect(addSeason()).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: {
        dayCutover: "03:00",
        timeZone: "Europe/Madrid",
        startsAt: "2026-11-04T02:00:00.000Z",
        conflictCount: 1,
        conflicts: [
          expect.objectContaining({ seasonName: "Summer", ...clash }),
          expect.objectContaining({ seasonName: "Winter", ...clash }),
        ],
      },
    });
    expect(await seasonNames()).toEqual(["Winter"]);
  });
  it("adds a season while a change waits when no stored range clashes", async () => {
    const fits = await fixture([range("09:00", "17:00")]);
    await waiting(fits);
    await expect(addSeason()).resolves.toHaveLength(2);
    expect(await seasonNames()).toEqual(["Summer", "Winter"]);
  });
  it("answers a season save beside hours clashing only under the waiting start as a waiting-change conflict", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, async (tx) => {
      await seasonDay(tx, { ...v, weekday: 5, ranges: [range("01:00", "03:00")] });
      await seasonDay(tx, { ...v, weekday: 6, ranges: [range("03:00", "04:00")] });
    });
    await waiting(v);
    await expect(
      withTransaction(suite.db, (tx) =>
        saveSeasons(
          tx,
          {
            save: [{ id: v.seasonId, name: "Winter", startsOn: "01-01", colour: "blue" }],
            delete: [],
          },
          at,
          2,
        ),
      ),
    ).rejects.toMatchObject({ code: "hours.clock_change_conflict", params: waitingStartClash });
    expect(
      await withTransaction(suite.db, async (tx) => (await readSeasons(tx))[0]!.startsOn),
    ).toBe("12-01");
  });
  describe("writeHours", () => {
    const crossing = (v: Awaited<ReturnType<typeof fixture>>) => (tx: Transaction) =>
      seasonDay(tx, { ...v, weekday: 6, ranges: [range("21:00", "04:30")] });
    it("refuses a stale revision on a time change before writing", async () => {
      const v = await fixture([]);
      await waiting(v);
      const write = vi.fn(async () => "written");
      await expect(
        withTransaction(suite.db, (tx) =>
          writeHours(tx, { at, changeKind: "time", expectedClockRevision: 1 }, write),
        ),
      ).rejects.toMatchObject({ code: "hours.clock_changed" });
      expect(write).not.toHaveBeenCalled();
    });
    it("runs a metadata change's write without either check", async () => {
      const v = await fixture([]);
      await waiting(v);
      await expect(
        withTransaction(suite.db, (tx) =>
          writeHours(tx, { at, changeKind: "metadata", expectedClockRevision: 1 }, async () => {
            await crossing(v)(tx);
            return "written";
          }),
        ),
      ).resolves.toBe("written");
      expect(await stored(v)).toEqual(["6 21:00:00-04:30:00"]);
    });
    it("refuses a time change whose written hours break a waiting start", async () => {
      const v = await fixture([]);
      await waiting(v);
      const write = vi.fn(async (tx: Transaction) => crossing(v)(tx));
      await expect(
        withTransaction(suite.db, async (tx) => {
          const clock = await readVenueClock(tx);
          await writeHours(tx, { at, clock, changeKind: "time", expectedClockRevision: 2 }, () =>
            write(tx),
          );
        }),
      ).rejects.toMatchObject({
        code: "hours.clock_change_conflict",
        params: { dayCutover: "03:00", conflictCount: 1 },
      });
      expect(write).toHaveBeenCalledOnce();
      expect(await stored(v)).toEqual([]);
    });
  });

  it("keeps the period and special-day paint when its closure would cross a waiting start", async () => {
    const v = await fixture([]);
    await waiting(v);
    await withTransaction(suite.db, async (tx) => {
      const [period] = await tx.select().from(menuPeriods).where(eq(menuPeriods.id, v.periodId));
      await saveMenuPeriod(tx, v.departmentId, {
        name: "Other",
        menuId: period!.menuId,
        staffMenuIds: [],
      });
      await paintedDay(tx, v, {
        name: "Festival",
        date: "2026-11-20",
        ranges: [{ periodId: v.periodId, ...range("22:00", "04:30") }],
      });
    });
    await expect(
      withTransaction(suite.db, (tx) => deletePeriod(tx, v.periodId, null, at, 2)),
    ).rejects.toMatchObject({
      code: "hours.clock_change_conflict",
      params: { conflictCount: 1, conflicts: [{ startsAt: "22:00", endsAt: "04:30" }] },
    });
    expect(
      await suite.db
        .select({ id: menuPeriods.id })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, v.periodId)),
    ).toEqual([{ id: v.periodId }]);
    expect(
      await suite.db
        .select({ periodId: openingHours.periodId, kind: openingHours.kind })
        .from(openingHours)
        .where(eq(openingHours.departmentId, v.departmentId)),
    ).toEqual([{ periodId: v.periodId, kind: "period" }]);
  });
});

describe("settledClock", () => {
  const clock: BusinessDayClock = {
    ...before,
    cutoverChanges: [
      { effectiveBusinessDay: "2026-11-01", dayCutover: "04:00" },
      { effectiveBusinessDay: E, dayCutover: "03:00" },
    ],
  };
  it("drops a change whose changeover is after the moment and keeps one at or before it", () => {
    expect(settledClock(clock, at).cutoverChanges).toEqual([
      { effectiveBusinessDay: "2026-11-01", dayCutover: "04:00" },
    ]);
    expect(settledClock(clock, new Date("2026-11-04T02:00:00.000Z")).cutoverChanges).toEqual(
      clock.cutoverChanges,
    );
    expect(settledClock(clock, new Date("2026-11-04T01:59:59.999Z")).cutoverChanges).toHaveLength(
      1,
    );
  });
});

describe("inForceClock", () => {
  const clock: BusinessDayClock = {
    ...before,
    cutoverChanges: [
      { effectiveBusinessDay: "2026-11-01", dayCutover: "04:00" },
      { effectiveBusinessDay: E, dayCutover: "03:00" },
    ],
  };
  it("is the start in force at the moment, with no changes", () => {
    expect(inForceClock(clock, new Date("2026-10-31T12:00:00Z"))).toEqual(before);
    expect(inForceClock(clock, at)).toEqual({ ...before, dayCutover: "04:00" });
    expect(inForceClock(clock, new Date("2026-11-04T01:59:59.999Z")).dayCutover).toBe("04:00");
    expect(inForceClock(clock, new Date("2026-11-04T02:00:00.000Z")).dayCutover).toBe("03:00");
  });
});

describe("undated hours are checked against the start in force", () => {
  /** 05:00, then 03:00 from 2026-10-21, then 05:00 again from 2026-10-28. */
  async function hoursBack() {
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx.insert(dayCutoverChanges).values([
        {
          effectiveBusinessDay: "2026-10-21",
          dayCutover: "03:00:00",
        },
        {
          effectiveBusinessDay: "2026-10-28",
          dayCutover: "05:00:00",
        },
      ]);
    });
  }
  /** 05:00, then 03:00 from 2026-10-21. */
  async function startMovedBack() {
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx.insert(dayCutoverChanges).values({
        effectiveBusinessDay: "2026-10-21",
        dayCutover: "03:00:00",
      });
    });
  }
  const whileThreeInForce = new Date("2026-10-25T12:00:00Z");
  const wednesday = <T>(entries: T[]) =>
    Array.from({ length: 7 }, (_, weekday) => (weekday === 3 ? entries : []));
  const menuWeek = (v: Awaited<ReturnType<typeof fixture>>, ranges: ReturnType<typeof range>[]) =>
    wednesday(ranges.map((r) => ({ periodId: v.periodId, ...r }))).map((slots, weekday) => ({
      weekday,
      slots,
    }));
  const zoneWeek = (ranges: ReturnType<typeof range>[]) =>
    wednesday(ranges).map((entries, weekday) => ({ weekday, ranges: entries }));
  const writeWeek = (
    v: Awaited<ReturnType<typeof fixture>>,
    ranges: ReturnType<typeof range>[],
    when = at,
  ) =>
    withTransaction(suite.db, (tx) =>
      replaceMenuWeek(tx, v.departmentId, menuWeek(v, ranges), when, 2),
    );
  const saveSeasonWeek = (
    v: Awaited<ReturnType<typeof fixture>>,
    week: Parameters<typeof saveSeasonWeeks>[2],
  ) => withTransaction(suite.db, (tx) => saveSeasonWeeks(tx, v.seasonId, week, at, 2));
  /** A Wednesday night to 04:30: it fits 05:00, and crossed 03:00 while that start was in force. */
  async function nightAcrossEarlierStart() {
    const v = await fixture([range("22:00", "04:30")]);
    await hoursBack();
    return v;
  }

  it("accepts a menu week fitting the start in force though it crossed an earlier start", async () => {
    const v = await fixture([]);
    await hoursBack();
    await expect(writeWeek(v, [range("22:00", "04:30")])).resolves.toBeUndefined();
  });
  it("accepts a whole day from the start in force", async () => {
    const v = await fixture([]);
    await hoursBack();
    await expect(writeWeek(v, [range("05:00", "05:00")])).resolves.toBeUndefined();
  });
  it("accepts a night fitting every start", async () => {
    const v = await fixture([]);
    await hoursBack();
    await expect(writeWeek(v, [range("22:00", "02:30")])).resolves.toBeUndefined();
  });
  it("refuses a menu week crossing the start in force while the earlier start is in force", async () => {
    const v = await fixture([]);
    await hoursBack();
    await expect(writeWeek(v, [range("22:00", "04:30")], whileThreeInForce)).rejects.toMatchObject({
      code: "menu_timetable.invalid",
      params: { reason: "order" },
    });
  });
  it("accepts a zone week fitting the start in force though it crossed an earlier start", async () => {
    const v = await fixture([], { zone: true });
    await hoursBack();
    await expect(
      withTransaction(suite.db, (tx) =>
        replaceZoneClosedWeek(tx, v.zoneId!, zoneWeek([range("22:00", "04:30")]), 2, at),
      ),
    ).resolves.toBeUndefined();
  });
  it("accepts season weeks fitting the start in force though they crossed an earlier start", async () => {
    const v = await fixture([], { zone: true });
    await hoursBack();
    await expect(
      saveSeasonWeek(v, {
        departments: [
          { departmentId: v.departmentId, days: menuWeek(v, [range("22:00", "04:30")]) },
        ],
      }),
    ).resolves.toBeUndefined();
    await expect(
      saveSeasonWeek(v, {
        zones: [{ zoneId: v.zoneId!, days: zoneWeek([range("22:00", "04:30")]) }],
      }),
    ).resolves.toBeUndefined();
  });
  it("accepts a special-day save and delete beside a night that crossed an earlier start", async () => {
    const v = await nightAcrossEarlierStart();
    await expect(
      paintDate(v, "menu", "2026-12-25", [range("09:00", "17:00")], at, 2),
    ).resolves.toBeUndefined();
    const [day] = await withTransaction(suite.db, (tx) =>
      tx.select({ id: specialDays.id }).from(specialDays),
    );
    await expect(
      withTransaction(suite.db, (tx) => deleteSpecialDay(tx, day!.id, at, 2)),
    ).resolves.toBeUndefined();
  });
  it("accepts a season save beside a night that crossed an earlier start", async () => {
    const v = await nightAcrossEarlierStart();
    await expect(
      withTransaction(suite.db, (tx) =>
        saveSeasons(
          tx,
          {
            save: [{ id: v.seasonId, name: "Winter", startsOn: "01-01", colour: "blue" }],
            delete: [],
          },
          at,
          2,
        ),
      ),
    ).resolves.toBeDefined();
  });
  it("accepts a period delete beside a night that crossed an earlier start", async () => {
    const v = await nightAcrossEarlierStart();
    const other = randomUUID();
    await withTransaction(suite.db, async (tx) => {
      const [period] = await tx
        .select({ menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, v.periodId));
      await tx.insert(menuPeriods).values({
        id: other,
        departmentId: v.departmentId,
        menuId: period!.menuId,
        name: "Other",
      });
    });
    await expect(
      withTransaction(suite.db, (tx) => deletePeriod(tx, other, null, at, 2)),
    ).resolves.toBeUndefined();
  });
  it("leaves a past one-off date to its own start when another week is saved", async () => {
    const v = await fixture([]);
    await hoursBack();
    await paintDate(v, "menu", "2026-10-23", [range("03:00", "04:30")], whileThreeInForce, 2);
    await paintDate(v, "menu", "2026-10-24", [range("05:00", "06:00")], whileThreeInForce, 2);
    const monday = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      slots: weekday === 1 ? [{ periodId: v.periodId, ...range("12:00", "14:00") }] : [],
    }));
    await expect(
      withTransaction(suite.db, (tx) => replaceMenuWeek(tx, v.departmentId, monday, at, 2)),
    ).resolves.toBeUndefined();
  });
  it("leaves the weekly ranges out beside a past one-off date when the week is saved", async () => {
    const v = await fixture([]);
    await hoursBack();
    await paintDate(v, "menu", "2026-10-22", [range("03:00", "04:00")], whileThreeInForce, 2);
    await expect(writeWeek(v, [range("22:00", "04:30")])).resolves.toBeUndefined();
  });
  it("joins a replaced period's touching ranges in order from the start in force", async () => {
    const v = await fixture([]);
    const other = randomUUID();
    await withTransaction(suite.db, async (tx) => {
      const [period] = await tx
        .select({ menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, v.periodId));
      await tx.insert(menuPeriods).values({
        id: other,
        departmentId: v.departmentId,
        menuId: period!.menuId,
        name: "Other",
      });
      await tx.insert(openingHours).values([
        {
          kind: "period",
          seasonId: v.seasonId,
          weekday: 4,
          departmentId: v.departmentId,
          periodId: v.periodId,
          startsAt: "04:30:00",
          endsAt: "05:00:00",
        },
        {
          kind: "period",
          seasonId: v.seasonId,
          weekday: 4,
          departmentId: v.departmentId,
          periodId: other,
          startsAt: "05:00:00",
          endsAt: "06:00:00",
        },
      ]);
    });
    await startMovedBack();
    await withTransaction(suite.db, (tx) => deletePeriod(tx, other, v.periodId, at, 2));
    const rows = await withTransaction(suite.db, (tx) =>
      tx
        .select({ startsAt: openingHours.startsAt, endsAt: openingHours.endsAt })
        .from(openingHours)
        .where(eq(openingHours.departmentId, v.departmentId)),
    );
    expect(rows).toEqual([{ startsAt: "04:30:00", endsAt: "06:00:00" }]);
  });
});

it("hours models carry the baseline timeline, revision and pending status across activation", async () => {
  await fixture([]);
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(businessDaySettingsTable)
      .set({ revision: 3 })
      .where(eq(businessDaySettingsTable.module, "business_day"));
    await tx.insert(dayCutoverChanges).values({ effectiveBusinessDay: E, dayCutover: "07:00:00" });
  });
  const read = (time: string) =>
    withTransaction(suite.db, (tx) => readOpeningHoursModel(tx, new Date(time)));
  const waiting = await read("2026-11-03T12:00:00Z");
  expect(waiting).toMatchObject({
    businessDayClock: candidate("07:00"),
    clockRevision: 3,
    currentBusinessDay: "2026-11-03",
  });
  expect(waiting.pending).toEqual({
    effectiveBusinessDay: E,
    dayCutover: "07:00",
    startsAt: "2026-11-04T06:00:00.000Z",
  });
  expect(await read("2026-11-04T06:00:00Z")).toMatchObject({
    businessDayClock: candidate("07:00"),
    dayCutover: "07:00",
    clockRevision: 3,
    currentBusinessDay: E,
    pending: null,
  });
});

describe("schedule authoring retains date-specific starts", () => {
  async function activated() {
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: E, dayCutover: "07:00:00" });
    });
  }
  const after = new Date("2026-11-05T12:00:00Z");
  it("checks a normal menu week against the 07:00 start in force", async () => {
    const v = await fixture([]);
    await activated();
    const week = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      slots: weekday === 3 ? [{ periodId: v.periodId, ...range("06:00", "08:00") }] : [],
    }));
    await expect(
      withTransaction(suite.db, (tx) => replaceMenuWeek(tx, v.departmentId, week, after, 2)),
    ).rejects.toMatchObject({ code: "menu_timetable.invalid" });
  });
  it("checks a normal zone week against the 07:00 start in force", async () => {
    const v = await fixture([], { zone: true });
    await activated();
    const week = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      ranges: weekday === 3 ? [range("06:00", "08:00")] : [],
    }));
    await expect(
      withTransaction(suite.db, (tx) => replaceZoneClosedWeek(tx, v.zoneId!, week, 2, after)),
    ).rejects.toMatchObject({ code: "zone_closed_time.invalid" });
  });
  it("accepts a one-off menu day under its own 07:00 start", async () => {
    const v = await fixture([]);
    await activated();
    await expect(
      paintDate(v, "menu", "2026-12-25", [range("07:00", "07:00")], after, 2),
    ).resolves.toBeUndefined();
  });
  it("accepts a one-off zone day under its own 07:00 start", async () => {
    const v = await fixture([], { zone: true });
    await activated();
    await expect(
      paintDate(v, "zone", "2026-12-25", [range("07:00", "07:00")], after, 2),
    ).resolves.toBeUndefined();
  });
  it("checks annual menu ranges against the start in force", async () => {
    const v = await fixture([]);
    await activated();
    await expect(
      paintDate(v, "menu", "2026-12-25", [range("07:00", "07:00")], after, 2, true),
    ).resolves.toBeUndefined();
    await expect(
      paintDate(v, "menu", "2026-12-26", [range("06:00", "08:00")], after, 2, true),
    ).rejects.toMatchObject({ code: "special_day.invalid", params: { field: "paint.0.ranges" } });
  });
  it("checks annual zone ranges against the start in force", async () => {
    const v = await fixture([], { zone: true });
    await activated();
    await expect(
      paintDate(v, "zone", "2026-12-25", [range("07:00", "07:00")], after, 2, true),
    ).resolves.toBeUndefined();
    await expect(
      paintDate(v, "zone", "2026-12-26", [range("06:00", "08:00")], after, 2, true),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "zonePaint.0.ranges" },
    });
  });
});

describe("dated calendar authoring after activation", () => {
  const after = new Date("2026-11-05T12:00:00Z");
  async function activated() {
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: E, dayCutover: "07:00:00" });
    });
  }
  it("allows a one-off all-day range under its own start", async () => {
    const v = await fixture([]);
    await activated();
    await expect(
      paintDate(v, "menu", "2026-12-25", [range("07:00", "07:00")], after, 2),
    ).resolves.toBeUndefined();
  });
  it("accepts a skipped final boundary at the reporting boundary instant", async () => {
    const v = await fixture([]);
    await withTransaction(suite.db, (tx) => seedBusinessDay(tx, { dayCutover: "02:30:00" }));
    await expect(
      paintDate(
        v,
        "menu",
        "2026-03-28",
        [range("09:00", "02:30")],
        new Date("2026-03-20T12:00:00Z"),
        1,
      ),
    ).resolves.toBeUndefined();
  });
});

describe("dated runtime service across a moved changeover", () => {
  async function timeline(_v: Awaited<ReturnType<typeof fixture>>, time: string) {
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(dayCutoverChanges).values({
        effectiveBusinessDay: E,
        dayCutover: `${time}:00`,
      });
    });
  }
  it.each(["07:00", "03:00"])(
    "does not replay a completed service across the %s boundary",
    async (time) => {
      const v = await writtenFixture([range("22:00", time === "07:00" ? "04:30" : "02:30")], {
        weekday: 2,
      });
      await timeline(v, time);
      const read = (instant: string) =>
        withTransaction(suite.db, (tx) =>
          resolveDepartmentService(tx, v.departmentId, new Date(instant)),
        );
      const instants =
        time === "07:00"
          ? ["2026-11-04T04:00:00Z", "2026-11-04T05:59:00Z"]
          : ["2026-11-04T01:59:00Z"];
      for (const instant of instants) {
        const result = await read(instant);
        expect(result.open).toBe(false);
        expect(result.orderableMenuIds).toEqual([]);
        expect(result.endedMenus).toHaveLength(1);
      }
      const boundary = time === "07:00" ? "2026-11-04T06:00:00Z" : "2026-11-04T02:00:00Z";
      expect(await read(boundary)).toMatchObject({
        open: false,
        orderableMenuIds: [],
      });
    },
  );
  it("leaves a run beyond the shortened day's changeover out of Next", async () => {
    const v = await writtenFixture([range("03:00", "04:30")], { weekday: 2 });
    const read = () =>
      withTransaction(suite.db, (tx) =>
        resolveDepartmentService(tx, v.departmentId, new Date("2026-11-04T01:00:00Z")),
      );
    expect(await read()).toMatchObject({
      nextPeriod: { name: "Service", startsAt: "03:00", endsAt: "04:30" },
    });
    await timeline(v, "03:00");
    expect(await read()).toMatchObject({ nextPeriod: null });
  });

  it("after the start moves from 05:00 to 03:00, yesterday's menus are not orderable", async () => {
    const v = await writtenFixture([range("22:00", "04:30")], { weekday: 2 });
    await timeline(v, "03:00");
    for (const instant of [
      "2026-11-04T02:00:00Z",
      "2026-11-04T02:30:00Z",
      "2026-11-04T03:59:00Z",
    ]) {
      const result = await withTransaction(suite.db, (tx) =>
        resolveDepartmentService(tx, v.departmentId, new Date(instant)),
      );
      expect(result.orderableMenuIds).toEqual([]);
    }
  });
});

it.each([
  ["2026-10-25T00:45:00Z", "2026-10-25T01:30:00Z"],
  ["2026-03-29T01:10:00Z", "2026-03-29T01:30:00Z"],
])("keeps zone closure through the actual DST boundary at %s", async (instant, boundary) => {
  const v = await writtenFixture([range("02:30", "02:30")], {
    zone: true,
    weekday: 6,
    dayCutover: "02:30",
  });
  await withTransaction(suite.db, (tx) =>
    replaceMenuWeek(
      tx,
      v.departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: weekday === 6 ? [{ periodId: v.periodId, startsAt: "02:30", endsAt: "02:30" }] : [],
      })),
      at,
      1,
    ),
  );
  const read = (time: string) =>
    withTransaction(suite.db, async (tx) =>
      (await readZoneClosingStates(tx, [v.zoneId!], new Date(time))).get(v.zoneId!),
    );
  expect(await read(instant)).toEqual({ closed: true, closesAt: "02:30" });
  expect(await read(boundary)).toEqual({ closed: false, closesAt: null });
});

it("rechecks a time writer queued before a clock change commits", async () => {
  const v = await fixture([range("09:00", "17:00")]);
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  };
  const entered = deferred(),
    release = deferred(),
    queued = deferred();
  const first = withTransaction(suite.db, async (tx) => {
    entered.resolve();
    await release.promise;
    await tx
      .update(businessDaySettingsTable)
      .set({ revision: 2 })
      .where(eq(businessDaySettingsTable.module, "business_day"));
    await tx.insert(dayCutoverChanges).values({ effectiveBusinessDay: E, dayCutover: "07:00:00" });
  });
  await entered.promise;
  const realLock = suite.db.withWriteLock.bind(suite.db);
  const spy = vi
    .spyOn(suite.db, "withWriteLock")
    .mockImplementation(<T>(body: () => Promise<T>) => {
      queued.resolve();
      return realLock(body);
    });
  let second!: Promise<void>;
  let refused!: Promise<unknown>;
  try {
    second = withTransaction(suite.db, (tx) =>
      replaceMenuWeek(
        tx,
        v.departmentId,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: weekday === 3 ? [{ periodId: v.periodId, ...range("09:00", "18:00") }] : [],
        })),
        at,
        1,
      ),
    );
    refused = expect(second).rejects.toMatchObject({ code: "hours.clock_changed" });
    await queued.promise;
  } finally {
    spy.mockRestore();
    release.resolve();
  }
  await first;
  await refused;
  const saved = await suite.db
    .select({ endsAt: openingHours.endsAt })
    .from(openingHours)
    .where(eq(openingHours.departmentId, v.departmentId));
  expect(saved).toEqual([{ endsAt: "17:00:00" }]);
});

it.each([false, true])(
  "identifies conflicting period and zone schedules with names and recorded ranges (zone: %s)",
  async (zone) => {
    const v = await fixture([range("22:00", "04:30")], { zone, date: E });
    const result = await withTransaction(suite.db, (tx) =>
      businessDayClockConflicts(tx, before, candidate("03:00"), E),
    );
    expect(result.conflictCount).toBe(1);
    expect(result.conflicts).toEqual([
      expect.objectContaining({
        departmentId: v.departmentId,
        departmentName: "Service",
        date: E,
        specialDayId: v.specialDayId,
        specialDayName: "Named day",
        startsAt: "22:00",
        endsAt: "04:30",
        rangeIndex: 0,
        reason: "range",
        ...(zone
          ? { zoneId: v.zoneId, zoneName: "Zone" }
          : { periodId: v.periodId, periodName: "Service" }),
      }),
    ]);
  },
);

it.each([false, true])(
  "reports a clashing season range once per season it is painted in, naming the season (zone: %s)",
  async (zone) => {
    const v = await fixture([], { zone });
    const result = await withTransaction(suite.db, async (tx) => {
      const winter = { id: v.seasonId };
      const [summer] = await tx
        .insert(seasons)
        .values({ name: "Summer", startsOn: "06-01" })
        .returning();
      const paint = (seasonId: string, ranges: { startsAt: string; endsAt: string }[]) => {
        const on = <T>(entries: T[]) =>
          Array.from({ length: 7 }, (_, weekday) => (weekday === 3 ? entries : []));
        return zone
          ? replaceZoneClosedWeek(
              tx,
              v.zoneId!,
              on(ranges).map((entries, weekday) => ({ weekday, ranges: entries })),
              1,
              at,
              { seasonId },
            )
          : replaceMenuWeek(
              tx,
              v.departmentId,
              on(ranges.map((r) => ({ periodId: v.periodId, ...r }))).map((slots, weekday) => ({
                weekday,
                slots,
              })),
              at,
              1,
              { seasonId },
            );
      };
      await paint(winter.id, [range("22:00", "04:30")]);
      await paint(summer!.id, [range("09:00", "17:00")]);
      const once = await businessDayClockConflicts(tx, before, candidate("03:00"), E);
      await paint(summer!.id, [range("22:00", "04:30")]);
      const twice = await businessDayClockConflicts(tx, before, candidate("03:00"), E);
      return { once, twice, winter: winter.id, summer: summer!.id };
    });
    const conflict = (seasonId: string) =>
      expect.objectContaining({
        departmentId: v.departmentId,
        seasonId,
        weekday: 3,
        startsAt: "22:00",
        endsAt: "04:30",
        reason: "range",
        ...(zone ? { zoneId: v.zoneId } : { periodId: v.periodId }),
      });
    expect(result.once).toEqual({
      conflictCount: 1,
      unlistedCount: 0,
      conflicts: [conflict(result.winter)],
    });
    expect(result.twice.conflictCount).toBe(1);
    expect(result.twice.conflicts).toHaveLength(2);
    expect(result.twice.conflicts).toEqual(
      expect.arrayContaining([conflict(result.winter), conflict(result.summer)]),
    );
  },
);

it("names the season of each season range conflict", async () => {
  const v = await fixture([]);
  const result = await withTransaction(suite.db, async (tx) => {
    const [autumn] = await tx
      .insert(seasons)
      .values({ name: "Autumn", startsOn: "09-01" })
      .returning();
    for (const seasonId of [v.seasonId, autumn!.id])
      await replaceMenuWeek(
        tx,
        v.departmentId,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: weekday === 1 ? [{ periodId: v.periodId, ...range("22:00", "04:30") }] : [],
        })),
        at,
        1,
        { seasonId },
      );
    return {
      conflicts: await businessDayClockConflicts(tx, before, candidate("03:00"), E),
      autumn: autumn!.id,
    };
  });
  expect(result.conflicts.conflicts).toHaveLength(2);
  expect(result.conflicts.conflicts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ weekday: 1, seasonId: v.seasonId, seasonName: "Winter" }),
      expect.objectContaining({ weekday: 1, seasonId: result.autumn, seasonName: "Autumn" }),
    ]),
  );
});

it("lists a department's season conflicts in the venue's season order", async () => {
  const v = await fixture([]);
  const result = await withTransaction(suite.db, async (tx) => {
    // Ids sort in the reverse of the seasons' order, so an id order cannot pass.
    const added = [
      { id: "f0000000-0000-4000-8000-000000000000", name: "Spring", startsOn: "03-01" },
      { id: "e0000000-0000-4000-8000-000000000000", name: "Summer", startsOn: "06-01" },
      { id: "d0000000-0000-4000-8000-000000000000", name: "Autumn", startsOn: "09-01" },
    ];
    await tx.insert(seasons).values(added.map((s) => ({ ...s })));
    for (const seasonId of [v.seasonId, ...added.map((s) => s.id)])
      await seasonDay(tx, {
        departmentId: v.departmentId,
        seasonId,
        weekday: 1,
        periodId: v.periodId,
        ranges: [range("22:00", "04:30")],
      });
    return businessDayClockConflicts(tx, before, candidate("03:00"), E);
  });
  expect(result.conflicts.map((c) => c.seasonName)).toEqual([
    "Spring",
    "Summer",
    "Autumn",
    "Winter",
  ]);
});

it("lists conflicts by department name, then weekdays ahead of special days by date", async () => {
  const v = await fixture([]);
  const result = await withTransaction(suite.db, async (tx) => {
    // Ids sort in the reverse of the names and dates, so an id order cannot pass.
    const menuId = randomUUID();
    await tx.insert(menus).values({ id: menuId, name: "Order menu" });
    const made = [
      { id: "f0000000-0000-4000-8000-000000000001", name: "Alpha" },
      { id: "e0000000-0000-4000-8000-000000000001", name: "Beta" },
    ];
    const dates = [
      { id: "b0000000-0000-4000-8000-000000000001", date: "2026-11-20" },
      { id: "a0000000-0000-4000-8000-000000000001", date: "2026-11-21" },
    ];
    const specialDayId = randomUUID();
    await tx.insert(specialDays).values({ id: specialDayId, name: "Fiesta", repeatsYearly: false });
    await tx
      .insert(specialDayDates)
      .values(dates.map((d) => ({ ...d, specialDayId, closedAllDay: false })));
    for (const department of made) {
      const periodId = randomUUID();
      await tx.insert(departments).values({ ...department, tradingName: department.name });
      await tx
        .insert(menuPeriods)
        .values({ id: periodId, departmentId: department.id, menuId, name: department.name });
      await seasonDay(tx, {
        departmentId: department.id,
        seasonId: v.seasonId,
        weekday: 2,
        periodId,
        ranges: [range("22:00", "04:30")],
      });
      await tx.insert(openingHours).values(
        dates.map((d) => ({
          kind: "period" as const,
          specialDayDateId: d.id,
          departmentId: department.id,
          periodId,
          startsAt: "22:00:00",
          endsAt: "04:30:00",
        })),
      );
    }
    return businessDayClockConflicts(tx, before, candidate("03:00"), E);
  });
  expect(result.conflicts.map((c) => `${c.departmentName} ${c.date ?? c.weekday}`)).toEqual([
    "Alpha 2",
    "Alpha 2026-11-20",
    "Alpha 2026-11-21",
    "Beta 2",
    "Beta 2026-11-20",
    "Beta 2026-11-21",
  ]);
});

it("reports an overlap among a day's ranges beside a range that fails on its own", async () => {
  const v = await fixture([
    range("13:00", "16:00"),
    range("15:00", "17:00"),
    range("22:00", "04:30"),
  ]);
  const result = await withTransaction(suite.db, (tx) =>
    businessDayClockConflicts(tx, before, candidate("03:00"), E),
  );
  expect(
    result.conflicts.map((c) => [c.departmentId, c.weekday, `${c.startsAt}-${c.endsAt}`, c.reason]),
  ).toEqual([
    [v.departmentId, 3, "13:00-16:00", "overlap"],
    [v.departmentId, 3, "15:00-17:00", "overlap"],
    [v.departmentId, 3, "22:00-04:30", "range"],
  ]);
});

it("leaves out a range that overlaps nothing beside an overlap and a range that fails on its own", async () => {
  const v = await fixture([
    range("09:00", "10:00"),
    range("13:00", "16:00"),
    range("15:00", "17:00"),
    range("22:00", "04:30"),
  ]);
  const result = await withTransaction(suite.db, (tx) =>
    businessDayClockConflicts(tx, before, candidate("03:00"), E),
  );
  expect(
    result.conflicts.map((c) => [c.departmentId, c.weekday, `${c.startsAt}-${c.endsAt}`, c.reason]),
  ).toEqual([
    [v.departmentId, 3, "13:00-16:00", "overlap"],
    [v.departmentId, 3, "15:00-17:00", "overlap"],
    [v.departmentId, 3, "22:00-04:30", "range"],
  ]);
});

it("marks as overlapping only the ranges that overlap another", async () => {
  const v = await fixture([
    range("09:00", "10:00"),
    range("13:00", "16:00"),
    range("15:00", "17:00"),
  ]);
  const result = await withTransaction(suite.db, (tx) =>
    businessDayClockConflicts(tx, before, candidate("03:00"), E),
  );
  expect(
    result.conflicts.map((c) => [c.departmentId, c.weekday, `${c.startsAt}-${c.endsAt}`, c.reason]),
  ).toEqual([
    [v.departmentId, 3, "13:00-16:00", "overlap"],
    [v.departmentId, 3, "15:00-17:00", "overlap"],
  ]);
});

it("lists a department's zones in their display order, after its department-wide hours", async () => {
  const v = await fixture([range("22:00", "04:30")]);
  const result = await withTransaction(suite.db, async (tx) => {
    // Display order runs against the names and the ids, and 10 sorts before 2 as text.
    const zones = [
      { id: "a0000000-0000-4000-8000-000000000001", name: "Alpha", displayOrder: 10 },
      { id: "b0000000-0000-4000-8000-000000000001", name: "Beta", displayOrder: 2 },
      { id: "c0000000-0000-4000-8000-000000000001", name: "Gamma", displayOrder: -1 },
    ];
    for (const zone of zones) {
      await seedZone(tx, { ...zone, departmentId: v.departmentId });
      await tx.insert(openingHours).values({
        zoneId: zone.id,
        seasonId: v.seasonId,
        weekday: 3,
        kind: "closed",
        startsAt: "22:00:00",
        endsAt: "04:30:00",
      });
    }
    return businessDayClockConflicts(tx, before, candidate("03:00"), E);
  });
  expect(result.conflicts.map((c) => c.zoneName ?? "department")).toEqual([
    "department",
    "Gamma",
    "Beta",
    "Alpha",
  ]);
});

it("lists a day's equal ranges with no period first, then by period name", async () => {
  const v = await fixture([]);
  const result = await withTransaction(suite.db, async (tx) => {
    // Sorts after any random id, so only the name can put Brunch ahead of Service.
    const brunchId = "ffffffff-ffff-4fff-bfff-ffffffffffff";
    const [menu] = await tx
      .select({ id: menuPeriods.menuId })
      .from(menuPeriods)
      .where(eq(menuPeriods.id, v.periodId));
    await tx
      .insert(menuPeriods)
      .values({ id: brunchId, departmentId: v.departmentId, menuId: menu!.id, name: "Brunch" });
    const specialDayId = randomUUID(),
      specialDayDateId = randomUUID();
    await tx.insert(specialDays).values({ id: specialDayId, name: "Fiesta", repeatsYearly: false });
    await tx
      .insert(specialDayDates)
      .values({ id: specialDayDateId, specialDayId, date: "2026-11-20", closedAllDay: false });
    // Inserted, and given ids, in the reverse of the listed order.
    const rows = [
      { id: "a0000000-0000-4000-8000-000000000001", periodId: v.periodId },
      { id: "b0000000-0000-4000-8000-000000000001", periodId: brunchId },
      { id: "c0000000-0000-4000-8000-000000000001", periodId: null },
    ];
    for (const row of rows)
      await tx.insert(openingHours).values({
        ...row,
        kind: row.periodId === null ? "closed" : "period",
        specialDayDateId,
        departmentId: v.departmentId,
        startsAt: "22:00:00",
        endsAt: "04:30:00",
      });
    return businessDayClockConflicts(tx, before, candidate("03:00"), E);
  });
  expect(result.conflicts.map((c) => [c.periodName ?? "closed", c.rangeIndex])).toEqual([
    ["closed", 0],
    ["Brunch", 1],
    ["Service", 2],
  ]);
});

it("counts a range painted in every season once, so a capped list still names every department", async () => {
  const v = await fixture([]);
  const result = await withTransaction(suite.db, async (tx) => {
    await tx.insert(seasons).values(
      [
        ["Spring", "03-01"],
        ["Summer", "06-01"],
        ["Autumn", "09-01"],
      ].map(([name, startsOn]) => ({
        name: name!,
        startsOn: startsOn!,
      })),
    );
    const secondId = randomUUID(),
      secondPeriodId = randomUUID(),
      menuId = randomUUID();
    await tx.insert(departments).values({
      id: secondId,
      name: "Bar",
      tradingName: "Bar",
    });
    await tx.insert(menus).values({ id: menuId, name: "Bar menu" });
    await tx
      .insert(menuPeriods)
      .values({ id: secondPeriodId, departmentId: secondId, menuId, name: "Bar" });
    for (const [departmentId, periodId] of [
      [v.departmentId, v.periodId],
      [secondId, secondPeriodId],
    ])
      await replaceMenuWeek(
        tx,
        departmentId!,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: [{ periodId, ...range("22:00", "04:30") }],
        })),
        at,
        1,
      );
    return {
      secondId,
      conflicts: await businessDayClockConflicts(tx, before, candidate("03:00"), E),
    };
  });
  expect(result.conflicts.conflictCount).toBe(14);
  expect(result.conflicts.unlistedCount).toBe(0);
  expect(new Set(result.conflicts.conflicts.map((c) => c.departmentId))).toEqual(
    new Set([v.departmentId, result.secondId]),
  );
  expect(result.conflicts.conflicts).toHaveLength(56);
});

describe("clock compatibility reads special-day paint", () => {
  async function specialDay(
    v: Awaited<ReturnType<typeof fixture>>,
    date: string,
    ranges: { periodId: string | null; startsAt: string; endsAt: string }[],
  ) {
    return withTransaction(suite.db, (tx) => paintedDay(tx, v, { name: "Fiesta", date, ranges }));
  }
  const conflicts = (time: string) =>
    withTransaction(suite.db, (tx) => businessDayClockConflicts(tx, before, candidate(time), E));

  it("reports a painted range the new changeover cuts through, naming the special day", async () => {
    const v = await fixture([]);
    const specialDayId = await specialDay(v, "2026-11-20", [
      { periodId: v.periodId, startsAt: "22:00", endsAt: "04:30" },
    ]);
    expect(await conflicts("03:00")).toEqual({
      conflictCount: 1,
      unlistedCount: 0,
      conflicts: [
        {
          departmentId: v.departmentId,
          departmentName: "Service",
          periodName: "Service",
          specialDayId,
          specialDayName: "Fiesta",
          date: "2026-11-20",
          periodId: v.periodId,
          startsAt: "22:00",
          endsAt: "04:30",
          rangeIndex: 0,
          reason: "range",
        },
      ],
    });
    expect(await conflicts("07:00")).toEqual({ conflictCount: 0, unlistedCount: 0, conflicts: [] });
  });

  it("reports a Closed painted range the new changeover cuts through, with no period", async () => {
    const v = await fixture([]);
    const specialDayId = await specialDay(v, "2026-11-20", [
      { periodId: null, startsAt: "22:00", endsAt: "04:30" },
    ]);
    expect((await conflicts("03:00")).conflicts).toEqual([
      {
        departmentId: v.departmentId,
        departmentName: "Service",
        specialDayId,
        specialDayName: "Fiesta",
        date: "2026-11-20",
        startsAt: "22:00",
        endsAt: "04:30",
        rangeIndex: 0,
        reason: "range",
      },
    ]);
  });

  it("reports a zone's painted range the new changeover cuts through", async () => {
    const v = await fixture([], { zone: true });
    const specialDayId = await specialDay(v, "2026-11-20", []);
    await withTransaction(suite.db, async (tx) => {
      const [date] = await tx
        .select({ id: specialDayDates.id })
        .from(specialDayDates)
        .where(eq(specialDayDates.specialDayId, specialDayId));
      await tx.insert(openingHours).values({
        zoneId: v.zoneId!,
        specialDayDateId: date!.id,
        kind: "closed",
        startsAt: "22:00:00",
        endsAt: "04:30:00",
      });
    });
    expect((await conflicts("03:00")).conflicts).toEqual([
      {
        departmentId: v.departmentId,
        departmentName: "Service",
        zoneId: v.zoneId,
        zoneName: "Zone",
        specialDayId,
        specialDayName: "Fiesta",
        date: "2026-11-20",
        startsAt: "22:00",
        endsAt: "04:30",
        rangeIndex: 0,
        reason: "range",
      },
    ]);
  });

  it("ignores a one-off special day before the change", async () => {
    const v = await fixture([]);
    await specialDay(v, "2026-10-20", [
      { periodId: v.periodId, startsAt: "22:00", endsAt: "04:30" },
    ]);
    expect(await conflicts("03:00")).toEqual({ conflictCount: 0, unlistedCount: 0, conflicts: [] });
  });

  it("reads the special days' dates", async () => {
    const v = await fixture([], { zone: true });
    await specialDay(v, "2026-11-20", [
      { periodId: v.periodId, startsAt: "22:00", endsAt: "04:30" },
    ]);
    const statements = await withTransaction(suite.db, async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const prepared = vi.spyOn(session, "prepareQuery");
      try {
        await businessDayClockConflicts(tx, before, candidate("03:00"), E);
        return prepared.mock.calls.map(([query]) => (query as unknown as { sql: string }).sql);
      } finally {
        prepared.mockRestore();
      }
    });
    expect(statements.filter((text) => text.includes('"special_day_dates"'))).not.toEqual([]);
  });
});

/** Four seasons, three departments and two sets of `count` yearly special days. */
async function busyCalendar(count: number, run = 0) {
  const fixed = (kind: number, n: number) =>
    `00000000-0000-4${String(run).padStart(3, "0")}-8${String(kind).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
  return withTransaction(suite.db, async (tx) => {
    await seedVenueSettings(tx, {});
    await seedBusinessDay(tx, { timeZone: before.timeZone, dayCutover: "05:00:00" });
    const seasonIds = ["03-01", "06-01", "09-01", "12-01"].map((startsOn, i) => ({
      id: fixed(1, i),
      startsOn,
      name: `Season ${i}`,
    }));
    for (const season of seasonIds) await tx.insert(seasons).values({ ...season });
    const menuId = randomUUID();
    await tx.insert(menus).values({ id: menuId, name: "Menu" });
    const departmentsMade: { id: string; lunch: string; dinner: string }[] = [];
    for (let d = 0; d < 3; d++) {
      const id = fixed(2, d);
      await tx.insert(departments).values({
        id,
        name: `Department ${d}`,
        tradingName: `Department ${d}`,
      });
      const lunch = fixed(3, d * 2),
        dinner = fixed(3, d * 2 + 1);
      await tx.insert(menuPeriods).values([
        { id: lunch, departmentId: id, menuId, name: `Lunch ${d}` },
        { id: dinner, departmentId: id, menuId, name: `Dinner ${d}` },
      ]);
      departmentsMade.push({ id, lunch, dinner });
      for (const season of seasonIds)
        for (let weekday = 0; weekday < 7; weekday++) {
          await tx.insert(openingHours).values([
            {
              kind: "period",
              seasonId: season.id,
              weekday,
              departmentId: id,
              periodId: lunch,
              startsAt: "12:00:00",
              endsAt: "15:00:00",
            },
            {
              kind: "period",
              seasonId: season.id,
              weekday,
              departmentId: id,
              periodId: dinner,
              startsAt: weekday === 6 ? "21:00:00" : "20:00:00",
              endsAt: weekday === 6 ? "03:30:00" : "23:30:00",
            },
          ]);
        }
    }
    const date = (month: number, day: number) =>
      `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    for (let i = 0; i < count; i++) {
      const namedId = fixed(4, i),
        namedDateId = fixed(8, i);
      await tx.insert(specialDays).values({ id: namedId, name: `Named ${i}`, repeatsYearly: true });
      await tx.insert(specialDayDates).values({
        id: namedDateId,
        specialDayId: namedId,
        date: date((i % 12) + 1, 2 + (i % 14)),
        closedAllDay: i % 5 === 4,
      });
      await tx.insert(openingHours).values({
        kind: "period",
        specialDayDateId: namedDateId,
        departmentId: departmentsMade[0]!.id,
        periodId: departmentsMade[0]!.lunch,
        startsAt: "05:15:00",
        endsAt: "09:00:00",
      });
      const specialDayId = fixed(5, i),
        dateId = fixed(6, i);
      await tx
        .insert(specialDays)
        .values({ id: specialDayId, name: `Special ${i}`, repeatsYearly: true });
      await tx.insert(specialDayDates).values({
        id: dateId,
        specialDayId,
        date: date((i % 12) + 1, 1 + (i % 14)),
        closedAllDay: i % 7 === 6,
      });
      for (const department of departmentsMade) {
        await tx.insert(openingHours).values([
          {
            kind: "period",
            specialDayDateId: dateId,
            departmentId: department.id,
            periodId: department.dinner,
            startsAt: "20:00:00",
            endsAt: "03:30:00",
          },
          ...(i % 3 === 0
            ? [
                {
                  kind: "closed" as const,
                  specialDayDateId: dateId,
                  departmentId: department.id,
                  periodId: null,
                  startsAt: "12:00:00",
                  endsAt: "15:00:00",
                },
              ]
            : []),
        ]);
      }
    }
    return {};
  });
}

it("lists the same conflicts for many yearly special days", async () => {
  await busyCalendar(50);
  const result = await withTransaction(suite.db, (tx) =>
    businessDayClockConflicts(tx, before, candidate("03:30"), E),
  );
  const lines = result.conflicts.map((c) =>
    [
      c.departmentName,
      c.specialDayName ?? c.seasonName,
      c.date ?? c.weekday,
      c.periodName ?? "Closed",
      `${c.startsAt}-${c.endsAt}`,
      c.rangeIndex,
      c.reason,
    ].join(" | "),
  );
  expect(result.conflictCount).toBe(153);
  expect(result.unlistedCount).toBe(133);
  expect(lines).toEqual([
    "Department 0 | Season 0 | 6 | Dinner 0 | 21:00-03:30 | 1 | transition_strip",
    "Department 0 | Season 1 | 6 | Dinner 0 | 21:00-03:30 | 1 | transition_strip",
    "Department 0 | Season 2 | 6 | Dinner 0 | 21:00-03:30 | 1 | transition_strip",
    "Department 0 | Season 3 | 6 | Dinner 0 | 21:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 0 | 2026-01-01 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 48 | 2026-01-07 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 36 | 2026-01-09 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 24 | 2026-01-11 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 12 | 2026-01-13 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 1 | 2026-02-02 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 49 | 2026-02-08 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 37 | 2026-02-10 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 25 | 2026-02-12 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 13 | 2026-02-14 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 14 | 2026-03-01 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 2 | 2026-03-03 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 38 | 2026-03-11 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 26 | 2026-03-13 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
    "Department 0 | Special 15 | 2026-04-02 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 3 | 2026-04-04 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 39 | 2026-04-12 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 27 | 2026-04-14 | Dinner 0 | 20:00-03:30 | 1 | transition_strip",
    "Department 0 | Special 28 | 2026-05-01 | Dinner 0 | 20:00-03:30 | 0 | transition_strip",
  ]);
});

describe("a week of whole days when the day's start moves", () => {
  const everyDay = [0, 1, 2, 3, 4, 5, 6];
  async function openAllWeek(...painted: Parameters<typeof fixture>) {
    const v = await fixture(...painted);
    await withTransaction(suite.db, (tx) =>
      replaceMenuWeek(
        tx,
        v.departmentId,
        everyDay.map((weekday) => ({
          weekday,
          slots: [{ periodId: v.periodId, ...range("05:00", "05:00") }],
        })),
        at,
        1,
      ),
    );
    const move = async (effectiveBusinessDay: string, dayCutover: string) =>
      withTransaction(suite.db, async (tx) => {
        const clock = await readVenueClock(tx);
        const change = { effectiveBusinessDay, dayCutover };
        await assertBusinessDayClockChange(
          tx,
          clock,
          { ...clock, cutoverChanges: [...clock.cutoverChanges, change] },
          effectiveBusinessDay,
        );
        await tx
          .insert(dayCutoverChanges)
          .values({ effectiveBusinessDay, dayCutover: `${dayCutover}:00` });
      });
    const service = (instant: Date | string) =>
      withTransaction(suite.db, (tx) =>
        resolveDepartmentService(tx, v.departmentId, new Date(instant)),
      );
    return { v, move, service };
  }

  it("stays open with one menu at every half hour as the start moves later, then earlier", async () => {
    const { move, service } = await openAllWeek([]);
    await move(E, "07:00");
    await move("2026-11-06", "03:00");
    const shut: string[] = [];
    for (
      let instant = Date.parse("2026-11-03T12:15:00Z");
      instant < Date.parse("2026-11-07T12:00:00Z");
      instant += 30 * 60_000
    ) {
      const { open, orderableMenuIds, endedMenus } = await service(new Date(instant));
      if (!open || orderableMenuIds.length !== 1 || endedMenus.length > 0)
        shut.push(new Date(instant).toISOString());
    }
    expect(shut).toEqual([]);
  });

  it("keeps the rest of the day open around a special day's closed hours, and a whole-day closure closed", async () => {
    const { v, move, service } = await openAllWeek([]);
    const close = (date: string, startsAt: string, endsAt: string) =>
      withTransaction(suite.db, (tx) =>
        paintedDay(tx, v, { name: date, date, ranges: [{ periodId: null, startsAt, endsAt }] }),
      );
    await close("2026-11-10", "14:00", "16:00");
    await close("2026-11-11", "05:00", "05:00");
    await move(E, "07:00");
    const open = async (instant: string) => (await service(instant)).open;
    expect(await open("2026-11-10T12:00:00Z")).toBe(true);
    expect(await open("2026-11-10T14:00:00Z")).toBe(false);
    expect(await open("2026-11-10T20:00:00Z")).toBe(true);
    expect(await open("2026-11-11T12:00:00Z")).toBe(false);
  });

  it("keeps a zone closed from the new start to the next on a special day it is closed for throughout", async () => {
    const { v, move } = await openAllWeek([range("05:00", "05:00")], {
      zone: true,
      date: "2026-11-07",
    });
    await move(E, "07:00");
    const closed = (time: string) =>
      withTransaction(
        suite.db,
        async (tx) =>
          (await readZoneClosingStates(tx, [v.zoneId!], new Date(time))).get(v.zoneId!)?.closed,
      );
    expect(await closed("2026-11-07T05:59:59Z")).toBe(false);
    expect(await closed("2026-11-07T06:00:00Z")).toBe(true);
    expect(await closed("2026-11-08T05:59:59Z")).toBe(true);
    expect(await closed("2026-11-08T06:00:00Z")).toBe(false);
  });
});
