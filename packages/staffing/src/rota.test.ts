import { seedRosterWeek } from "@waitron/workforce/test/fixtures.js";
import { persons } from "@waitron/identity";
import { activityLog, dayCutoverChanges, personStaffRoles, staffRoles } from "@waitron/db";
import { randomUUID } from "node:crypto";
import { eq, isNotNull } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  menus,
  kitchenStations,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import {
  openingHours,
  departments,
  menuPeriods,
  seasons,
  specialDayDates,
  specialDays,
} from "@waitron/venue-service";
import {
  WORKFORCE_MIGRATIONS,
  WorkforceBackend,
  absences,
  employments,
  employmentTerms,
  shifts,
  setBreakRule,
  shiftSwaps,
  listShiftsForPerson,
} from "@waitron/workforce";
import { seedVenueWithStaff } from "../test/seed.js";
import * as staffing from "./index.js";
import { deleteStaffRole } from "./staff-roles.js";
import { saveSeasonStaffing } from "./paint.js";
import { readStaffingMonth } from "./month.js";
import { rotaShift, shiftRevision } from "./rota-data.js";
import type { AreaRef } from "./slots.js";
import type { RotaWeek } from "./staffing-types.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});
const tx = <T>(fn: (t: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
const backend = new WorkforceBackend();
type ShiftInput = import("./slots.js").ShiftWork & {
  week: string;
  personId: string;
  businessDay: string;
  area: AreaRef;
  staffRoleId: string;
  startsAt: string;
  endsAt: string;
};
const server = staffing as unknown as {
  changeRotaWeek(
    t: Transaction,
    week: string,
  ): Promise<{ versionId: string; openSwaps: { swapId: string; fromShiftId: string }[] }>;
  readRotaWeek(t: Transaction, week: string): Promise<RotaWeek>;
  addRotaShift(t: Transaction, input: ShiftInput): Promise<string>;
  updateRotaShift(
    t: Transaction,
    id: string,
    revision: string,
    patch: Partial<Omit<ShiftInput, "week" | "businessDay">>,
  ): Promise<void>;
  removeRotaShift(t: Transaction, id: string, revision: string): Promise<void>;
};
type Patch = Parameters<typeof server.updateRotaShift>[3];
async function currentRevision(t: Transaction, shiftId: string) {
  const [row] = await t.select().from(shifts).where(eq(shifts.id, shiftId));
  return shiftRevision(rotaShift({ ...row!, shiftId }));
}
/** Every edit and removal here is made from the shift as it stands. */
const api = {
  ...server,
  updateRotaShift: async (t: Transaction, id: string, patch: Patch) =>
    server.updateRotaShift(t, id, await currentRevision(t, id), patch),
  removeRotaShift: async (t: Transaction, id: string) =>
    server.removeRotaShift(t, id, await currentRevision(t, id)),
};
async function venue() {
  const v = await seedVenueWithStaff(suite.db);
  const area: AreaRef = { kind: "department", id: v.departmentId };
  const staffRoleId = await tx(async (t) => {
    const [r] = await t.insert(staffRoles).values({ name: "Waiter" }).returning();
    await t.insert(personStaffRoles).values({ personId: v.ana, staffRoleId: r!.id });
    const [contract] = await t
      .insert(employments)
      .values({
        personId: v.ana,
        startDate: "2026-01-01",
      })
      .returning();
    await t.insert(employmentTerms).values({
      employmentId: contract!.id,
      startsOn: contract!.startDate,
      fullTime: true,
      minutesPerWeek: 2400,
    });
    await saveSeasonStaffing(t, v.seasonId, [
      {
        area,
        weekday: 0,
        blocks: [{ staffRoleId: r!.id, headcount: 1, startsAt: "01:00", endsAt: "03:00" }],
      },
    ]);
    return r!.id;
  });
  return { ...v, area, staffRoleId };
}
function read(week = "2026-11-30") {
  expect(api.readRotaWeek).toBeTypeOf("function");
  return tx((t) => api.readRotaWeek(t, week));
}
function add(v: Awaited<ReturnType<typeof venue>>, patch: Partial<ShiftInput> = {}) {
  expect(api.addRotaShift).toBeTypeOf("function");
  return tx((t) =>
    api.addRotaShift(t, {
      week: "2026-11-30",
      businessDay: "2026-12-06",
      personId: v.ana,
      area: v.area,
      staffRoleId: v.staffRoleId,
      startsAt: "01:00",
      endsAt: "03:00",
      ...patch,
    }),
  );
}
async function rawShift(
  v: Awaited<ReturnType<typeof venue>>,
  versionId: string | null,
  startsAt: string,
  endsAt: string,
) {
  return tx(async (t) => {
    const [s] = await t
      .insert(shifts)
      .values({
        personId: v.ana,
        startsAt,
        endsAt,
        startsOffsetMinutes: 60,
        endsOffsetMinutes: 60,
        rosterVersionId:
          versionId ??
          (await seedRosterWeek(
            t,
            new Date(Date.parse(startsAt) + 60 * 60000).toISOString().slice(0, 10),
          )),
      })
      .returning();
    return s!.id;
  });
}

async function servicePeriod(departmentId: string) {
  return tx(async (t) => {
    const menuId = randomUUID();
    await t.insert(menus).values({ id: menuId, name: `Menu ${menuId}` });
    const [period] = await t
      .insert(menuPeriods)
      .values({ departmentId, menuId, name: "Service" })
      .returning({ id: menuPeriods.id });
    return period!.id;
  });
}
async function seasonHours(
  v: { departmentId: string; seasonId: string },
  periodId: string,
  weekday: number,
) {
  await tx(async (t) => {
    await t.insert(openingHours).values({
      kind: "period",
      seasonId: v.seasonId,
      weekday,
      departmentId: v.departmentId,
      periodId,
      startsAt: "19:00:00",
      endsAt: "23:00:00",
    });
  });
}
async function specialDay(name: string, date: string, closedAllDay = false) {
  return tx(async (t) => {
    const [special] = await t
      .insert(specialDays)
      .values({ name })
      .returning({ id: specialDays.id });
    const [row] = await t
      .insert(specialDayDates)
      .values({ specialDayId: special!.id, date, closedAllDay })
      .returning({ id: specialDayDates.id });
    return { id: special!.id, dateId: row!.id };
  });
}
async function addSeason(name: string, startsOn: string) {
  return tx(async (t) => {
    const [row] = await t.insert(seasons).values({ name, startsOn }).returning({ id: seasons.id });
    return row!.id;
  });
}
const hours = (r: RotaWeek) => r.days.map((d) => [d.businessDay, d.hasHours]);

describe("the rota week", () => {
  it("keeps the planned role when only the closed day has staffing", async () => {
    const v = await venue();
    await specialDay("Festival", "2026-12-06", true);
    const match = (await read()).days[6]!.areas[0]!.match;
    expect(match.slots).toEqual([]);
    expect(match.closedRoleIds).toEqual([v.staffRoleId]);
  });
  it.each([
    { season: "spring", week: "2026-03-23", minutes: 180 },
    { season: "autumn", week: "2026-10-19", minutes: 300 },
  ])(
    "fills a cleanup shift with elapsed time on the $season clock change",
    async ({ week, minutes }) => {
      const v = await venue();
      await seasonHours(v, await servicePeriod(v.departmentId), 6);
      await tx((t) =>
        saveSeasonStaffing(t, v.seasonId, [
          {
            area: v.area,
            weekday: 6,
            blocks: [
              {
                staffRoleId: v.staffRoleId,
                headcount: 1,
                startsAt: "01:00",
                endsAt: "05:00",
                cleanupNote: "Clean",
              },
            ],
          },
        ]),
      );
      const saturday = async (week: string) =>
        (await read(week)).days[5]!.areas[0]!.match.slots[0]!.slot;
      expect((await saturday("2026-03-16")).cleanupMinutes).toBe(240);
      const slot = await saturday(week);
      expect.soft(slot.cleanupMinutes).toBe(minutes);
      await add(v, { ...slot, week });
      expect((await read(week)).shifts).toMatchObject([
        { cleanupMinutes: minutes, cleanupNote: "Clean" },
      ]);
    },
  );
  it("uses the special date's early close for places painted on the season", async () => {
    const v = await venue();
    const periodId = await servicePeriod(v.departmentId);
    await seasonHours(v, periodId, 0);
    const sunday = async () => (await read()).days[6]!.areas[0]!.match.slots[0]!.slot;
    await tx((t) =>
      saveSeasonStaffing(t, v.seasonId, [
        {
          area: v.area,
          weekday: 0,
          blocks: [
            {
              staffRoleId: v.staffRoleId,
              headcount: 1,
              startsAt: "18:30",
              endsAt: "00:00",
              cleanupNote: "Lock up",
            },
          ],
        },
      ]),
    );
    expect(await sunday()).toMatchObject({
      setupMinutes: 30,
      cleanupMinutes: 60,
      cleanupNote: "Lock up",
    });
    const { dateId } = await specialDay("Festival", "2026-12-06");
    await tx(async (t) => {
      await t.insert(openingHours).values({
        kind: "closed",
        specialDayDateId: dateId,
        departmentId: v.departmentId,
        startsAt: "21:30:00",
        endsAt: "23:00:00",
      });
    });
    expect(await sunday()).toMatchObject({
      setupMinutes: 30,
      cleanupMinutes: 150,
      cleanupNote: "Lock up",
    });
  });
  it("keeps unfilled places on an open special day", async () => {
    await venue();
    await specialDay("Festival", "2026-12-06");
    expect((await read()).days[6]!.areas[0]!.match.slots[0]!.status.kind).toBe("unfilled");
  });
  it("keeps an assigned shift but drops only the unfilled place on a venue closure", async () => {
    const v = await venue();
    await tx((t) =>
      saveSeasonStaffing(t, v.seasonId, [
        {
          area: v.area,
          weekday: 0,
          blocks: [
            { staffRoleId: v.staffRoleId, headcount: 2, startsAt: "01:00", endsAt: "03:00" },
          ],
        },
      ]),
    );
    const shiftId = await add(v);
    const sunday = async () => (await read()).days[6]!;
    expect((await sunday()).areas[0]!.match.slots).toHaveLength(2);
    await specialDay("Festival", "2026-12-06", true);
    const closed = await sunday();
    expect(closed.areas[0]!.match.slots.map((s) => s.status)).toEqual([
      { kind: "filled", shiftId, outsideRole: false },
    ]);
    expect(closed.closedAllDay).toBe(true);
  });
  it("uses each date's day start for rota slots, assigned shifts and Staffing-month counts", async () => {
    const v = await venue();
    await tx(async (t) => {
      await seedBusinessDay(t, { dayCutover: "04:00" });
      await t.insert(dayCutoverChanges).values({
        effectiveBusinessDay: "2026-12-01",
        dayCutover: "02:00:00",
      });
      await saveSeasonStaffing(t, v.seasonId, [
        {
          area: v.area,
          weekday: 2,
          blocks: [
            { staffRoleId: v.staffRoleId, headcount: 1, startsAt: "03:00", endsAt: "03:30" },
            { staffRoleId: v.staffRoleId, headcount: 1, startsAt: "07:00", endsAt: "07:30" },
          ],
        },
      ]);
    });
    for (const [week, businessDay, cutover, start, end] of [
      ["2026-11-23", "2026-11-24", "04:00", 1380, 1410],
      ["2026-11-30", "2026-12-01", "02:00", 60, 90],
    ] as const) {
      const shiftId = await add(v, { week, businessDay, startsAt: "03:00", endsAt: "03:30" });
      const day = (await read(week)).days.find((d) => d.businessDay === businessDay)!;
      expect(day.cutover).toBe(cutover);
      const match = day.areas.find((a) => a.area.id === v.departmentId)!.match;
      const early = match.slots.find((s) => s.slot.startsAt === "03:00")!;
      expect(early.slot).toMatchObject({ businessDay, start, end });
      expect(early.status).toEqual({ kind: "filled", shiftId, outsideRole: false });
      expect(match.slots.find((s) => s.slot.startsAt === "07:00")!.status).toEqual({
        kind: "unfilled",
      });
      const month = await tx((t) =>
        readStaffingMonth(t, businessDay.slice(0, 7), new Date("2026-11-16T12:00:00Z")),
      );
      expect(month.days.find((d) => d.date === businessDay)!.areas).toEqual([
        expect.objectContaining({ area: v.area, needed: 2, unfilled: 1 }),
      ]);
    }
  });

  it("keeps an existing hidden job role when the shift's time or person changes", async () => {
    const v = await venue();
    const shiftId = await add(v);
    await tx((t) => deleteStaffRole(t, v.staffRoleId, { personId: null }));
    await tx((t) =>
      api.updateRotaShift(t, shiftId, {
        personId: v.marc,
        startsAt: "01:00",
        endsAt: "03:30",
        area: v.area,
        staffRoleId: v.staffRoleId,
      }),
    );
    const updated = (await read()).shifts.find((s) => s.shiftId === shiftId)!;
    expect(updated).toMatchObject({
      personId: v.marc,
      staffRoleId: v.staffRoleId,
      endsAt: "2026-12-07T02:30:00Z",
    });
    const [visible] = await tx((t) =>
      t.insert(staffRoles).values({ name: "Runner" }).returning({ id: staffRoles.id }),
    );
    const anotherShift = await add(v, { staffRoleId: visible!.id });
    await expect(
      tx((t) => api.updateRotaShift(t, anotherShift, { staffRoleId: v.staffRoleId })),
    ).rejects.toMatchObject({
      code: "staff_role.not_found",
      params: { staffRoleId: v.staffRoleId },
    });
  });

  it("a future shift in a hidden role still shows its name and outside-role warning", async () => {
    const v = await venue();
    const shiftId = await add(v);
    await tx((t) => deleteStaffRole(t, v.staffRoleId, { personId: null }));
    const week = await read();
    expect(week.staffRoles).toContainEqual(
      expect.objectContaining({ id: v.staffRoleId, name: "Waiter", hidden: true, holderIds: [] }),
    );
    expect(week.people.find((p) => p.personId === v.ana)!.staffRoleIds).toEqual([]);
    expect(week.days.flatMap((d) => d.areas.flatMap((a) => a.match.slots))).toEqual([]);
    expect(week.shifts.map((s) => s.shiftId)).toContain(shiftId);
    await expect(add(v)).rejects.toMatchObject({ code: "staff_role.not_found" });
  });
  it("keeps a suspended person's name on their shift but out of the picker", async () => {
    const v = await venue();
    const id = await add(v);
    await tx((t) => t.update(persons).set({ status: "suspended" }).where(eq(persons.id, v.ana)));
    const week = await read();
    expect(week.people.some((p) => p.personId === v.ana)).toBe(false);
    expect(week.shifts.find((s) => s.shiftId === id)).toMatchObject({
      inactiveName: expect.stringMatching(/^Ana /),
    });
  });
  it("counts an unpaid break once across touching shifts and keeps a paid break", async () => {
    const v = await venue();
    await add(v, { startsAt: "09:00", endsAt: "13:00", setupMinutes: 30 });
    await add(v, { startsAt: "13:00", endsAt: "17:15", cleanupMinutes: 60 });
    for (const counts of [false, true]) {
      await tx((t) => setBreakRule(t, { minutes: 15, overMinutes: 360, counts }));
      const week = await read();
      expect(week.people.find((p) => p.personId === v.ana)!.plannedMinutes).toBe(
        counts ? 495 : 480,
      );
      expect(week.breakRule).toEqual({ minutes: 15, overMinutes: 360, counts });
    }
  });
  it("includes its clock zone for passive warning reads and candidate previews", async () => {
    await venue();
    expect(await read()).toMatchObject({
      timeZone: "Europe/Madrid",
    });
  });
  it("places a version's next-Monday shift on Sunday and keeps the previous Sunday's overflow visible in its selected week", async () => {
    const v = await venue();
    const version = await tx((t) => backend.createRosterVersion(t, { period: "2026-11-30" }));
    const sunday = await rawShift(v, version, "2026-12-07T00:00:00Z", "2026-12-07T02:00:00Z");
    const outside = await rawShift(v, version, "2026-11-29T23:30:00Z", "2026-11-30T01:00:00Z");
    const local = await rawShift(v, version, "2026-11-29T23:45:00Z", "2026-11-30T02:00:00Z");
    await rawShift(v, null, "2026-12-06T23:30:00Z", "2026-12-07T02:00:00Z");
    await tx((t) =>
      t
        .update(shifts)
        .set({ departmentId: v.departmentId, staffRoleId: v.staffRoleId })
        .where(eq(shifts.id, sunday)),
    );
    const r = await read();
    expect(r.shifts.map((s) => s.shiftId).sort()).toEqual([sunday, outside, local].sort());
    expect(r.days).toHaveLength(7);
    expect(r.days[6]!.areas[0]!.match.slots[0]!.status).toEqual({
      kind: "filled",
      shiftId: sunday,
      outsideRole: false,
    });
    expect(r.days[0]!.notInSlot).toEqual(
      expect.arrayContaining([
        { shiftId: outside, outsideWeek: true },
        { shiftId: local, outsideWeek: true },
      ]),
    );
    expect(r.people.find((p) => p.personId === v.ana)).toMatchObject({
      plannedMinutes: 345,
      contractedMinutes: 2400,
      staffRoleIds: [v.staffRoleId],
    });
  });
  it("lists approved absences touching the week, excludes pending leave, and prefers a draft beside a published week", async () => {
    const bookingId = randomUUID();
    const v = await venue();
    const published = await tx((t) => backend.createRosterVersion(t, { period: "2026-11-30" }));
    await tx(async (t) => {
      await backend.publishRoster(t, { versionId: published });
      await t.insert(absences).values([
        {
          id: bookingId,
          personId: v.ana,
          kind: "holiday",
          startsOn: "2026-11-29",
          endsOn: "2026-11-30",
          status: "approved",
        },
        { personId: v.marc, kind: "holiday", startsOn: "2026-12-01", endsOn: "2026-12-02" },
      ]);
    });
    const draft = await tx((t) => backend.createRosterVersion(t, { period: "2026-11-30" }));
    const r = await read();
    expect(r.version).toEqual({ id: draft, status: "draft", changedSincePublished: true });
    expect(r.absences).toEqual([
      {
        id: bookingId,
        kind: "holiday",
        personId: v.ana,
        startsOn: "2026-11-29",
        endsOn: "2026-11-30",
      },
    ]);
  });
  it("names each day's season and special day, and the seasons the week touches", async () => {
    const v = await venue();
    const fiesta = await specialDay("Fiesta", "2026-12-02");
    const r = await read();
    expect(r.days[0]!.seasonId).toBe(v.seasonId);
    expect(r.days[2]!.specialDay).toEqual({ id: fiesta.id, name: "Fiesta" });
    expect(r.days.filter((_, i) => i !== 2).map((d) => d.specialDay)).toEqual(Array(6).fill(null));
    expect(r.seasons).toEqual([{ id: v.seasonId, name: "Summer" }]);
  });
  it("lists the seasons in the order the week first touches them when one starts mid-week", async () => {
    const v = await venue();
    const winter = await addSeason("Winter", "12-03");
    const r = await read();
    expect(r.days.map((d) => d.seasonId)).toEqual([
      ...Array(3).fill(v.seasonId),
      ...Array(4).fill(winter),
    ]);
    expect(r.seasons).toEqual([
      { id: v.seasonId, name: "Summer" },
      { id: winter, name: "Winter" },
    ]);
  });
  it("lists a season that starts earlier in the year after the one the week begins in", async () => {
    const v = await venue();
    const winter = await addSeason("Winter", "01-01");
    const r = await read("2026-12-28");
    expect(r.days.map((d) => d.seasonId)).toEqual([
      ...Array(4).fill(v.seasonId),
      ...Array(3).fill(winter),
    ]);
    expect(r.seasons).toEqual([
      { id: v.seasonId, name: "Summer" },
      { id: winter, name: "Winter" },
    ]);
  });
  it("says which days have opening hours: a season weekday with a range, not one without, and not a special day closed all day", async () => {
    const v = await venue();
    const period = await servicePeriod(v.departmentId);
    await seasonHours(v, period, 2);
    await seasonHours(v, period, 4);
    await specialDay("Closed", "2026-12-03", true);
    expect(hours(await read())).toEqual([
      ["2026-11-30", false],
      ["2026-12-01", true],
      ["2026-12-02", false],
      ["2026-12-03", false],
      ["2026-12-04", false],
      ["2026-12-05", false],
      ["2026-12-06", false],
    ]);
  });
  it.each([
    ["with", true],
    ["without", false],
  ] as const)(
    "a special day %s a range of its own on a weekday the season has none has hours %s",
    async (_, painted) => {
      const v = await venue();
      const period = await servicePeriod(v.departmentId);
      const fiesta = await specialDay("Fiesta", "2026-12-02");
      if (painted)
        await tx(async (t) => {
          await t.insert(openingHours).values({
            kind: "period",
            specialDayDateId: fiesta.dateId,
            departmentId: v.departmentId,
            periodId: period,
            startsAt: "13:00:00",
            endsAt: "16:00:00",
          });
        });
      expect(hours(await read())).toEqual(
        [
          "2026-11-30",
          "2026-12-01",
          "2026-12-02",
          "2026-12-03",
          "2026-12-04",
          "2026-12-05",
          "2026-12-06",
        ].map((d) => [d, d === "2026-12-02" && painted]),
      );
    },
  );
  it("an inactive department's hours do not count", async () => {
    const v = await venue();
    await seasonHours(v, await servicePeriod(v.departmentId), 2);
    expect((await read()).days[1]!.hasHours).toBe(true);
    await tx((t) =>
      t.update(departments).set({ active: false }).where(eq(departments.id, v.departmentId)),
    );
    expect((await read()).days.map((d) => d.hasHours)).toEqual(Array(7).fill(false));
  });
  it("a venue with no season names none", async () => {
    const v = await seedVenueWithStaff(suite.db);
    await tx((t) => t.delete(seasons).where(eq(seasons.id, v.seasonId)));
    const r = await read();
    expect(r.days.map((d) => d.seasonId)).toEqual(Array(7).fill(null));
    expect(r.days.map((d) => d.hasHours)).toEqual(Array(7).fill(false));
    expect(r.seasons).toEqual([]);
  });
  it.each(["department", "station"] as const)(
    "moves a switched-off %s's shifts into Not in a slot and hides its paint",
    async (kind) => {
      const v = await venue();
      const id = await add(v, {
        area: { kind, id: kind === "department" ? v.departmentId : v.stationId },
      });
      await tx((t) =>
        kind === "department"
          ? t.update(departments).set({ active: false }).where(eq(departments.id, v.departmentId))
          : t
              .update(kitchenStations)
              .set({ active: false })
              .where(eq(kitchenStations.id, v.stationId)),
      );
      const r = await read();
      expect(r.days[6]!.notInSlot).toEqual([{ shiftId: id, outsideWeek: false }]);
      expect(r.days[6]!.areas.some((a) => a.area.kind === kind)).toBe(false);
    },
  );
});

describe("the rota writes", () => {
  it("creates and attaches a draft shift, filling a business-day slot with zone offsets", async () => {
    const v = await venue();
    const id = await add(v);
    const r = await read();
    expect(r.version?.status).toBe("draft");
    expect(r.shifts[0]).toMatchObject({
      shiftId: id,
      startsAt: "2026-12-07T00:00:00Z",
      endsAt: "2026-12-07T02:00:00Z",
      startsOffsetMinutes: 60,
      endsOffsetMinutes: 60,
      businessDay: "2026-12-06",
    });
    expect(r.days[6]!.areas[0]!.match.slots[0]!.status).toEqual({
      kind: "filled",
      shiftId: id,
      outsideRole: false,
    });
  });
  it("keeps both managers' fills and shows the second shift as over", async () => {
    const v = await venue();
    const ids = await Promise.all([add(v), add(v, { personId: v.marc })]);
    const r = await read();
    expect(r.shifts.map((s) => s.shiftId).sort()).toEqual(ids.sort());
    expect(r.days[6]!.areas[0]!.match.over).toHaveLength(1);
  });
  it("refuses a nonexistent spring time and takes the earlier autumn occurrence", async () => {
    const v = await venue();
    await expect(
      add(v, { week: "2027-03-22", businessDay: "2027-03-27", startsAt: "02:00", endsAt: "04:00" }),
    ).rejects.toMatchObject({ code: "staffing.invalid", params: { field: "startsAt" } });
    expect((await read("2027-03-22")).version).toBeNull();
    const id = await add(v, {
      week: "2026-10-19",
      businessDay: "2026-10-24",
      startsAt: "02:30",
      endsAt: "04:00",
    });
    const r = await read("2026-10-19");
    expect(r.shifts.find((s) => s.shiftId === id)).toMatchObject({
      startsAt: "2026-10-25T00:30:00Z",
      startsOffsetMinutes: 120,
      endsAt: "2026-10-25T03:00:00Z",
      endsOffsetMinutes: 60,
    });
  });
  it("refuses published writes, including assignment-only edits, leaving assignments unchanged", async () => {
    const v = await venue();
    const id = await add(v);
    const r = await read();
    await tx((t) => backend.publishRoster(t, { versionId: r.version!.id }));
    await expect(add(v)).rejects.toMatchObject({ code: "roster.not_draft" });
    await expect(
      tx((t) => api.updateRotaShift(t, id, { area: { kind: "station", id: v.stationId } })),
    ).rejects.toMatchObject({ code: "roster.not_draft" });
    await expect(tx((t) => api.removeRotaShift(t, id))).rejects.toMatchObject({
      code: "roster.not_draft",
    });
    const [assignment] = await tx((t) => t.select().from(shifts).where(eq(shifts.id, id)));
    expect(assignment!.departmentId).toBe(v.departmentId);
  });
  it("assigns a draft shift, edits its person and time and removes it", async () => {
    const v = await venue();
    const id = await rawShift(v, null, "2026-12-01T08:00:00Z", "2026-12-01T12:00:00Z");
    expect(api.updateRotaShift).toBeTypeOf("function");
    await tx((t) =>
      api.updateRotaShift(t, id, {
        area: v.area,
        staffRoleId: v.staffRoleId,
        personId: v.marc,
        startsAt: "10:00",
        endsAt: "14:00",
      }),
    );
    const r = await read();
    expect(r.version?.status).toBe("draft");
    const [attached] = await tx((t) => t.select().from(shifts).where(eq(shifts.id, id)));
    expect(attached!.rosterVersionId).toBe(r.version!.id);
    expect(r.shifts.find((s) => s.shiftId === id)).toMatchObject({
      area: v.area,
      staffRoleId: v.staffRoleId,
      personId: v.marc,
      startsAt: "2026-12-01T09:00:00Z",
      endsAt: "2026-12-01T13:00:00Z",
    });
    await tx((t) => api.removeRotaShift(t, id));
    expect((await read()).shifts).toEqual([]);
    expect(await tx((t) => t.select().from(shifts).where(eq(shifts.id, id)))).toEqual([]);
  });
  it("refuses an unknown role and an inactive area without leaving a draft", async () => {
    const v = await venue();
    await expect(add(v, { staffRoleId: randomUUID() })).rejects.toMatchObject({
      code: "staff_role.not_found",
    });
    await tx((t) =>
      t.update(departments).set({ active: false }).where(eq(departments.id, v.departmentId)),
    );
    await expect(add(v)).rejects.toMatchObject({ code: "staffing_area.not_found" });
    expect((await read()).version).toBeNull();
  });
  it.each([
    { week: "2026-12-01" },
    { businessDay: "2026-12-07" },
    { startsAt: "25:00" },
    { endsAt: "bad" },
    { startsAt: "10:07" },
    { startsAt: "14:00", endsAt: "10:00" },
  ])("refuses malformed rota input %j", async (patch) => {
    const v = await venue();
    await expect(add(v, patch)).rejects.toMatchObject({ code: "staffing.invalid" });
    expect((await read()).version).toBeNull();
  });
});

describe("a shift's revision", () => {
  it("is the same on every read, and changes with each thing the shift window edits", async () => {
    const v = await venue();
    const id = await add(v);
    const revision = async () => (await read()).shifts.find((s) => s.shiftId === id)!.revision;
    const [cook] = await tx((t) => t.insert(staffRoles).values({ name: "Cook" }).returning());
    const seen = [await revision()];
    expect(seen[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(await revision()).toBe(seen[0]);
    for (const change of [
      { personId: v.marc },
      { departmentId: null, stationId: v.stationId },
      { staffRoleId: cook!.id },
      { startsAt: "2026-12-07T00:15:00Z" },
      { startsOffsetMinutes: 120 },
      { endsAt: "2026-12-07T01:45:00Z" },
      { endsOffsetMinutes: 120 },
      { setupMinutes: 15 },
      { cleanupMinutes: 15 },
      { setupNote: "Chairs" },
      { cleanupNote: "Chairs" },
    ]) {
      await tx((t) => t.update(shifts).set(change).where(eq(shifts.id, id)));
      seen.push(await revision());
    }
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe("reviewed Rota boundaries", () => {
  it("refuses both an edit and deletion of a shift in a published week", async () => {
    const v = await venue();
    const version = await tx((t) => backend.createRosterVersion(t, { period: "2026-11-30" }));
    await tx((t) => backend.publishRoster(t, { versionId: version }));
    const id = await rawShift(v, version, "2026-12-01T08:00:00Z", "2026-12-01T12:00:00Z");
    expect((await read()).shifts.map((s) => s.shiftId)).toContain(id);
    await expect(
      tx((t) => api.updateRotaShift(t, id, { area: v.area, staffRoleId: v.staffRoleId })),
    ).rejects.toMatchObject({ code: "roster.not_draft", params: { rosterVersionId: version } });
    await expect(tx((t) => api.removeRotaShift(t, id))).rejects.toMatchObject({
      code: "roster.not_draft",
      params: { rosterVersionId: version },
    });
    expect((await read()).shifts.map((s) => s.shiftId)).toContain(id);
  });
  it("leaves an empty patch and its existing draft week unchanged", async () => {
    const v = await venue();
    const id = await rawShift(v, null, "2026-12-01T08:00:00Z", "2026-12-01T12:00:00Z");
    const before = await tx((t) => t.select().from(shifts).where(eq(shifts.id, id)));
    const version = (await read()).version;
    await tx((t) => api.updateRotaShift(t, id, {}));
    expect((await read()).version).toEqual(version);
    expect(await tx((t) => t.select().from(shifts).where(eq(shifts.id, id)))).toEqual(before);
    await tx((t) => api.removeRotaShift(t, id));
    expect((await read()).shifts).toEqual([]);
  });
  it("shares the week across contracts but counts a first contract in full", async () => {
    const v = await venue();
    await tx(async (t) => {
      await t
        .update(employments)
        .set({ endDate: "2026-12-02" })
        .where(eq(employments.personId, v.ana));
      for (const personId of [v.ana, v.marc]) {
        const [contract] = await t
          .insert(employments)
          .values({
            personId,
            startDate: "2026-12-03",
          })
          .returning();
        await t.insert(employmentTerms).values([
          {
            employmentId: contract!.id,
            startsOn: contract!.startDate,
            fullTime: false,
            minutesPerWeek: 1200,
          },
          {
            employmentId: contract!.id,
            startsOn: "2026-12-07",
            fullTime: false,
            minutesPerWeek: 1800,
          },
        ]);
      }
    });
    const minutes = async (week: string) =>
      (await read(week)).people
        .filter((p) => p.personId === v.ana || p.personId === v.marc)
        .map((p) => p.contractedMinutes);
    expect(await minutes("2026-11-30")).toEqual([1714, 1200]);
    expect(await minutes("2026-12-07")).toEqual([1800, 1800]);
    await tx(async (t) => {
      const [contract] = await t.select().from(employments).where(eq(employments.personId, v.marc));
      await t.insert(employmentTerms).values({
        employmentId: contract!.id,
        startsOn: "2026-12-05",
        fullTime: false,
        minutesPerWeek: 1800,
      });
    });
    expect(await minutes("2026-11-30")).toEqual([1714, 1500]);
    await tx((t) =>
      t
        .update(employments)
        .set({ endDate: "2026-12-01" })
        .where(eq(employments.endDate, "2026-12-02")),
    );
    expect(await minutes("2026-11-30")).toEqual([1600, 1500]);
  });
  it("marks a person outside the staff role, distinguishes a first draft and omits an ended contract", async () => {
    const v = await venue();
    const id = await add(v, { personId: v.marc });
    await tx(async (t) => {
      const [ended] = await t
        .insert(employments)
        .values({
          personId: v.marc,
          startDate: "2026-01-01",
          endDate: "2026-11-29",
        })
        .returning();
      await t.insert(employmentTerms).values({
        employmentId: ended!.id,
        startsOn: ended!.startDate,
        fullTime: false,
        minutesPerWeek: 1200,
      });
    });
    const r = await read();
    expect(r.days[6]!.areas[0]!.match.slots[0]!.status).toEqual({
      kind: "filled",
      shiftId: id,
      outsideRole: true,
    });
    expect(r.version).toMatchObject({ status: "draft", changedSincePublished: false });
    const marc = r.people.find((p) => p.personId === v.marc)!;
    expect(marc.contractedMinutes).toBeNull();
    expect(marc.contractOutsideWeek).toBe(true);
  });
});

describe("the approved calendar-week limit", () => {
  it("keeps an edited draft early-Monday shift visible as previous-week overflow in its calendar week", async () => {
    const v = await venue();
    const id = await rawShift(v, null, "2026-12-06T23:30:00Z", "2026-12-07T02:00:00Z");
    await tx((t) => api.updateRotaShift(t, id, { area: v.area, staffRoleId: v.staffRoleId }));
    const previous = await read();
    expect(previous.shifts).toEqual([]);
    expect(previous.days[6]!.areas[0]!.match.slots[0]!.status).toEqual({ kind: "unfilled" });
    const next = await read("2026-12-07");
    expect(next.days[0]!.notInSlot).toEqual([{ shiftId: id, outsideWeek: true }]);
    expect(next.shifts[0]!.businessDay).toBe("2026-12-06");
  });
});

describe("changing a published rota week", () => {
  it("copies assignments with the shifts and pending swaps, preserving staff's published shifts until publication", async () => {
    const v = await venue();
    const shiftId = await add(v, { businessDay: "2026-12-01", startsAt: "09:00", endsAt: "15:00" });
    const original = (await read()).version!.id;
    await tx((t) => backend.publishRoster(t, { versionId: original }));
    const swapId = randomUUID(),
      decided = randomUUID();
    await tx(async (t) => {
      await t.insert(shiftSwaps).values([
        { id: swapId, requestedByPersonId: v.ana, fromShiftId: shiftId, toPersonId: v.marc },
        {
          id: decided,
          requestedByPersonId: v.ana,
          fromShiftId: shiftId,
          toPersonId: v.marc,
          status: "rejected",
        },
      ]);
    });
    expect(api.changeRotaWeek).toBeTypeOf("function");
    const result = await tx((t) => api.changeRotaWeek(t, "2026-11-30"));
    const copied = await read(),
      copyId = copied.shifts[0]!.shiftId;
    expect(copyId).not.toBe(shiftId);
    expect(copied.version).toEqual({
      id: result.versionId,
      status: "draft",
      changedSincePublished: true,
    });
    expect(copied.shifts[0]).toMatchObject({
      personId: v.ana,
      area: v.area,
      staffRoleId: v.staffRoleId,
      startsAt: "2026-12-01T08:00:00Z",
      endsAt: "2026-12-01T14:00:00Z",
    });
    expect(result.openSwaps).toEqual([{ swapId, fromShiftId: copyId }]);
    expect(copied.openSwaps).toEqual([{ swapId, fromShiftId: copyId, toShiftId: null }]);
    expect(
      await tx((t) =>
        t
          .select({ from: shiftSwaps.fromShiftId })
          .from(shiftSwaps)
          .where(eq(shiftSwaps.id, decided)),
      ),
    ).toEqual([{ from: shiftId }]);
    const own = () =>
      tx((t) => listShiftsForPerson(t, { personId: v.ana, from: "2026-11-30", to: "2026-12-07" }));
    expect((await own()).map((s) => s.id)).toEqual([shiftId]);
    await tx((t) => api.updateRotaShift(t, copyId, { endsAt: "16:00" }));
    expect((await own()).map((s) => s.id)).toEqual([shiftId]);
    await tx((t) => backend.publishRoster(t, { versionId: result.versionId }));
    expect((await own()).map((s) => s.id)).toEqual([copyId]);
  });
  it("copies a week's shifts and assignments in as many database calls, whatever the week's size", async () => {
    const v = await venue();
    const cook = await tx(async (t) => {
      const [r] = await t.insert(staffRoles).values({ name: "Cook" }).returning();
      return r!.id;
    });
    const station: AreaRef = { kind: "station", id: v.stationId };
    const originals = [
      await add(v, { businessDay: "2026-12-01" }),
      await add(v, { businessDay: "2026-12-02", area: station, staffRoleId: cook }),
      await add(v, { businessDay: "2026-12-03", area: station }),
    ];
    const draft = (await read()).version!.id;
    const unassigned = await rawShift(v, draft, "2026-12-04T08:00:00Z", "2026-12-04T12:00:00Z");
    await tx((t) => backend.publishRoster(t, { versionId: draft }));
    await add(v, { week: "2026-12-07", businessDay: "2026-12-08" });
    const single = (await read("2026-12-07")).version!.id;
    await tx((t) => backend.publishRoster(t, { versionId: single }));
    const assignments = () =>
      tx((t) =>
        t
          .select({
            shiftId: shifts.id,
            staffRoleId: shifts.staffRoleId,
            departmentId: shifts.departmentId,
            stationId: shifts.stationId,
          })
          .from(shifts)
          .where(isNotNull(shifts.staffRoleId))
          .then((rows) => Object.fromEntries(rows.map((r) => [r.shiftId, r]))),
      );
    const before = await assignments();
    const callsFor = (week: string) =>
      tx(async (t) => {
        const methods = ["select", "selectDistinct", "insert", "update", "delete"] as const;
        const raw = ["execute", "run", "all", "get", "values"] as const;
        const spies = [...methods, ...raw].map((method) => vi.spyOn(t, method));
        try {
          await api.changeRotaWeek(t, week);
          return spies.reduce((n, spy) => n + spy.mock.calls.length, 0);
        } finally {
          for (const spy of spies) spy.mockRestore();
        }
      });
    expect(await callsFor("2026-11-30")).toBe(await callsFor("2026-12-07"));
    const copied = (await read()).shifts;
    expect(copied).toHaveLength(4);
    const byDay = Object.fromEntries(copied.map((s) => [s.businessDay, s]));
    expect(byDay["2026-12-01"]).toMatchObject({ area: v.area, staffRoleId: v.staffRoleId });
    expect(byDay["2026-12-02"]).toMatchObject({ area: station, staffRoleId: cook });
    expect(byDay["2026-12-03"]).toMatchObject({ area: station, staffRoleId: v.staffRoleId });
    expect(byDay["2026-12-04"]).toMatchObject({ area: null, staffRoleId: null });
    for (const s of copied) expect([...originals, unassigned]).not.toContain(s.shiftId);
    const after = await assignments();
    for (const id of [...originals, unassigned]) expect(after[id]).toEqual(before[id]);
    expect(after[unassigned]).toBeUndefined();
    for (const s of copied.filter((c) => c.businessDay !== "2026-12-04"))
      expect(after[s.shiftId]).toMatchObject({ shiftId: s.shiftId });
  });
  it("does not create a draft for an invalid week, a missing published week or an existing draft", async () => {
    const v = await venue();
    expect(api.changeRotaWeek).toBeTypeOf("function");
    await expect(tx((t) => api.changeRotaWeek(t, "2026-12-01"))).rejects.toMatchObject({
      code: "staffing.invalid",
      params: { field: "week" },
    });
    await expect(tx((t) => api.changeRotaWeek(t, "2026-11-30"))).rejects.toMatchObject({
      code: "staffing.invalid",
      params: { field: "week" },
    });
    await add(v);
    await expect(tx((t) => api.changeRotaWeek(t, "2026-11-30"))).rejects.toMatchObject({
      code: "roster.draft_exists",
    });
  });
});

describe("copying an unassigned shift", () => {
  it("keeps a copied unassigned shift under Not in a slot without inventing an assignment", async () => {
    const v = await venue();
    const versionId = await tx((t) => backend.createRosterVersion(t, { period: "2026-11-30" }));
    const original = await rawShift(v, versionId, "2026-12-01T08:00:00Z", "2026-12-01T12:00:00Z");
    await tx((t) => backend.publishRoster(t, { versionId }));
    await tx((t) => api.changeRotaWeek(t, "2026-11-30"));
    const copied = await read();
    expect(copied.shifts).toHaveLength(1);
    expect(copied.shifts[0]!.shiftId).not.toBe(original);
    expect(copied.shifts[0]).toMatchObject({ area: null, staffRoleId: null });
    expect(copied.days[1]!.notInSlot).toEqual([
      { shiftId: copied.shifts[0]!.shiftId, outsideWeek: false },
    ]);
  });
});

it("adding a shift to a slot writes its role and area on the shift", async () => {
  const v = await venue();
  const shiftId = await add(v);
  expect(
    await tx((t) =>
      t
        .select({
          staffRoleId: shifts.staffRoleId,
          departmentId: shifts.departmentId,
          stationId: shifts.stationId,
        })
        .from(shifts)
        .where(eq(shifts.id, shiftId)),
    ),
  ).toEqual([
    {
      staffRoleId: v.staffRoleId,
      departmentId: v.departmentId,
      stationId: null,
    },
  ]);
});

it("moving a shift from a department to a station clears the department", async () => {
  const v = await venue();
  const shiftId = await add(v);
  await tx((t) => api.updateRotaShift(t, shiftId, { area: { kind: "station", id: v.stationId } }));
  expect(
    await tx((t) =>
      t
        .select({
          staffRoleId: shifts.staffRoleId,
          departmentId: shifts.departmentId,
          stationId: shifts.stationId,
        })
        .from(shifts)
        .where(eq(shifts.id, shiftId)),
    ),
  ).toEqual([
    {
      staffRoleId: v.staffRoleId,
      departmentId: null,
      stationId: v.stationId,
    },
  ]);
});

describe("copy previous week", () => {
  const week = "2026-12-07";
  const copy = (personId: string) => tx((t) => staffing.copyPreviousWeek(t, week, personId));

  it("keeps the assigned work through repaint, Change this week and Copy previous week", async () => {
    const v = await venue();
    await seasonHours(v, await servicePeriod(v.departmentId), 0);
    const work = {
      setupMinutes: 30,
      setupNote: "Open",
      cleanupMinutes: 60,
      cleanupNote: "Lock up",
    };
    await add(v, work);
    await tx((t) => saveSeasonStaffing(t, v.seasonId, [{ area: v.area, weekday: 0, blocks: [] }]));
    const original = await read();
    expect(original.shifts).toMatchObject([work]);
    await tx((t) => backend.publishRoster(t, { versionId: original.version!.id }));
    await tx((t) => api.changeRotaWeek(t, "2026-11-30"));
    const draft = (await read()).shifts[0]!;
    expect(draft).toMatchObject(work);
    await tx((t) =>
      api.updateRotaShift(t, draft.shiftId, {
        setupMinutes: 0,
        setupNote: "",
        cleanupNote: "Sweep",
      }),
    );
    expect((await read()).shifts).toMatchObject([
      { setupMinutes: 0, cleanupMinutes: 60, cleanupNote: "Sweep" },
    ]);
    expect((await read()).shifts[0]!.setupNote).toBeUndefined();
    await copy(v.ana);
    expect((await read(week)).shifts).toMatchObject([work]);
  });

  it("keeps notice when only the role changes and starts the next week without notice", async () => {
    const v = await venue();
    await add(v);
    const versionId = (await read()).version!.id;
    await tx((t) => backend.publishRoster(t, { versionId }));
    const published = await tx((t) => backend.getRosterVersion(t, { versionId }));
    expect(published.publishedAt).toEqual(expect.any(String));
    await tx((t) => api.changeRotaWeek(t, "2026-11-30"));
    const shiftId = (await read()).shifts[0]!.shiftId;
    const [role] = await suite.db.insert(staffRoles).values({ name: "Host" }).returning();
    await tx((t) => api.updateRotaShift(t, shiftId, { staffRoleId: role!.id }));
    expect(await suite.db.select().from(shifts).where(eq(shifts.id, shiftId))).toMatchObject([
      { staffRoleId: role!.id, announcedAt: published.publishedAt },
    ]);
    await copy(v.ana);
    const copied = (await read(week)).shifts[0]!;
    expect(await suite.db.select().from(shifts).where(eq(shifts.id, copied.shiftId))).toMatchObject(
      [{ announcedAt: null }],
    );
  });

  it("uses the published shifts across areas even while they are being changed, once and as draft", async () => {
    const v = await venue();
    expect((await read(week)).previousWeekHasShifts).toBe(false);
    await seasonHours(v, await servicePeriod(v.departmentId), 0);
    await add(v);
    const station = { kind: "station" as const, id: v.stationId };
    await add(v, { personId: v.marc, area: station, startsAt: "12:00", endsAt: "16:00" });
    const original = (await read()).version!.id;
    await tx((t) => backend.publishRoster(t, { versionId: original }));
    await tx((t) => api.changeRotaWeek(t, "2026-11-30"));
    for (const shift of (await read()).shifts)
      await tx((t) => api.removeRotaShift(t, shift.shiftId));
    await expect(
      tx((t) => staffing.copyPreviousWeek(t, "2026-11-30", v.ana)),
    ).rejects.toMatchObject({ code: "roster.not_draft" });
    expect((await read(week)).previousWeekHasShifts).toBe(true);
    expect(await copy(v.ana)).toEqual({ leftOut: [] });
    const result = await read(week);
    expect(result.version).toMatchObject({ status: "draft", changedSincePublished: false });
    expect(
      await suite.db.select().from(activityLog).where(eq(activityLog.kind, "roster.week_copied")),
    ).toMatchObject([
      { personId: v.ana, subjectId: result.version!.id, data: { week, shifts: 2 } },
    ]);
    expect(result.shifts).toMatchObject([
      {
        personId: v.marc,
        area: station,
        staffRoleId: v.staffRoleId,
        businessDay: "2026-12-13",
        startsAt: "2026-12-13T11:00:00Z",
        endsAt: "2026-12-13T15:00:00Z",
      },
      {
        personId: v.ana,
        area: v.area,
        businessDay: "2026-12-13",
        startsAt: "2026-12-14T00:00:00Z",
      },
    ]);
    await expect(copy(v.ana)).rejects.toMatchObject({ code: "roster.week_not_empty" });
    await tx((t) => backend.publishRoster(t, { versionId: result.version!.id }));
    await expect(copy(v.ana)).rejects.toMatchObject({ code: "roster.not_draft" });
  });

  it("names pending and disabled accounts without saving their shifts", async () => {
    const v = await venue();
    await add(v);
    await add(v, { personId: v.marc, startsAt: "16:00", endsAt: "21:00" });
    await tx(async (t) => {
      await t.update(persons).set({ status: "pending" }).where(eq(persons.id, v.ana));
      await t.update(persons).set({ status: "suspended" }).where(eq(persons.id, v.marc));
    });
    expect((await copy(v.ana)).leftOut).toMatchObject([
      { personId: v.marc, name: expect.stringMatching(/^Marc /), reason: "disabled" },
      { personId: v.ana, name: expect.stringMatching(/^Ana /), reason: "pending" },
    ]);
    expect((await read(week)).shifts).toEqual([]);
  });
  it.each(["role", "area"])("names a removed %s and leaves its place empty", async (removed) => {
    const v = await venue();
    await add(v);
    await seasonHours(v, await servicePeriod(v.departmentId), 0);
    if (removed === "area")
      await tx((t) =>
        t.update(departments).set({ active: false }).where(eq(departments.id, v.departmentId)),
      );
    else await tx((t) => deleteStaffRole(t, v.staffRoleId, { personId: null }));
    expect((await copy(v.ana)).leftOut).toMatchObject([
      { personId: v.ana, reason: "removed", startsOn: "2026-12-13", endsOn: "2026-12-13" },
    ]);
    expect((await read(week)).shifts).toEqual([]);
  });
  it("keeps local noon across spring forward and skips a missing local time", async () => {
    const v = await venue();
    const source = { week: "2026-03-16", businessDay: "2026-03-22" };
    await add(v, { ...source, startsAt: "12:00", endsAt: "16:00" });
    await add(v, { ...source, businessDay: "2026-03-21", startsAt: "02:00", endsAt: "04:00" });
    await specialDay("Open Saturday", "2026-03-28");
    await specialDay("Open Sunday", "2026-03-29");
    await tx((t) => staffing.copyPreviousWeek(t, "2026-03-23", v.ana));
    expect((await read("2026-03-23")).shifts).toMatchObject([
      { personId: v.ana, startsAt: "2026-03-29T10:00:00Z", endsAt: "2026-03-29T14:00:00Z" },
    ]);
  });
  it("reports a copied shift whose setup and cleanup no longer fit after the spring clock change", async () => {
    const v = await venue();
    await add(v, {
      week: "2026-03-16",
      businessDay: "2026-03-21",
      startsAt: "01:00",
      endsAt: "04:00",
      setupMinutes: 60,
      cleanupMinutes: 90,
    });
    await specialDay("Open Saturday", "2026-03-28");
    const result = await tx((t) => staffing.copyPreviousWeek(t, "2026-03-23", v.ana));
    expect(result.leftOut).toMatchObject([
      { personId: v.ana, reason: "hours", startsOn: "2026-03-28" },
    ]);
    expect(await read("2026-03-23")).toMatchObject({ version: null, shifts: [] });
  });
  it("names the Saturday closer whose 02:00 end disappears on 28 March", async () => {
    const v = await venue();
    await add(v, {
      week: "2027-03-15",
      businessDay: "2027-03-20",
      startsAt: "18:00",
      endsAt: "02:00",
    });
    await specialDay("Open Saturday", "2027-03-27");
    const result = await tx((t) => staffing.copyPreviousWeek(t, "2027-03-22", v.ana));
    expect(result.leftOut).toMatchObject([
      { personId: v.ana, reason: "hours", startsOn: "2027-03-27", endsOn: "2027-03-27" },
    ]);
    expect((await read("2027-03-22")).shifts).toEqual([]);
  });
  it("keeps Sunday morning on Sunday and reports a shift spanning the new day start", async () => {
    const v = await venue();
    await tx(async (t) => {
      await seedBusinessDay(t, { dayCutover: "04:00" });
      await t
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: week, dayCutover: "02:00:00" });
    });
    await add(v, { businessDay: "2026-12-05", startsAt: "02:30", endsAt: "03:30" });
    await add(v, { personId: v.marc, startsAt: "22:00", endsAt: "03:00" });
    await specialDay("Open Saturday", "2026-12-12");
    await specialDay("Open Sunday", "2026-12-13");
    const result = await copy(v.ana);
    expect((await read(week)).shifts).toMatchObject([
      { personId: v.ana, businessDay: "2026-12-13", startsAt: "2026-12-13T01:30:00Z" },
    ]);
    expect(result.leftOut).toMatchObject([
      { personId: v.marc, reason: "hours", startsOn: "2026-12-13" },
    ]);
  });
  it.each([false, true])(
    "never puts a Sunday shift on Saturday when the day starts later (Saturday open: %s)",
    async (open) => {
      const v = await venue();
      await tx(async (t) => {
        await seedBusinessDay(t, { dayCutover: "02:00" });
        await t
          .insert(dayCutoverChanges)
          .values({ effectiveBusinessDay: "2026-12-13", dayCutover: "04:00:00" });
      });
      await add(v, { startsAt: "03:00", endsAt: "08:00" });
      if (open) await specialDay("Open Saturday", "2026-12-12");
      const result = await copy(v.ana);
      expect((await read(week)).shifts).toEqual([]);
      expect(result.leftOut).toMatchObject(
        open ? [{ personId: v.ana, reason: "hours", startsOn: "2026-12-13" }] : [],
      );
    },
  );
  it("clips leave that began before Monday and skips an ordinary closed day", async () => {
    const v = await venue();
    await add(v, { businessDay: "2026-12-01", startsAt: "12:00", endsAt: "16:00" });
    await add(v, { businessDay: "2026-12-02", personId: v.marc });
    await seasonHours(v, await servicePeriod(v.departmentId), 2);
    await tx((t) =>
      t.insert(absences).values({
        personId: v.ana,
        kind: "holiday",
        startsOn: "2026-12-05",
        endsOn: "2026-12-08",
        status: "approved",
      }),
    );
    expect((await copy(v.ana)).leftOut).toMatchObject([
      { personId: v.ana, reason: "leave", startsOn: week, endsOn: "2026-12-08" },
    ]);
    expect((await read(week)).shifts).toEqual([]);
  });
  it("skips approved leave clipped to this week, closed days, but keeps pending leave", async () => {
    const v = await venue();
    await add(v);
    await add(v, { personId: v.marc });
    await add(v, { businessDay: "2026-11-30" });
    await specialDay("Closed", "2026-12-07", true);
    await tx(async (t) => {
      await t.insert(absences).values([
        {
          personId: v.ana,
          kind: "holiday",
          startsOn: "2026-12-11",
          endsOn: "2026-12-15",
          status: "approved",
        },
        { personId: v.marc, kind: "holiday", startsOn: "2026-12-13", endsOn: "2026-12-13" },
      ]);
    });
    expect((await read(week)).previousWeekHasShifts).toBe(true);
    expect((await copy(v.ana)).leftOut).toMatchObject([
      { personId: v.ana, reason: "leave", startsOn: "2026-12-11", endsOn: "2026-12-13" },
    ]);
    expect((await read(week)).shifts).toMatchObject([{ personId: v.marc }]);
  });
});
