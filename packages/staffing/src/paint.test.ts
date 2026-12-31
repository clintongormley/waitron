import { dayCutoverChanges, staffRoles } from "@waitron/db";
import { seedBusinessDay, seedZone } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { addProductToMenu, createMenu, createCategory, createProduct } from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  floorZones,
  menus,
  kitchenStations,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  configureZone,
  updateMenuPeriod,
  setRoutingCell,
  openingHours,
  departments,
  menuPeriods,
  seasons,
  specialDayDates,
  specialDays,
} from "@waitron/venue-service";
import { WORKFORCE_MIGRATIONS, staffingBlocks, staffingDays } from "@waitron/workforce";
import { AppError } from "@waitron/shared";
import { seedVenueWithStaff } from "../test/seed.js";
import {
  listStaffingAreas,
  readSeasonStaffing,
  readSpecialDayStaffing,
  resolveStaffing,
  saveSeasonStaffing,
  saveSpecialDayStaffing,
} from "./paint.js";
import { slotsForDay, type ShiftWork, type AreaRef, type StaffingBlock } from "./slots.js";
import { readRotaWeek } from "./rota.js";
import { updateStaffRole } from "./staff-roles.js";

describe("work inside a painted shift", () => {
  const lunch = { startsAt: "12:00", endsAt: "16:00" };
  const dinner = { startsAt: "19:00", endsAt: "23:30" };
  const places = (services: (typeof lunch)[], work: ShiftWork = {}) =>
    slotsForDay(
      "2026-08-14",
      { kind: "station", id: "bar" },
      [
        {
          staffRoleId: "cook",
          headcount: 2,
          startsAt: "11:30",
          endsAt: "01:00",
          setupNote: "Heat oven",
          cleanupNote: "Wash pans",
          ...work,
        },
      ],
      "06:00",
      services,
    );

  it("uses first opening and final orders for both cooks, following changes", () => {
    const work = {
      setupMinutes: 30,
      cleanupMinutes: 90,
      setupNote: "Heat oven",
      cleanupNote: "Wash pans",
    };
    expect(places([dinner, lunch])).toMatchObject([work, work]);
    expect(places([lunch, { ...dinner, endsAt: "00:30" }])[0]).toMatchObject({
      cleanupMinutes: 30,
    });
    expect(places([])[0]).toMatchObject({ setupMinutes: 0, cleanupMinutes: 0 });
  });

  it("keeps only the cleanup before a new changeover", () => {
    const [slot] = slotsForDay(
      "2026-08-14",
      { kind: "station", id: "bar" },
      [
        {
          staffRoleId: "cook",
          headcount: 1,
          startsAt: "22:00",
          endsAt: "07:00",
          cleanupMinutes: 90,
        },
      ],
      "06:00",
    );
    expect(slot?.cleanupMinutes).toBe(30);
  });

  it("keeps service that runs past a new changeover inside the closing shift", () => {
    expect(places([{ startsAt: "18:00", endsAt: "06:30" }])[0]).toMatchObject({
      setupMinutes: 390,
      cleanupMinutes: 0,
    });
  });

  it("honours explicit lengths including zero and leaves only free time for inheritance", () => {
    expect(places([lunch], { setupMinutes: 0, cleanupMinutes: 60 })[0]).toMatchObject({
      setupMinutes: 0,
      cleanupMinutes: 60,
    });
    expect(places([dinner], { cleanupMinutes: 600 })[0]).toMatchObject({
      setupMinutes: 210,
      cleanupMinutes: 600,
    });
  });
});

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);

async function refusal(work: Promise<unknown>): Promise<{ code: string; params: unknown }> {
  const error = await work.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  const { code, params } = error as AppError;
  return { code, params };
}

/** The seeded venue, with two staff roles, a second station and a special day of two dates. */
async function venue() {
  const v = await seedVenueWithStaff(suite.db);
  return inTx(async (tx) => {
    const [waiter] = await tx
      .insert(staffRoles)
      .values({ name: "Waiter" })
      .returning({ id: staffRoles.id });
    const [cook] = await tx
      .insert(staffRoles)
      .values({ name: "Cook" })
      .returning({ id: staffRoles.id });
    const [pass] = await tx
      .insert(kitchenStations)
      .values({ name: "Pass" })
      .returning({ id: kitchenStations.id });
    const [special] = await tx
      .insert(specialDays)
      .values({ name: "Fiesta" })
      .returning({ id: specialDays.id });
    const dates = await tx
      .insert(specialDayDates)
      .values([
        { specialDayId: special!.id, date: "2026-08-15" },
        { specialDayId: special!.id, date: "2026-08-14" },
      ])
      .returning({ id: specialDayDates.id, date: specialDayDates.date });
    return {
      ...v,
      waiter: waiter!.id,
      cook: cook!.id,
      passId: pass!.id,
      specialDayId: special!.id,
      aug14: dates.find((d) => d.date === "2026-08-14")!.id,
      aug15: dates.find((d) => d.date === "2026-08-15")!.id,
    };
  });
}

type Venue = Awaited<ReturnType<typeof venue>>;
const dept = (v: Venue): AreaRef => ({ kind: "department", id: v.departmentId });
const grill = (v: Venue): AreaRef => ({ kind: "station", id: v.stationId });
const block = (staffRoleId: string, over: Partial<StaffingBlock> = {}): StaffingBlock => ({
  staffRoleId,
  headcount: 2,
  startsAt: "12:00",
  endsAt: "16:00",
  ...over,
});
const emptyWeek = () => ({ 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] });

async function switchOff(area: AreaRef, active: boolean) {
  await inTx(async (tx) => {
    if (area.kind === "department")
      await tx.update(departments).set({ active }).where(eq(departments.id, area.id));
    else await tx.update(kitchenStations).set({ active }).where(eq(kitchenStations.id, area.id));
  });
}

describe("listStaffingAreas", () => {
  it("A725 lists active departments, then active stations by name", async () => {
    const v = await venue();
    await suite.db
      .update(kitchenStations)
      .set({ name: "Ásador" })
      .where(eq(kitchenStations.id, v.stationId));
    await suite.db
      .update(kitchenStations)
      .set({ name: "barra" })
      .where(eq(kitchenStations.id, v.passId));
    expect(await inTx((tx) => listStaffingAreas(tx))).toEqual([
      { area: dept(v), name: "Dining room" },
      { area: grill(v), name: "Ásador" },
      { area: { kind: "station", id: v.passId }, name: "barra" },
    ]);
  });
});

describe("season staffing", () => {
  it("anchors the season to the shown month across a pending start change and New Year", async () => {
    const v = await venue();
    await inTx(async (tx) => {
      await seedBusinessDay(tx, { dayCutover: "04:00:00" });
      await tx.insert(dayCutoverChanges).values([
        { effectiveBusinessDay: "2026-12-01", dayCutover: "02:00:00" },
        { effectiveBusinessDay: "2027-04-01", dayCutover: "05:00:00" },
      ]);
      await tx.insert(seasons).values({ name: "Spring", startsOn: "03-01" });
      const menuId = randomUUID();
      await tx.insert(menus).values({ id: menuId, name: "Early service" });
      const [period] = await tx
        .insert(menuPeriods)
        .values({ departmentId: v.departmentId, menuId, name: "Early" })
        .returning();
      await tx.insert(openingHours).values(
        ["03:00:00", "05:00:00"].map((startsAt) => ({
          kind: "period" as const,
          departmentId: v.departmentId,
          periodId: period!.id,
          seasonId: v.seasonId,
          weekday: 2,
          startsAt,
          endsAt: startsAt.replace(":00:00", ":30:00"),
        })),
      );
      await tx.update(seasons).set({ startsOn: "11-01" }).where(eq(seasons.id, v.seasonId));
    });
    const read = (month: string) => inTx((tx) => readSeasonStaffing(tx, v.seasonId, month));
    expect((await read("2026-11")).cutover).toBe("04:00");
    expect((await read("2026-12")).cutover).toBe("02:00");
    expect((await read("2027-01")).cutover).toBe("02:00");
    expect((await read("2027-01")).weekdayCutovers[2]).toEqual(["04:00", "02:00"]);
    expect(
      (await read("2026-12")).guides[`department:${v.departmentId}`]![2]!.map((g) => g.startsAt),
    ).toEqual(["03:00", "05:00"]);
    expect((await read("2026-11")).cutoverChanges).toEqual([
      { effectiveBusinessDay: "2026-12-01", dayCutover: "02:00" },
    ]);
  });

  it("reads back a saved week for a department and a station", async () => {
    const v = await venue();
    const late = block(v.cook, {
      headcount: 1,
      startsAt: "20:00",
      endsAt: "02:00",
      setupNote: "Set tables",
      cleanupMinutes: 45,
      cleanupNote: "Fold chairs",
    });
    const early = block(v.waiter, { startsAt: "07:00", endsAt: "11:30", setupMinutes: 0 });
    await inTx((tx) =>
      saveSeasonStaffing(tx, v.seasonId, [
        { area: dept(v), weekday: 5, blocks: [late, early] },
        { area: grill(v), weekday: 0, blocks: [block(v.cook)] },
      ]),
    );
    const read = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
    expect(read.areas).toEqual([
      { area: dept(v), name: "Dining room", weekdays: { ...emptyWeek(), 5: [early, late] } },
      { area: grill(v), name: "Grill", weekdays: { ...emptyWeek(), 0: [block(v.cook)] } },
      { area: { kind: "station", id: v.passId }, name: "Pass", weekdays: emptyWeek() },
    ]);
  });

  it("stores times as HH:MM:00 and leaves unspecified lengths inherited", async () => {
    const v = await venue();
    await inTx((tx) =>
      saveSeasonStaffing(tx, v.seasonId, [
        { area: dept(v), weekday: 1, blocks: [block(v.waiter, { endsAt: "16:45" })] },
      ]),
    );
    const rows = await inTx((tx) =>
      tx
        .select({
          startsAt: staffingBlocks.startsAt,
          endsAt: staffingBlocks.endsAt,
          setupMinutes: staffingBlocks.setupMinutes,
          cleanupMinutes: staffingBlocks.cleanupMinutes,
        })
        .from(staffingBlocks)
        .innerJoin(staffingDays, eq(staffingDays.id, staffingBlocks.dayId))
        .where(eq(staffingDays.departmentId, v.departmentId)),
    );
    expect(rows).toEqual([
      { startsAt: "12:00:00", endsAt: "16:45:00", setupMinutes: null, cleanupMinutes: null },
    ]);
  });

  it("replaces a weekday's blocks and deletes its row when saved empty", async () => {
    const v = await venue();
    const save = (blocks: StaffingBlock[]) =>
      inTx((tx) => saveSeasonStaffing(tx, v.seasonId, [{ area: dept(v), weekday: 2, blocks }]));
    await save([block(v.waiter), block(v.cook)]);
    await save([block(v.cook, { headcount: 3 })]);
    expect(
      (await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"))).areas[0]!.weekdays[2],
    ).toEqual([block(v.cook, { headcount: 3 })]);
    const days = () =>
      inTx((tx) =>
        tx.select().from(staffingDays).where(eq(staffingDays.departmentId, v.departmentId)),
      );
    const [painted] = await days();
    expect(
      await inTx((tx) =>
        tx.select().from(staffingBlocks).where(eq(staffingBlocks.dayId, painted!.id)),
      ),
    ).toHaveLength(1);
    await save([]);
    expect(await days()).toEqual([]);
    expect(
      await inTx((tx) =>
        tx.select().from(staffingBlocks).where(eq(staffingBlocks.dayId, painted!.id)),
      ),
    ).toEqual([]);
  });

  it("refuses stale season and special-day saves for places outside a role's scope", async () => {
    const v = await venue();
    const input = { name: "Waiter", colour: "grey" as const, worksIn: [dept(v)] };
    await inTx((tx) => updateStaffRole(tx, v.waiter, input, { personId: null }));
    const blocks = [block(v.waiter)];
    await inTx((tx) => saveSeasonStaffing(tx, v.seasonId, [{ area: dept(v), weekday: 1, blocks }]));
    for (const save of [
      (tx: Transaction) =>
        saveSeasonStaffing(tx, v.seasonId, [{ area: grill(v), weekday: 1, blocks }]),
      (tx: Transaction) =>
        saveSpecialDayStaffing(tx, v.specialDayId, [{ area: grill(v), dateId: v.aug15, blocks }]),
    ]) {
      await expect(inTx(save)).rejects.toMatchObject({
        code: "staffing.invalid",
        params: { field: "edits.0.blocks.0.staffRoleId" },
      });
    }
  });

  it("refuses a hidden role when painting", async () => {
    const v = await venue();
    await inTx((tx) =>
      tx
        .update(staffRoles)
        .set({ hiddenAt: "2026-11-12T12:00:00Z" })
        .where(eq(staffRoles.id, v.waiter)),
    );
    await expect(
      inTx((tx) =>
        saveSeasonStaffing(tx, v.seasonId, [
          { area: dept(v), weekday: 1, blocks: [block(v.waiter)] },
        ]),
      ),
    ).rejects.toMatchObject({ code: "staff_role.not_found", params: { staffRoleId: v.waiter } });
  });

  it("refuses an unknown season, an unknown staff role and an unknown area", async () => {
    const v = await venue();
    const ghostSeason = randomUUID();
    expect(await refusal(inTx((tx) => readSeasonStaffing(tx, ghostSeason, "2026-06")))).toEqual({
      code: "season.not_found",
      params: { seasonId: ghostSeason },
    });
    expect(await refusal(inTx((tx) => saveSeasonStaffing(tx, ghostSeason, [])))).toEqual({
      code: "season.not_found",
      params: { seasonId: ghostSeason },
    });
    const ghostRole = randomUUID();
    expect(
      await refusal(
        inTx((tx) =>
          saveSeasonStaffing(tx, v.seasonId, [
            { area: dept(v), weekday: 1, blocks: [block(v.waiter), block(ghostRole)] },
          ]),
        ),
      ),
    ).toEqual({ code: "staff_role.not_found", params: { staffRoleId: ghostRole } });
    const unknown: AreaRef = { kind: "station", id: randomUUID() };
    expect(
      await refusal(
        inTx((tx) =>
          saveSeasonStaffing(tx, v.seasonId, [
            { area: unknown, weekday: 1, blocks: [block(v.waiter)] },
          ]),
        ),
      ),
    ).toEqual({ code: "staffing_area.not_found", params: { area: `station:${unknown.id}` } });
    expect(
      await inTx((tx) =>
        tx.select().from(staffingDays).where(eq(staffingDays.seasonId, v.seasonId)),
      ),
    ).toEqual([]);
  });

  it("guides each active department with its painted hours per weekday, and a station with none", async () => {
    const v = await venue();
    const [closed] = await inTx((tx) =>
      tx
        .insert(departments)
        .values({ name: "Terrace", tradingName: "Terrace" })
        .returning({ id: departments.id }),
    );
    const periodIds = new Map<string, string>();
    await inTx(async (tx) => {
      const menuId = randomUUID();
      await tx.insert(menus).values({ id: menuId, name: "Guide menu" });
      for (const [departmentId, weekday, startsAt, endsAt] of [
        [v.departmentId, 3, "19:00:00", "23:30:00"],
        [closed!.id, 3, "10:00:00", "12:00:00"],
      ] as const) {
        const [period] = await tx
          .insert(menuPeriods)
          .values({ departmentId, menuId, name: "Service" })
          .returning({ id: menuPeriods.id });
        periodIds.set(departmentId, period!.id);
        await tx.insert(openingHours).values({
          kind: "period",
          seasonId: v.seasonId,
          weekday,
          departmentId,
          periodId: period!.id,
          startsAt,
          endsAt,
        });
      }
    });
    await switchOff({ kind: "department", id: closed!.id }, false);
    const { guides } = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
    expect(guides).toEqual({
      [`department:${v.departmentId}`]: {
        ...emptyWeek(),
        3: [
          {
            ...serviceGuide(v, periodIds.get(v.departmentId)!),
            startsAt: "19:00",
            endsAt: "23:30",
          },
        ],
      },
      [`station:${v.passId}`]: emptyWeek(),
      [`station:${v.stationId}`]: emptyWeek(),
    });
  });

  it("carries the venue's changeover and every season, by start", async () => {
    const v = await venue();
    const [winter] = await inTx(async (tx) => {
      await seedBusinessDay(tx, { dayCutover: "03:00:00" });
      return tx
        .insert(seasons)
        .values({ name: "Winter", startsOn: "01-15", colour: "blue" })
        .returning({ id: seasons.id });
    });
    const read = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
    expect(read.cutover).toBe("03:00");
    expect(read.seasons).toEqual([
      { id: winter!.id, name: "Winter", startsOn: "01-15", colour: "blue" },
      { id: v.seasonId, name: "Summer", startsOn: "06-01", colour: "grey" },
    ]);
    expect((await inTx((tx) => readSeasonStaffing(tx, winter!.id, "2026-06"))).seasons).toEqual(
      read.seasons,
    );
  });
});

describe("special-day staffing", () => {
  it("reads inherited paint from each date's season and weekday, even behind an empty override", async () => {
    const v = await venue();
    const friday = block(v.waiter, { startsAt: "11:00" });
    const saturday = block(v.cook, { headcount: 3 });
    await inTx(async (tx) => {
      const [autumn] = await tx
        .insert(seasons)
        .values({ name: "Autumn", startsOn: "08-15", colour: "blue" })
        .returning({ id: seasons.id });
      await saveSeasonStaffing(tx, v.seasonId, [
        { area: dept(v), weekday: 5, blocks: [friday] },
        { area: dept(v), weekday: 6, blocks: [block(v.waiter)] },
      ]);
      await saveSeasonStaffing(tx, autumn!.id, [{ area: dept(v), weekday: 6, blocks: [saturday] }]);
      await saveSpecialDayStaffing(tx, v.specialDayId, [
        { area: dept(v), dateId: v.aug15, blocks: [] },
      ]);
    });
    const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
    expect(read.areas.find(({ area }) => area.id === v.departmentId)?.dates).toEqual([
      { dateId: v.aug14, date: "2026-08-14", blocks: null, seasonBlocks: [friday] },
      { dateId: v.aug15, date: "2026-08-15", blocks: [], seasonBlocks: [saturday] },
    ]);
  });

  it("reads every date of the special day, null where it follows the season", async () => {
    const v = await venue();
    await inTx((tx) =>
      saveSpecialDayStaffing(tx, v.specialDayId, [
        { area: dept(v), dateId: v.aug15, blocks: [block(v.waiter)] },
        { area: grill(v), dateId: v.aug14, blocks: [] },
      ]),
    );
    const noGuide = { [v.aug14]: [], [v.aug15]: [] };
    expect(await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId))).toEqual({
      cutover: "06:00",
      name: "Fiesta",
      dates: [
        { dateId: v.aug14, date: "2026-08-14", cutover: "06:00" },
        { dateId: v.aug15, date: "2026-08-15", cutover: "06:00" },
      ],
      guides: {
        [`department:${v.departmentId}`]: noGuide,
        [`station:${v.passId}`]: noGuide,
        [`station:${v.stationId}`]: noGuide,
      },
      areas: [
        {
          area: dept(v),
          name: "Dining room",
          dates: [
            { dateId: v.aug14, date: "2026-08-14", blocks: null, seasonBlocks: [] },
            { dateId: v.aug15, date: "2026-08-15", blocks: [block(v.waiter)], seasonBlocks: [] },
          ],
        },
        {
          area: grill(v),
          name: "Grill",
          dates: [
            { dateId: v.aug14, date: "2026-08-14", blocks: [], seasonBlocks: [] },
            { dateId: v.aug15, date: "2026-08-15", blocks: null, seasonBlocks: [] },
          ],
        },
        {
          area: { kind: "station", id: v.passId },
          name: "Pass",
          dates: [
            { dateId: v.aug14, date: "2026-08-14", blocks: null, seasonBlocks: [] },
            { dateId: v.aug15, date: "2026-08-15", blocks: null, seasonBlocks: [] },
          ],
        },
      ],
    });
  });

  it("lists the special day's dates when the venue has no departments or prep stations", async () => {
    const v = await venue();
    for (const area of [dept(v), grill(v), { kind: "station" as const, id: v.passId }])
      await switchOff(area, false);
    const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
    expect(read.areas).toEqual([]);
    expect(read.dates).toEqual([
      { dateId: v.aug14, date: "2026-08-14", cutover: "06:00" },
      { dateId: v.aug15, date: "2026-08-15", cutover: "06:00" },
    ]);
  });

  it("guides each department per date with its hours that day, none on a date closed all day", async () => {
    const v = await venue();
    const periodId = await inTx(async (tx) => {
      const menuId = randomUUID();
      await tx.insert(menus).values({ id: menuId, name: "Menu" });
      const [period] = await tx
        .insert(menuPeriods)
        .values({ departmentId: v.departmentId, menuId, name: "Service" })
        .returning({ id: menuPeriods.id });
      const paint = async (
        values: Pick<
          typeof openingHours.$inferInsert,
          "departmentId" | "seasonId" | "weekday" | "specialDayDateId"
        >,
        ranges: [periodId: string | null, startsAt: string, endsAt: string][],
      ) => {
        for (const [periodId, startsAt, endsAt] of ranges)
          await tx.insert(openingHours).values({
            ...values,
            kind: periodId === null ? "closed" : "period",
            periodId,
            startsAt,
            endsAt,
          });
      };
      // 2026-08-14 is a Friday (5) and 2026-08-15 a Saturday (6).
      await paint({ departmentId: v.departmentId, seasonId: v.seasonId, weekday: 5 }, [
        [period!.id, "19:00:00", "23:30:00"],
      ]);
      await paint({ departmentId: v.departmentId, seasonId: v.seasonId, weekday: 6 }, [
        [period!.id, "12:00:00", "16:00:00"],
      ]);
      // The special day opens a lunch and closes the season's last hour and a half.
      await paint({ departmentId: v.departmentId, specialDayDateId: v.aug14 }, [
        [period!.id, "12:00:00", "14:00:00"],
        [null, "22:00:00", "23:30:00"],
      ]);
      await tx
        .update(specialDayDates)
        .set({ closedAllDay: true })
        .where(eq(specialDayDates.id, v.aug15));
      return period!.id;
    });
    const { guides } = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
    expect(guides).toEqual({
      [`department:${v.departmentId}`]: {
        [v.aug14]: [
          { ...serviceGuide(v, periodId), startsAt: "12:00", endsAt: "14:00" },
          { ...serviceGuide(v, periodId), startsAt: "19:00", endsAt: "22:00" },
        ],
        [v.aug15]: [],
      },
      [`station:${v.passId}`]: { [v.aug14]: [], [v.aug15]: [] },
      [`station:${v.stationId}`]: { [v.aug14]: [], [v.aug15]: [] },
    });
  });

  it("carries each special date's business-day start", async () => {
    const v = await venue();
    await inTx(async (tx) => {
      await seedBusinessDay(tx, { dayCutover: "04:30:00" });
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2026-08-15", dayCutover: "07:00:00" });
    });
    const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
    expect(read.cutover).toBe("04:30");
    expect(read.dates).toEqual([
      { dateId: v.aug14, date: "2026-08-14", cutover: "04:30" },
      { dateId: v.aug15, date: "2026-08-15", cutover: "07:00" },
    ]);
  });

  it("lists a dated override's blocks in clock order from that date's start", async () => {
    const v = await venue();
    const early = block(v.waiter, { startsAt: "05:00", endsAt: "07:00" });
    const lunch = block(v.cook);
    await inTx(async (tx) => {
      await tx
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2026-08-15", dayCutover: "04:00:00" });
      await saveSpecialDayStaffing(tx, v.specialDayId, [
        { area: dept(v), dateId: v.aug15, blocks: [lunch, early] },
      ]);
    });
    const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
    expect(read.areas[0]!.dates[1]!.blocks).toEqual([early, lunch]);
  });

  it("guides a date by this special day's own hours when another special day repeats onto it", async () => {
    const v = await venue();
    const periodId = await inTx(async (tx) => {
      const menuId = randomUUID();
      await tx.insert(menus).values({ id: menuId, name: "Menu" });
      const [period] = await tx
        .insert(menuPeriods)
        .values({ departmentId: v.departmentId, menuId, name: "Service" })
        .returning({ id: menuPeriods.id });
      await tx.insert(openingHours).values({
        kind: "period",
        seasonId: v.seasonId,
        weekday: 5,
        departmentId: v.departmentId,
        periodId: period!.id,
        startsAt: "19:00:00",
        endsAt: "23:30:00",
      });
      const [feria] = await tx
        .insert(specialDays)
        .values({ name: "Feria", repeatsYearly: true })
        .returning({ id: specialDays.id });
      await tx.insert(specialDayDates).values({
        specialDayId: feria!.id,
        date: "2025-08-14",
        closedAllDay: true,
      });
      return period!.id;
    });
    const { guides } = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
    expect(guides[`department:${v.departmentId}`]![v.aug14]).toEqual([
      { ...serviceGuide(v, periodId), startsAt: "19:00", endsAt: "23:30" },
    ]);
  });

  it("batches the own special-day read and each guide source, with no extra day-plan read", async () => {
    const v = await guideVenue();
    const tables = await inTx(async (tx) => {
      const session = (tx as unknown as { session: { prepareQuery: (...a: never[]) => unknown } })
        .session;
      const prepared = vi.spyOn(session, "prepareQuery");
      try {
        await readSpecialDayStaffing(tx, v.specialDayId);
        return prepared.mock.calls.flatMap((call) =>
          [...(call[0] as { sql: string }).sql.matchAll(/\bfrom "(\w+)"/g)].map(
            (match) => match[1]!,
          ),
        );
      } finally {
        prepared.mockRestore();
      }
    });
    expect(
      Object.fromEntries(
        [
          "special_days",
          "special_day_dates",
          "seasons",
          "staffing_days",
          "opening_hours",
          "menu_periods",
          "products",
          "routing_cells",
        ].map((table) => [table, tables.filter((read) => read === table).length]),
      ),
    ).toEqual({
      special_days: 1,
      special_day_dates: 0,
      seasons: 1,
      staffing_days: 1,
      opening_hours: 3,
      menu_periods: 1,
      products: 2,
      routing_cells: 1,
    });
  });

  it("removes a date's row for null blocks and keeps an empty row for []", async () => {
    const v = await venue();
    const save = (blocks: StaffingBlock[] | null) =>
      inTx((tx) =>
        saveSpecialDayStaffing(tx, v.specialDayId, [{ area: dept(v), dateId: v.aug15, blocks }]),
      );
    const rows = () =>
      inTx((tx) =>
        tx
          .select({ id: staffingDays.id })
          .from(staffingDays)
          .where(eq(staffingDays.specialDayDateId, v.aug15)),
      );
    await save([block(v.waiter)]);
    await save([]);
    expect(await rows()).toHaveLength(1);
    const [{ id }] = (await rows()) as [{ id: string }];
    expect(
      await inTx((tx) => tx.select().from(staffingBlocks).where(eq(staffingBlocks.dayId, id))),
    ).toEqual([]);
    await save(null);
    expect(await rows()).toEqual([]);
  });

  it("refuses an unknown special day, a date of another special day, and an unknown staff role", async () => {
    const v = await venue();
    const ghostDay = randomUUID();
    expect(await refusal(inTx((tx) => readSpecialDayStaffing(tx, ghostDay)))).toEqual({
      code: "special_day.not_found",
      params: { specialDayId: ghostDay },
    });
    expect(await refusal(inTx((tx) => saveSpecialDayStaffing(tx, ghostDay, [])))).toEqual({
      code: "special_day.not_found",
      params: { specialDayId: ghostDay },
    });
    const otherDate = await inTx(async (tx) => {
      const [day] = await tx
        .insert(specialDays)
        .values({ name: "Market day" })
        .returning({ id: specialDays.id });
      const [date] = await tx
        .insert(specialDayDates)
        .values({ specialDayId: day!.id, date: "2026-09-01" })
        .returning({ id: specialDayDates.id });
      return date!.id;
    });
    expect(
      await refusal(
        inTx((tx) =>
          saveSpecialDayStaffing(tx, v.specialDayId, [
            { area: dept(v), dateId: v.aug15, blocks: null },
            { area: dept(v), dateId: otherDate, blocks: null },
            { area: dept(v), dateId: randomUUID(), blocks: null },
          ]),
        ),
      ),
    ).toEqual({ code: "staffing.invalid", params: { field: "edits.1.dateId" } });
    expect(
      await refusal(
        inTx((tx) =>
          saveSpecialDayStaffing(tx, v.specialDayId, [
            { area: dept(v), dateId: randomUUID(), blocks: null },
          ]),
        ),
      ),
    ).toEqual({ code: "staffing.invalid", params: { field: "edits.0.dateId" } });
    const ghost = randomUUID();
    expect(
      await refusal(
        inTx((tx) =>
          saveSpecialDayStaffing(tx, v.specialDayId, [
            { area: dept(v), dateId: v.aug14, blocks: [block(ghost)] },
          ]),
        ),
      ),
    ).toEqual({ code: "staff_role.not_found", params: { staffRoleId: ghost } });
  });
});

describe("resolveStaffing", () => {
  it("takes the special day's row where there is one, else the season's weekday", async () => {
    const v = await venue();
    // 2026-08-14 is a Friday, 2026-08-15 a Saturday, 2026-08-21 a Friday.
    const friday = [block(v.waiter)];
    const saturday = [block(v.cook, { startsAt: "18:00", endsAt: "23:00" })];
    const fiesta = [block(v.waiter, { headcount: 5 })];
    await inTx(async (tx) => {
      await saveSeasonStaffing(tx, v.seasonId, [
        { area: dept(v), weekday: 5, blocks: friday },
        { area: grill(v), weekday: 5, blocks: saturday },
        { area: dept(v), weekday: 6, blocks: saturday },
      ]);
      await saveSpecialDayStaffing(tx, v.specialDayId, [
        { area: dept(v), dateId: v.aug14, blocks: fiesta },
        { area: dept(v), dateId: v.aug15, blocks: [] },
      ]);
    });
    const resolved = await inTx((tx) =>
      resolveStaffing(tx, ["2026-08-14", "2026-08-15", "2026-08-21", "2026-08-17"]),
    );
    const plain = (day: string) => Object.fromEntries(resolved.get(day)!);
    expect([...resolved.keys()]).toEqual(["2026-08-14", "2026-08-15", "2026-08-21", "2026-08-17"]);
    expect(plain("2026-08-14")).toEqual({
      [`department:${v.departmentId}`]: fiesta,
      [`station:${v.stationId}`]: saturday,
    });
    expect(plain("2026-08-15")).toEqual({ [`department:${v.departmentId}`]: [] });
    expect(plain("2026-08-21")).toEqual({
      [`department:${v.departmentId}`]: friday,
      [`station:${v.stationId}`]: saturday,
    });
    expect(plain("2026-08-17")).toEqual({});
  });

  it("carries a yearly special day's paint to its later years", async () => {
    const v = await venue();
    const fiesta = [block(v.waiter, { headcount: 4 })];
    await inTx(async (tx) => {
      await tx
        .update(specialDays)
        .set({ repeatsYearly: true })
        .where(eq(specialDays.id, v.specialDayId));
      await saveSeasonStaffing(tx, v.seasonId, [
        { area: dept(v), weekday: 0, blocks: [block(v.cook)] },
      ]);
      await saveSpecialDayStaffing(tx, v.specialDayId, [
        { area: dept(v), dateId: v.aug15, blocks: fiesta },
      ]);
    });
    // 2027-08-15 is a Sunday: without the special day it would take the season's Sunday.
    const resolved = await inTx((tx) => resolveStaffing(tx, ["2027-08-15"]));
    expect(Object.fromEntries(resolved.get("2027-08-15")!)).toEqual({
      [`department:${v.departmentId}`]: fiesta,
    });
  });

  it("refuses a given day plan that leaves out an asked day", async () => {
    const v = await venue();
    const plan = {
      seasonIdOn: new Map([["2026-08-14", v.seasonId]]),
      special: new Map([["2026-08-14", null]]),
    };
    await expect(
      inTx((tx) => resolveStaffing(tx, ["2026-08-14", "2026-08-15"], { plan })),
    ).rejects.toThrow("the day plan does not cover 2026-08-15");
    plan.special.delete("2026-08-14");
    await expect(inTx((tx) => resolveStaffing(tx, ["2026-08-14"], { plan }))).rejects.toThrow(
      "the day plan does not cover 2026-08-14",
    );
  });

  it("returns empty days when there are no days or no season", async () => {
    const v = await venue();
    expect(await inTx((tx) => resolveStaffing(tx, []))).toEqual(new Map());
    await inTx((tx) => tx.delete(seasons).where(eq(seasons.id, v.seasonId)));
    expect(await inTx((tx) => resolveStaffing(tx, ["2026-08-17"]))).toEqual(
      new Map([["2026-08-17", new Map()]]),
    );
  });
});

describe("switched-off areas", () => {
  it.each(["department", "station"] as const)(
    "a switched-off %s disappears from every read and save, and comes back unchanged",
    async (kind) => {
      const v = await venue();
      const area = kind === "department" ? dept(v) : grill(v);
      const blocks = [block(v.cook)];
      await inTx(async (tx) => {
        await saveSeasonStaffing(tx, v.seasonId, [{ area, weekday: 5, blocks }]);
        await saveSpecialDayStaffing(tx, v.specialDayId, [{ area, dateId: v.aug15, blocks }]);
      });
      const reads = () =>
        inTx(async (tx) => ({
          areas: (await listStaffingAreas(tx)).map((a) => a.area),
          season: await readSeasonStaffing(tx, v.seasonId, "2026-06"),
          special: await readSpecialDayStaffing(tx, v.specialDayId),
          resolved: await resolveStaffing(tx, ["2026-08-14", "2026-08-15"]),
        }));
      const before = await reads();
      await switchOff(area, false);
      const off = await reads();
      expect(off.areas).not.toContainEqual(area);
      expect(off.season.areas.map((a) => a.area)).not.toContainEqual(area);
      expect(Object.keys(off.season.guides)).not.toContain(`${kind}:${area.id}`);
      expect(off.special.areas.map((a) => a.area)).not.toContainEqual(area);
      for (const day of off.resolved.values()) expect(day.has(`${kind}:${area.id}`)).toBe(false);
      expect(
        await refusal(
          inTx((tx) => saveSeasonStaffing(tx, v.seasonId, [{ area, weekday: 5, blocks: [] }])),
        ),
      ).toEqual({ code: "staffing_area.not_found", params: { area: `${kind}:${area.id}` } });
      expect(
        await refusal(
          inTx((tx) =>
            saveSpecialDayStaffing(tx, v.specialDayId, [{ area, dateId: v.aug15, blocks: null }]),
          ),
        ),
      ).toEqual({ code: "staffing_area.not_found", params: { area: `${kind}:${area.id}` } });
      await switchOff(area, true);
      expect(await reads()).toEqual(before);
      expect(before.resolved.get("2026-08-14")!.get(`${kind}:${area.id}`)).toEqual(blocks);
    },
  );
});

describe("venue clock", () => {
  it("orders blocks of one start by their end, then staff role, then headcount", async () => {
    const v = await venue();
    const [first, second] = [v.waiter, v.cook].sort();
    const ordered = [
      block(second!, { endsAt: "13:00" }),
      block(first!, { headcount: 1 }),
      block(first!, { headcount: 3 }),
      block(second!),
    ];
    await inTx((tx) =>
      saveSeasonStaffing(tx, v.seasonId, [
        { area: dept(v), weekday: 4, blocks: [...ordered].reverse() },
      ]),
    );
    expect(
      (await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"))).areas[0]!.weekdays[4],
    ).toEqual(ordered);
  });

  it("orders blocks from the venue's changeover", async () => {
    const v = await venue();
    await inTx((tx) => seedBusinessDay(tx, { dayCutover: "03:00:00" }));
    const night = block(v.cook, { startsAt: "02:00", endsAt: "03:00" });
    const morning = block(v.cook, { startsAt: "04:00", endsAt: "05:00" });
    await inTx((tx) =>
      saveSeasonStaffing(tx, v.seasonId, [{ area: dept(v), weekday: 1, blocks: [night, morning] }]),
    );
    expect(
      (await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"))).areas[0]!.weekdays[1],
    ).toEqual([morning, night]);
  });
});

async function guideVenue() {
  const v = await venue();
  return inTx(async (tx) => {
    const cfg = {};
    const menuId = (await createMenu(tx, { name: randomUUID() })).id;
    const categoryId = (await createCategory(tx, { name: randomUUID() })).id;
    const productId = (
      await createProduct(tx, {
        name: randomUUID(),
        categoryId,
        unitPrice: "4",
        pricingUnit: "each",
      })
    ).id;
    await addProductToMenu(tx, { menuId, productId });
    const [zone] = await tx
      .insert(floorZones)
      .values({ orderStart: "table", ...cfg, name: "Dining", departmentId: v.departmentId })
      .returning();
    await configureZone(tx, { zoneId: zone!.id, departmentId: v.departmentId });
    const [period] = await tx
      .insert(menuPeriods)
      .values({
        departmentId: v.departmentId,
        menuId,
        name: "Lunch",
        colour: "blue",
      })
      .returning();
    await tx.insert(openingHours).values({
      kind: "period",
      seasonId: v.seasonId,
      weekday: 5,
      departmentId: v.departmentId,
      periodId: period!.id,
      startsAt: "12:00:00",
      endsAt: "16:00:00",
    });
    await setRoutingCell(
      tx,
      { row: { kind: "all" }, zoneId: zone!.id },
      { kind: "station", stationId: v.stationId },
    );
    return { ...v, periodId: period!.id, zoneId: zone!.id, menuId };
  });
}
const lunchGuide = (v: Awaited<ReturnType<typeof guideVenue>>) => ({
  periodId: v.periodId,
  periodName: "Lunch",
  periodColour: "blue",
  departmentId: v.departmentId,
  departmentName: "Dining room",
  startsAt: "12:00",
  endsAt: "16:00",
});

it("A724 returns period identity and station sending hours for the chosen season", async () => {
  const v = await guideVenue();
  const read = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
  expect(read.guides[`department:${v.departmentId}`]![5]).toEqual([lunchGuide(v)]);
  expect(read.guides[`station:${v.stationId}`]![5]).toEqual([lunchGuide(v)]);
  expect(read.guides[`station:${v.passId}`]![5]).toEqual([]);
});

it.each([
  [-15, "15:45"],
  [30, "16:30"],
] as const)("ends station staffing at last orders (%i minutes)", async (minutes, endsAt) => {
  const v = await guideVenue();
  await inTx((tx) =>
    updateMenuPeriod(tx, v.periodId, {
      lastOrders: [{ kind: "station", stationId: v.stationId, minutes }],
    }),
  );
  const season = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
  const special = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
  const station = `station:${v.stationId}`;
  const expected = [{ ...lunchGuide(v), endsAt }];
  expect(season.guides[station]![5]).toEqual(expected);
  expect(special.guides[station]![v.aug14]).toEqual(expected);
  expect(season.guides[`department:${v.departmentId}`]![5]).toEqual([lunchGuide(v)]);
});

it("gives Fill 90 minutes of cleanup when station orders stop half an hour early", async () => {
  const v = await guideVenue();
  const week = await inTx(async (tx) => {
    await updateMenuPeriod(tx, v.periodId, {
      lastOrders: [{ kind: "station", stationId: v.stationId, minutes: -30 }],
    });
    await saveSeasonStaffing(tx, v.seasonId, [
      { area: grill(v), weekday: 5, blocks: [block(v.cook, { endsAt: "17:00" })] },
    ]);
    return readRotaWeek(tx, "2026-06-08");
  });
  const kitchen = week.days[4]!.areas.find(({ area }) => area.id === v.stationId)!;
  expect(kitchen.match.slots[0]!.slot.cleanupMinutes).toBe(90);
});

it("A724 returns dated station guides without removing staffing on a closed date", async () => {
  const v = await guideVenue();
  await inTx(async (tx) => {
    await saveSpecialDayStaffing(tx, v.specialDayId, [
      { area: grill(v), dateId: v.aug15, blocks: [block(v.cook)] },
    ]);
    await tx
      .update(specialDayDates)
      .set({ closedAllDay: true })
      .where(eq(specialDayDates.id, v.aug15));
  });
  const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
  expect(read.guides[`department:${v.departmentId}`]![v.aug14]).toEqual([lunchGuide(v)]);
  expect(read.guides[`station:${v.stationId}`]![v.aug14]).toEqual([lunchGuide(v)]);
  expect(read.guides[`station:${v.stationId}`]![v.aug15]).toEqual([]);
  expect(
    read.areas
      .find((a) => a.area.kind === "station" && a.area.id === v.stationId)!
      .dates.find((d) => d.dateId === v.aug15)!.blocks,
  ).toEqual([block(v.cook)]);
});

const serviceGuide = (v: { departmentId: string }, periodId: string) => ({
  periodId,
  periodName: "Service",
  periodColour: "grey",
  departmentId: v.departmentId,
  departmentName: "Dining room",
});

it("A724 guides a station by the edited special day, including zone openings", async () => {
  const v = await guideVenue();
  await inTx(async (tx) => {
    await tx.insert(openingHours).values([
      {
        zoneId: v.zoneId,
        seasonId: v.seasonId,
        weekday: 5,
        kind: "closed",
        startsAt: "12:00:00",
        endsAt: "15:00:00",
      },
      {
        zoneId: v.zoneId,
        specialDayDateId: v.aug14,
        kind: "open",
        startsAt: "13:00:00",
        endsAt: "14:00:00",
      },
    ]);
    const [other] = await tx
      .insert(specialDays)
      .values({ name: "Repeating closure", repeatsYearly: true })
      .returning();
    await tx.insert(specialDayDates).values({
      specialDayId: other!.id,
      date: "2025-08-14",
      closedAllDay: true,
    });
  });
  const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
  expect(read.guides[`department:${v.departmentId}`]![v.aug14]).toEqual([lunchGuide(v)]);
  expect(read.guides[`station:${v.stationId}`]![v.aug14]).toEqual([
    { ...lunchGuide(v), startsAt: "13:00", endsAt: "14:00" },
    { ...lunchGuide(v), startsAt: "15:00", endsAt: "16:00" },
  ]);
});

it("A724 keeps the sending department identity of every station range", async () => {
  const v = await guideVenue();
  const extra = await inTx(async (tx) => {
    const [department] = await tx
      .insert(departments)
      .values({ name: "Takeaway", tradingName: "Takeaway" })
      .returning();
    const zone = await seedZone(tx, { name: "Counter" });
    await configureZone(tx, { zoneId: zone!.id, departmentId: department!.id });
    const [period] = await tx
      .insert(menuPeriods)
      .values({ departmentId: department!.id, menuId: v.menuId, name: "Evening", colour: "green" })
      .returning();
    await tx.insert(openingHours).values({
      kind: "period",
      seasonId: v.seasonId,
      weekday: 5,
      departmentId: department!.id,
      periodId: period!.id,
      startsAt: "13:00:00",
      endsAt: "17:00:00",
    });
    await setRoutingCell(
      tx,
      { row: { kind: "all" }, zoneId: zone!.id },
      { kind: "station", stationId: v.stationId },
    );
    return { periodId: period!.id, departmentId: department!.id };
  });
  const read = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
  expect(read.guides[`station:${v.stationId}`]![5]).toEqual([
    lunchGuide(v),
    {
      ...extra,
      periodName: "Evening",
      periodColour: "green",
      departmentName: "Takeaway",
      startsAt: "13:00",
      endsAt: "17:00",
    },
  ]);
});

it("A724 returns empty guide maps for a special day with no dates", async () => {
  const v = await venue();
  await inTx((tx) =>
    tx.delete(specialDayDates).where(eq(specialDayDates.specialDayId, v.specialDayId)),
  );
  const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
  expect(Object.values(read.guides)).toEqual([{}, {}, {}]);
  expect(read.areas.every((a) => a.dates.length === 0)).toBe(true);
  expect(read.dates).toEqual([]);
});

it("A724 adjacent periods with the same colour keep their own names and endpoints", async () => {
  const v = await guideVenue();
  const tea = await inTx(async (tx) => {
    const [period] = await tx
      .insert(menuPeriods)
      .values({ departmentId: v.departmentId, menuId: v.menuId, name: "Tea", colour: "blue" })
      .returning();
    await tx.insert(openingHours).values({
      kind: "period",
      seasonId: v.seasonId,
      weekday: 5,
      departmentId: v.departmentId,
      periodId: period!.id,
      startsAt: "16:00:00",
      endsAt: "18:00:00",
    });
    return period!.id;
  });
  const read = await inTx((tx) => readSeasonStaffing(tx, v.seasonId, "2026-06"));
  expect(read.guides[`department:${v.departmentId}`]![5]).toEqual([
    lunchGuide(v),
    { ...lunchGuide(v), periodId: tea, periodName: "Tea", startsAt: "16:00", endsAt: "18:00" },
  ]);
  expect(read.guides[`station:${v.stationId}`]![5]).toEqual([
    lunchGuide(v),
    { ...lunchGuide(v), periodId: tea, periodName: "Tea", startsAt: "16:00", endsAt: "18:00" },
  ]);
});

it("A724 a closed own date wins over a repeating open date with sending hours", async () => {
  const v = await guideVenue();
  await inTx(async (tx) => {
    await tx.insert(openingHours).values({
      kind: "period",
      seasonId: v.seasonId,
      weekday: 6,
      departmentId: v.departmentId,
      periodId: v.periodId,
      startsAt: "12:00:00",
      endsAt: "16:00:00",
    });
    await tx
      .update(specialDayDates)
      .set({ closedAllDay: true })
      .where(eq(specialDayDates.id, v.aug15));
    const [feria] = await tx
      .insert(specialDays)
      .values({ name: "Feria", repeatsYearly: true })
      .returning();
    await tx.insert(specialDayDates).values({
      specialDayId: feria!.id,
      date: "2025-08-15",
      closedAllDay: false,
    });
  });
  const read = await inTx((tx) => readSpecialDayStaffing(tx, v.specialDayId));
  expect(read.guides[`department:${v.departmentId}`]![v.aug15]).toEqual([]);
  expect(read.guides[`station:${v.stationId}`]![v.aug15]).toEqual([]);
});

it("inherits Saturday staffing on a yearly date stored on Friday", async () => {
  const v = await venue();
  const saturday = block(v.cook);
  const read = await inTx(async (tx) => {
    await tx
      .update(specialDays)
      .set({ repeatsYearly: true })
      .where(eq(specialDays.id, v.specialDayId));
    await saveSeasonStaffing(tx, v.seasonId, [{ area: dept(v), weekday: 6, blocks: [saturday] }]);
    await tx
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: "2027-01-01", dayCutover: "03:00:00" });
    await tx
      .update(specialDayDates)
      .set({ date: "2025-08-15" })
      .where(eq(specialDayDates.id, v.aug15));
    return readSpecialDayStaffing(tx, v.specialDayId, "2027-08-14");
  });
  expect(read.dates.map((d) => d.dateId)).toEqual([v.aug14, v.aug15]);
  expect(read.dates[0]?.cutover).toBe("06:00");
  expect(read.areas.find(({ area }) => area.id === v.departmentId)?.dates).toMatchObject([
    { dateId: v.aug14, date: "2027-08-14", seasonBlocks: [saturday] },
    { dateId: v.aug15, date: "2027-08-15", seasonBlocks: [] },
  ]);
});
