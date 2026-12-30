import { staffRoles } from "@waitron/db";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, kitchenStations, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { departments, specialDayDates, specialDays } from "@waitron/venue-service";
import { WorkforceBackend, WORKFORCE_MIGRATIONS, shifts } from "@waitron/workforce";
import { seedVenueWithStaff } from "../test/seed.js";
import { QUERY_DEPENDENCIES } from "./dashboard/live-queries.js";
import { readStaffingMonth } from "./month.js";
import { saveSeasonStaffing, saveSpecialDayStaffing } from "./paint.js";
import type { AreaRef, StaffingBlock } from "./slots.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);
const AT = new Date("2026-08-10T12:00:00Z");

const block = (staffRoleId: string, over: Partial<StaffingBlock> = {}): StaffingBlock => ({
  staffRoleId,
  headcount: 2,
  startsAt: "12:00",
  endsAt: "16:00",
  ...over,
});

/** The seeded venue with Friday paint for its department and station and Saturday paint for its
 *  department, and a three-date special day: Friday 2026-08-14 painted for the department only,
 *  Saturday 2026-08-15 closed all day with no row of its own, and Friday 2026-08-21 an empty row
 *  for the department. */
async function painted() {
  const v = await seedVenueWithStaff(suite.db);
  return inTx(async (tx) => {
    const [waiter] = await tx
      .insert(staffRoles)
      .values({ name: "Waiter" })
      .returning({ id: staffRoles.id });
    const [chef] = await tx
      .insert(staffRoles)
      .values({ name: "Head chef" })
      .returning({ id: staffRoles.id });
    const [special] = await tx
      .insert(specialDays)
      .values({ name: "Fiesta" })
      .returning({ id: specialDays.id });
    const dates = await tx
      .insert(specialDayDates)
      .values([
        { specialDayId: special!.id, date: "2026-08-14" },
        {
          specialDayId: special!.id,
          date: "2026-08-15",
          closedAllDay: true,
        },
        { specialDayId: special!.id, date: "2026-08-21" },
      ])
      .returning({ id: specialDayDates.id, date: specialDayDates.date });
    const dept: AreaRef = { kind: "department", id: v.departmentId };
    const grill: AreaRef = { kind: "station", id: v.stationId };
    const role = waiter!.id;
    // Friday's late block runs past midnight and still belongs to Friday's business day.
    await saveSeasonStaffing(tx, v.seasonId, [
      {
        area: dept,
        weekday: 5,
        blocks: [
          block(role),
          block(chef!.id, { headcount: 1, startsAt: "20:00", endsAt: "02:00" }),
        ],
      },
      { area: grill, weekday: 5, blocks: [block(role, { headcount: 4 })] },
      { area: dept, weekday: 6, blocks: [block(role, { headcount: 6 })] },
    ]);
    await saveSpecialDayStaffing(tx, special!.id, [
      {
        area: dept,
        dateId: dates.find((d) => d.date === "2026-08-14")!.id,
        blocks: [block(role, { headcount: 5 })],
      },
      { area: dept, dateId: dates.find((d) => d.date === "2026-08-21")!.id, blocks: [] },
    ]);
    return { ...v, dept, grill, specialDayId: special!.id };
  });
}

const read = () => inTx((tx) => readStaffingMonth(tx, "2026-08", AT));

/** What `fn` returned, and every table each statement it sent names after `from` or `join`. */
async function tablesRead<T>(fn: (tx: Transaction) => Promise<T>) {
  return inTx(async (tx) => {
    const session = (tx as unknown as { session: { prepareQuery: (...a: never[]) => unknown } })
      .session;
    const prepared = vi.spyOn(session, "prepareQuery");
    try {
      const result = await fn(tx);
      const tables = prepared.mock.calls.flatMap((call) =>
        [...(call[0] as { sql: string }).sql.matchAll(/\b(?:from|join) "(\w+)"/g)].map(
          (match) => match[1]!,
        ),
      );
      return { result, tables };
    } finally {
      prepared.mockRestore();
    }
  });
}

describe("readStaffingMonth", () => {
  it("carries resolved blocks and role names in the month", async () => {
    await painted();
    const month = await read();
    const blocks = (date: string) =>
      month.days.find((d) => d.date === date)!.areas.map((a) => a.blocks);
    const grill = { staffRoleName: "Waiter", headcount: 4, startsAt: "12:00", endsAt: "16:00" };
    expect(blocks("2026-08-07")).toEqual([
      [
        { staffRoleName: "Waiter", headcount: 2, startsAt: "12:00", endsAt: "16:00" },
        { staffRoleName: "Head chef", headcount: 1, startsAt: "20:00", endsAt: "02:00" },
      ],
      [grill],
    ]);
    expect(blocks("2026-08-14")).toEqual([
      [{ staffRoleName: "Waiter", headcount: 5, startsAt: "12:00", endsAt: "16:00" }],
      [grill],
    ]);
    expect(blocks("2026-08-21")).toEqual([[], [grill]]);
  });

  it("counts each painted area's slots on each business day of the month's whole weeks", async () => {
    const v = await painted();
    const month = await read();
    expect(month.month).toBe("2026-08");
    expect(month.today).toBe("2026-08-10");
    expect(month.areas).toEqual([
      { area: v.dept, name: "Dining room" },
      { area: v.grill, name: "Grill" },
    ]);
    expect(month.seasons).toEqual([
      { id: v.seasonId, name: "Summer", startsOn: "06-01", lastDay: "05-31", colour: "grey" },
    ]);
    // 2026-08-01 is a Saturday: the weeks run from Monday 2026-07-27 to Sunday 2026-09-06.
    expect(month.days).toHaveLength(42);
    expect(month.days[0]!.date).toBe("2026-07-27");
    expect(month.days.at(-1)!.date).toBe("2026-09-06");
    const day = (date: string) => month.days.find((d) => d.date === date)!;
    const friday = [
      expect.objectContaining({ area: v.dept, needed: 3, unfilled: null }),
      expect.objectContaining({ area: v.grill, needed: 4, unfilled: null }),
    ];
    expect(day("2026-07-31")).toEqual({
      date: "2026-07-31",
      inMonth: false,
      seasonId: v.seasonId,
      specialDay: null,
      closedAllDay: false,
      areas: friday,
    });
    expect(day("2026-08-07")).toEqual({ ...day("2026-07-31"), date: "2026-08-07", inMonth: true });
    expect(day("2026-08-14")).toEqual({
      date: "2026-08-14",
      inMonth: true,
      seasonId: v.seasonId,
      specialDay: { id: v.specialDayId, name: "Fiesta" },
      closedAllDay: false,
      areas: [
        expect.objectContaining({ area: v.dept, needed: 5, unfilled: null }),
        expect.objectContaining({ area: v.grill, needed: 4, unfilled: null }),
      ],
    });
    expect(day("2026-08-15")).toEqual({
      date: "2026-08-15",
      inMonth: true,
      seasonId: v.seasonId,
      specialDay: { id: v.specialDayId, name: "Fiesta" },
      closedAllDay: true,
      areas: [expect.objectContaining({ area: v.dept, needed: 6, unfilled: null })],
    });
    expect(day("2026-08-21").areas).toEqual([
      expect.objectContaining({ area: v.dept, needed: 0, unfilled: null }),
      expect.objectContaining({ area: v.grill, needed: 4, unfilled: null }),
    ]);
    const paintedDays = month.days.filter((d) => d.areas.length > 0).map((d) => d.date);
    expect(paintedDays).toEqual([
      "2026-07-31",
      "2026-08-01",
      "2026-08-07",
      "2026-08-08",
      "2026-08-14",
      "2026-08-15",
      "2026-08-21",
      "2026-08-22",
      "2026-08-28",
      "2026-08-29",
      "2026-09-04",
      "2026-09-05",
    ]);
  });

  it("reports week status for a rota starting in the previous month", async () => {
    await painted();
    await inTx((tx) => new WorkforceBackend().createRosterVersion(tx, { period: "2026-07-27" }));

    expect((await read()).weekStatus).toEqual({ "2026-07-27": "draft" });
  });

  it("marks only drafts that also have a published rota for the same week", async () => {
    await painted();
    const backend = new WorkforceBackend();
    await inTx(async (tx) => {
      for (const period of ["2026-07-27", "2026-08-03"]) {
        const versionId = await backend.createRosterVersion(tx, { period });
        await backend.publishRoster(tx, { versionId });
      }
      await backend.createRosterVersion(tx, { period: "2026-07-27" });
      await backend.createRosterVersion(tx, { period: "2026-08-10" });
    });
    expect((await read()).weeksChangedSincePublished).toEqual(["2026-07-27"]);
  });

  it("lists an active area with no paint, on no day", async () => {
    const v = await painted();
    const [pastry] = await inTx((tx) =>
      tx.insert(kitchenStations).values({ name: "Pastry" }).returning({ id: kitchenStations.id }),
    );
    const month = await read();
    const area: AreaRef = { kind: "station", id: pastry!.id };
    expect(month.areas).toEqual([
      { area: v.dept, name: "Dining room" },
      { area: v.grill, name: "Grill" },
      { area, name: "Pastry" },
    ]);
    expect(month.days.flatMap((d) => d.areas).filter((a) => a.area.id === area.id)).toEqual([]);
  });

  it("leaves out a switched-off department's paint", async () => {
    const v = await painted();
    await inTx((tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, v.departmentId)),
    );
    const month = await read();
    const friday = month.days.find((d) => d.date === "2026-08-14")!;
    expect(friday.areas).toEqual([
      expect.objectContaining({ area: v.grill, needed: 4, unfilled: null }),
    ]);
    expect(month.areas).toEqual([{ area: v.grill, name: "Grill" }]);
  });

  it("reads each table once, joins included, and not floor_zones, the holiday tables ", async () => {
    await painted();
    const { tables } = await tablesRead((tx) => readStaffingMonth(tx, "2026-08", AT));
    expect(tables).toContain("staffing_days");
    expect(tables).toContain("day_cutover_changes");
    expect(tables.filter((table, i) => tables.indexOf(table) !== i)).toEqual([]);
    for (const unshown of ["floor_zones", "holiday_geographies", "taxpayer"])
      expect(tables).not.toContain(unshown);
  });

  it("reads each table once when a repeating special day follows a public holiday, places it by that holiday, and its live query names every one of them", async () => {
    await painted();
    const semanaSanta = await inTx(async (tx) => {
      await seedVenueSettings(tx, { province: "Sevilla", city: "Sevilla" });
      const [row] = await tx
        .insert(specialDays)
        .values({ name: "Semana Santa", repeatsYearly: true })
        .returning({ id: specialDays.id });
      await tx.insert(specialDayDates).values({
        specialDayId: row!.id,
        date: "2025-04-18",
        holidayName: "Viernes Santo",
      });
      return row!.id;
    });
    const { result: month, tables } = await tablesRead((tx) =>
      readStaffingMonth(tx, "2026-04", AT),
    );
    // Viernes Santo falls on 2026-04-03, not on the saved date's 04-18.
    expect(month.days.find((d) => d.date === "2026-04-03")!.specialDay).toEqual({
      id: semanaSanta,
      name: "Semana Santa",
    });
    expect(month.days.find((d) => d.date === "2026-04-18")!.specialDay).toBeNull();
    expect(tables.filter((table, i) => tables.indexOf(table) !== i)).toEqual([]);
    for (const holidayTable of ["taxpayer", "settings"])
      expect(tables.filter((table) => table === holidayTable)).toHaveLength(1);
    const watched: readonly string[] = QUERY_DEPENDENCIES["staffing-month"];
    expect(
      tables.filter((table) => !watched.includes(table === "settings" ? "settings.venue" : table)),
    ).toEqual([]);
    for (const unshown of ["floor_zones"]) expect(tables).not.toContain(unshown);
  });
});

describe("rota counts in the staffing month", () => {
  it("counts unfilled slots only in weeks with a version, retaining the single-read budget", async () => {
    const v = await painted();
    const backend = new WorkforceBackend();
    await inTx(async (tx) => {
      const id = await backend.createRosterVersion(tx, { period: "2026-08-10" });
      const shiftId = await backend.addShift(tx, {
        versionId: id,
        personId: v.ana,
        startsAt: "2026-08-14T10:00:00Z",
        endsAt: "2026-08-14T14:00:00Z",
        startsOffsetMinutes: 120,
        endsOffsetMinutes: 120,
      });
      const [role] = await tx.select().from(staffRoles).where(eq(staffRoles.name, "Waiter"));
      await tx
        .update(shifts)
        .set({ departmentId: v.departmentId, staffRoleId: role!.id })
        .where(eq(shifts.id, shiftId));
    });
    const { result: month, tables } = await tablesRead((tx) =>
      readStaffingMonth(tx, "2026-08", AT),
    );
    expect(month.days.find((d) => d.date === "2026-08-14")!.areas).toEqual([
      expect.objectContaining({ area: v.dept, needed: 5, unfilled: 4 }),
      expect.objectContaining({ area: v.grill, needed: 4, unfilled: 4 }),
    ]);
    expect(month.days.find((d) => d.date === "2026-08-07")!.areas[0]!.unfilled).toBeNull();
    expect(tables.filter((t, i) => tables.indexOf(t) !== i)).toEqual([]);
    expect(
      tables.filter(
        (t) =>
          !(QUERY_DEPENDENCIES["staffing-month"] as readonly string[]).includes(
            t === "settings" ? "settings.venue" : t,
          ),
      ),
    ).toEqual([]);
  });
});
