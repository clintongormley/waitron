import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createMenu } from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  floorPlanSets,
  floorZones,
  menuPeriods,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import type { ZoneFloorLayout } from "@waitron/module";
import { addFloorPlanSet } from "./floor-plan-set-store.js";
import { localTimeOccurrences } from "./hours-occurrences.js";
import { replaceMenuWeek, saveMenuPeriod } from "./menu-timetable.js";
import { configureZone, createDepartment } from "./operations.js";
import { saveSpecialDay } from "./special-days.js";
import { VENUE_SERVICE } from "./service.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const FRIDAY = "2026-10-09";
const SUNDAY = "2026-10-11";
const at = (time: string, date = FRIDAY) =>
  new Date(localTimeOccurrences(date, time, "Europe/Madrid")[0]!);
const key = (departmentId: string, day: string, periodId: string, startsAt: string) =>
  JSON.stringify([departmentId, day, periodId, startsAt]);

async function newZone(tx: Transaction, name: string) {
  return (await seedZone(tx, { name })).id;
}

async function newSet(tx: Transaction, departmentId: string, name: string) {
  const row = { id: await addFloorPlanSet(tx, { departmentId, name }) };
  return row!.id;
}

async function fixture() {
  return run(async (tx) => {
    await seedVenue(tx, {
      name: "Venue",
      invoiceLocales: ["en-GB"],
      timeZone: "Europe/Madrid",
      dayCutover: "06:00:00",
    });
    const cfg = {};
    const restaurant = (await createDepartment(tx, { name: "Restaurant", orderStart: "table" })).id;
    const bar = (await createDepartment(tx, { name: "Bar", orderStart: "table" })).id;
    const dining = await newZone(tx, "Dining");
    const terrace = await newZone(tx, "Terrace");
    const garden = await newZone(tx, "Garden");
    const counter = await newZone(tx, "Counter");
    const loose = (
      await seedZone(tx, { name: "Store room", departmentId: restaurant, active: false })
    ).id;
    for (const zoneId of [dining, terrace, garden])
      await configureZone(tx, { zoneId, departmentId: restaurant });
    await configureZone(tx, { zoneId: counter, departmentId: bar });
    const menu = await createMenu(tx, { name: "Menu" });
    const period = async (name: string) =>
      (await saveMenuPeriod(tx, restaurant, { name, menuId: menu.id, staffMenuIds: [] })).id;
    const lunch = await period("Lunch");
    const dinner = await period("Dinner");
    await replaceMenuWeek(
      tx,
      restaurant,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots:
          weekday === 0
            ? []
            : [
                { periodId: lunch, startsAt: "12:00", endsAt: "15:00" },
                { periodId: dinner, startsAt: "20:00", endsAt: "23:00" },
              ],
      })),
      at("10:00"),
      1,
    );
    const standard = await newSet(tx, restaurant, "Standard");
    const dinnerSet = await newSet(tx, restaurant, "Dinner");
    await tx
      .update(menuPeriods)
      .set({ floorPlanSetId: dinnerSet })
      .where(eq(menuPeriods.id, dinner));
    return {
      cfg,
      restaurant,
      bar,
      zones: { dining, terrace, garden, counter, loose },
      lunch,
      dinner,
      standard,
      dinnerSet,
    };
  });
}

const dueOnly = (layouts: ReadonlyMap<string, ZoneFloorLayout>) =>
  new Map([...layouts].map(([zoneId, layout]) => [zoneId, layout.due]));

const due = async (
  zoneIds: readonly string[],
  moment: Date,
  recordedOccurrence: string | null = null,
) =>
  dueOnly(
    await run((tx) =>
      VENUE_SERVICE.dueFloorLayouts(
        tx,
        zoneIds.map((zoneId) => ({ zoneId, recordedOccurrence })),
        moment,
      ),
    ),
  );

it("looks up booking times by their schedule while today's floor still shows Lunch", async () => {
  const f = await fixture();
  const zoneId = f.zones.dining;
  await run(async (tx) => {
    await tx.update(floorZones).set({ todaySetId: f.standard }).where(eq(floorZones.id, zoneId));
    await saveSpecialDay(
      tx,
      null,
      {
        name: "Late dinner",
        repeatsYearly: false,
        dates: [{ date: SUNDAY, closedAllDay: false }],
        paint: [
          {
            departmentId: f.restaurant,
            date: SUNDAY,
            ranges: [{ periodId: f.dinner, startsAt: "22:00", endsAt: "02:00" }],
          },
        ],
      },
      at("10:00"),
      1,
    );
  });
  const layouts = await run((tx) =>
    VENUE_SERVICE.scheduledFloorLayouts(tx, [
      { zoneId, date: FRIDAY, time: "14:00" },
      { zoneId, date: FRIDAY, time: "16:00" },
      { zoneId, date: "2026-10-10", time: "21:00" },
      { zoneId, date: "2026-10-18", time: "14:00" },
      { zoneId, date: "2026-10-12", time: "01:00" },
      { zoneId, date: "2027-03-28", time: "02:30" },
    ]),
  );
  expect(layouts.map((layout) => layout && [layout.setId, layout.startsAt])).toEqual([
    [f.standard, new Date("2026-10-09T10:00:00Z")],
    [f.dinnerSet, new Date("2026-10-09T18:00:00Z")],
    [f.dinnerSet, new Date("2026-10-10T18:00:00Z")],
    [f.standard, null],
    [f.dinnerSet, new Date("2026-10-11T20:00:00Z")],
    undefined,
  ]);
});

describe("which floor layout is due", () => {
  it("is the default set while Lunch runs", async () => {
    const f = await fixture();
    const layouts = await due([f.zones.dining], at("14:00"));
    expect(layouts.get(f.zones.dining)).toEqual({
      setId: f.standard,
      setName: "Standard",
      occurrence: key(f.restaurant, FRIDAY, f.lunch, "12:00"),
      periodName: "Lunch",
    });
  });

  it("is Dinner's set once Lunch ends", async () => {
    const f = await fixture();
    const layouts = await due([f.zones.dining], at("16:00"));
    expect(layouts.get(f.zones.dining)).toEqual({
      setId: f.dinnerSet,
      setName: "Dinner",
      occurrence: key(f.restaurant, FRIDAY, f.dinner, "20:00"),
      periodName: "Dinner",
    });
  });

  it("keeps the recorded run's floor while it still matches", async () => {
    const f = await fixture();
    const dinnerKey = key(f.restaurant, FRIDAY, f.dinner, "20:00");
    const layouts = await due([f.zones.dining], at("14:00"), dinnerKey);
    expect(layouts.get(f.zones.dining)).toMatchObject({
      setId: f.dinnerSet,
      occurrence: dinnerKey,
    });
  });

  it("gives each department its own day", async () => {
    const f = await fixture();
    const bar = await run(async (tx) => {
      const menu = await createMenu(tx, { name: "Bar menu" });
      const period = async (name: string) =>
        (await saveMenuPeriod(tx, f.bar, { name, menuId: menu.id, staffMenuIds: [] })).id;
      const morning = await period("Morning");
      const evening = await period("Evening");
      await replaceMenuWeek(
        tx,
        f.bar,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [
            { periodId: morning, startsAt: "09:00", endsAt: "13:00" },
            { periodId: evening, startsAt: "17:00", endsAt: "23:00" },
          ],
        })),
        at("08:00"),
        1,
      );
      const standard = await newSet(tx, f.bar, "Standard");
      const late = await newSet(tx, f.bar, "Late");
      await tx.update(menuPeriods).set({ floorPlanSetId: late }).where(eq(menuPeriods.id, evening));
      return { standard, late, evening };
    });

    const layouts = await due([f.zones.dining, f.zones.counter], at("16:00"));

    expect(layouts.get(f.zones.dining)).toEqual({
      setId: f.dinnerSet,
      setName: "Dinner",
      occurrence: key(f.restaurant, FRIDAY, f.dinner, "20:00"),
      periodName: "Dinner",
    });
    expect(layouts.get(f.zones.counter)).toEqual({
      setId: bar.late,
      setName: "Late",
      occurrence: key(f.bar, FRIDAY, bar.evening, "17:00"),
      periodName: "Evening",
    });
  });

  it("follows a changed default", async () => {
    const f = await fixture();
    await run(async (tx) => {
      await tx
        .update(floorPlanSets)
        .set({ isDefault: false })
        .where(eq(floorPlanSets.id, f.standard));
      await tx
        .update(floorPlanSets)
        .set({ isDefault: true })
        .where(eq(floorPlanSets.id, f.dinnerSet));
    });
    const layouts = await due([f.zones.dining], at("14:00"));
    expect(layouts.get(f.zones.dining)).toEqual({
      setId: f.dinnerSet,
      setName: "Dinner",
      occurrence: key(f.restaurant, FRIDAY, f.lunch, "12:00"),
      periodName: "Lunch",
    });
  });

  it("is the default with no occurrence on a day with no period", async () => {
    const f = await fixture();
    const layouts = await due([f.zones.dining], at("14:00", SUNDAY));
    expect(layouts.get(f.zones.dining)).toEqual({
      setId: f.standard,
      setName: "Standard",
      occurrence: null,
      periodName: null,
    });
  });

  it("is the default with no occurrence, and reads no day, when the clock names no day", async () => {
    const f = await fixture();
    await run(async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        const layouts = dueOnly(
          await VENUE_SERVICE.dueFloorLayouts(
            tx,
            [{ zoneId: f.zones.dining, recordedOccurrence: null }],
            new Date(Number.NaN),
          ),
        );
        expect(layouts.get(f.zones.dining)).toEqual({
          setId: f.standard,
          setName: "Standard",
          occurrence: null,
          periodName: null,
        });
        const sql = spy.mock.calls.map(([q]) => (q as unknown as { sql: string }).sql);
        expect(sql.filter((q) => q.includes("json_each"))).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it("is null for an inactive zone and for a department with no set", async () => {
    const f = await fixture();
    const layouts = await due([f.zones.loose, f.zones.counter], at("14:00"));
    const none = { setId: null, setName: null, occurrence: null, periodName: null };
    expect(layouts.get(f.zones.loose)).toEqual(none);
    expect(layouts.get(f.zones.counter)).toEqual(none);
    expect(layouts.size).toBe(2);
  });

  it("has no due floor plan for a counter even when its department has a set", async () => {
    const f = await fixture();
    await run((tx) =>
      configureZone(tx, {
        zoneId: f.zones.counter,
        departmentId: f.restaurant,
        orderStart: "counter",
      }),
    );
    const layouts = await run((tx) =>
      VENUE_SERVICE.dueFloorLayouts(
        tx,
        [{ zoneId: f.zones.counter, recordedOccurrence: null }],
        at("14:00"),
      ),
    );
    expect(layouts.get(f.zones.counter)).toEqual({
      due: { setId: null, setName: null, occurrence: null, periodName: null },
      planned: false,
      recordedSetName: null,
    });
  });

  it("says whether each zone's department has a set and names the recorded set", async () => {
    const f = await fixture();
    const [barSet, gone] = await run(async (tx) => {
      const barSet = await newSet(tx, f.bar, "Bar standard");
      return [barSet, randomUUID()];
    });
    const layouts = await run((tx) =>
      VENUE_SERVICE.dueFloorLayouts(
        tx,
        [
          { zoneId: f.zones.dining, recordedOccurrence: null, recordedSetId: f.dinnerSet },
          { zoneId: f.zones.terrace, recordedOccurrence: null, recordedSetId: barSet },
          { zoneId: f.zones.garden, recordedOccurrence: null, recordedSetId: gone },
          { zoneId: f.zones.loose, recordedOccurrence: null, recordedSetId: f.standard },
          { zoneId: f.zones.counter, recordedOccurrence: null },
        ],
        at("14:00"),
      ),
    );
    const facts = (zoneId: string) => {
      const { planned, recordedSetName } = layouts.get(zoneId)!;
      return { planned, recordedSetName };
    };
    expect(facts(f.zones.dining)).toEqual({ planned: true, recordedSetName: "Dinner" });
    expect(facts(f.zones.terrace)).toEqual({ planned: true, recordedSetName: "Bar standard" });
    expect(facts(f.zones.garden)).toEqual({ planned: true, recordedSetName: null });
    expect(facts(f.zones.loose)).toEqual({ planned: false, recordedSetName: "Standard" });
    expect(facts(f.zones.counter)).toEqual({ planned: true, recordedSetName: null });
  });

  it("is not planned, and reads no set, for inactive zones with nothing recorded", async () => {
    const f = await fixture();
    await run(async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        const layouts = await VENUE_SERVICE.dueFloorLayouts(
          tx,
          [{ zoneId: f.zones.loose, recordedOccurrence: null }],
          at("14:00"),
        );
        expect(layouts.get(f.zones.loose)).toEqual({
          due: { setId: null, setName: null, occurrence: null, periodName: null },
          planned: false,
          recordedSetName: null,
        });
        const sql = spy.mock.calls.map(([q]) => (q as unknown as { sql: string }).sql);
        expect(sql.filter((q) => q.includes("floor_plan_sets"))).toEqual([]);
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockClear();
        expect((await VENUE_SERVICE.dueFloorLayouts(tx, [], at("14:00"))).size).toBe(0);
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });
  });

  it("reads neither the clock nor the day's plan again when handed the day read at that instant", async () => {
    const f = await fixture();
    await run(async (tx) => {
      const prepared = await VENUE_SERVICE.readServiceDay(tx, at("16:00"));
      expect(prepared.businessDay).toBe(FRIDAY);
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        const layouts = dueOnly(
          await VENUE_SERVICE.dueFloorLayouts(
            tx,
            [{ zoneId: f.zones.dining, recordedOccurrence: null }],
            at("16:00"),
            prepared,
          ),
        );
        expect(layouts.get(f.zones.dining)).toEqual({
          setId: f.dinnerSet,
          setName: "Dinner",
          occurrence: key(f.restaurant, FRIDAY, f.dinner, "20:00"),
          periodName: "Dinner",
        });
        const sql = spy.mock.calls.map(([q]) => (q as unknown as { sql: string }).sql);
        expect(sql.filter((q) => /from "(settings|seasons)"/.test(q))).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it("works the moment out afresh when handed a day read at another instant of the same business day", async () => {
    const f = await fixture();
    const layouts = await run(async (tx) =>
      dueOnly(
        await VENUE_SERVICE.dueFloorLayouts(
          tx,
          [{ zoneId: f.zones.dining, recordedOccurrence: null }],
          at("14:00"),
          await VENUE_SERVICE.readServiceDay(tx, at("16:00")),
        ),
      ),
    );
    expect(layouts.get(f.zones.dining)).toMatchObject({ setId: f.standard, periodName: "Lunch" });
  });

  it("reads the day afresh when handed a day read for another business day", async () => {
    const f = await fixture();
    const layouts = await run(async (tx) =>
      dueOnly(
        await VENUE_SERVICE.dueFloorLayouts(
          tx,
          [{ zoneId: f.zones.dining, recordedOccurrence: null }],
          at("14:00", SUNDAY),
          await VENUE_SERVICE.readServiceDay(tx, at("16:00")),
        ),
      ),
    );
    expect(layouts.get(f.zones.dining)).toEqual({
      setId: f.standard,
      setName: "Standard",
      occurrence: null,
      periodName: null,
    });
  });
});
