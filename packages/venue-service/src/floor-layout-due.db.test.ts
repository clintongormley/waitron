import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createMenu } from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  floorPlanSets,
  menuPeriods,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import type { ZoneFloorLayout } from "@waitron/module";
import { floorBookingWindows, seatBookingWindow } from "./floor-layout-due.js";
import { addFloorPlanSet } from "./floor-plan-set-store.js";
import { localTimeOccurrences } from "./hours-occurrences.js";
import { replaceMenuWeek, saveMenuPeriod } from "./menu-timetable.js";
import { configureZone, createDepartment } from "./operations.js";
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

async function fixture(dinnerEnd = "23:00", repeatLunch = false) {
  return run(async (tx) => {
    await seedVenue(tx, {
      name: "Venue",
      invoiceLocales: ["en-GB"],
      timeZone: "Europe/Madrid",
      dayCutover: "06:00:00",
    });
    const cfg = {};
    const restaurant = (await createDepartment(tx, { name: "Restaurant" })).id;
    const bar = (await createDepartment(tx, { name: "Bar" })).id;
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
                { periodId: repeatLunch ? lunch : dinner, startsAt: "20:00", endsAt: dinnerEnd },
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

describe("booking warning window", () => {
  it("checks the current service, the next two hours and what is already due without a saved plan", async () => {
    const f = await fixture();
    await run(async (tx) => {
      await tx
        .update(menuPeriods)
        .set({ floorPlanSetId: null })
        .where(eq(menuPeriods.departmentId, f.restaurant));
      await tx.delete(floorPlanSets).where(eq(floorPlanSets.departmentId, f.restaurant));
    });
    const check = async (now: string) => {
      const window = await run((tx) => seatBookingWindow(tx, f.restaurant, at(now)));
      return ["13:29", "13:30", "14:59", "15:00", "20:00", "20:01"].filter((time) =>
        window?.includes(FRIDAY, time),
      );
    };
    expect(await check("14:00")).toEqual(["13:29", "13:30", "14:59", "15:00"]);
    const lunch = ["13:29", "13:30", "14:59", "15:00"];
    expect(await check("18:00")).toEqual(lunch);
    expect(await check("18:30")).toEqual([...lunch, "20:00", "20:01"]);
  });

  it("includes every Lunch booking, however late, and stops at the end of Lunch", async () => {
    const f = await fixture();
    const windows = await run((tx) => floorBookingWindows(tx, f.restaurant, at("14:00")));
    const window = windows.get(f.standard);
    expect(window).toBeDefined();
    expect(
      ["11:59", "12:00", "14:40", "15:00", "20:00"].filter((time) =>
        window!.includes(FRIDAY, time),
      ),
    ).toEqual(["12:00", "14:40"]);
  });

  it("counts every booking already due on the floor's own layout, but not on a saved one", async () => {
    const f = await fixture();
    const now = at("20:30");
    const occurrence = key(f.restaurant, FRIDAY, f.dinner, "20:00");
    const included = (window: Awaited<ReturnType<typeof seatBookingWindow>>) =>
      ["05:59", "14:40", "20:00", "20:31", "23:00"].filter((time) =>
        window!.includes(FRIDAY, time),
      );
    const [saved, onFloor, edited] = await run(async (tx) => [
      await floorBookingWindows(tx, f.restaurant, now),
      await floorBookingWindows(tx, f.restaurant, now, { setId: f.dinnerSet, occurrence }),
      // The timetable changed after this layout was applied, so its service is no longer there.
      await floorBookingWindows(tx, f.restaurant, now, { setId: f.dinnerSet, occurrence: null }),
    ]);
    expect(included(saved!.get(f.dinnerSet))).toEqual(["20:00", "20:31"]);
    expect(included(onFloor!.get(f.dinnerSet))).toEqual(["14:40", "20:00", "20:31"]);
    expect(included(edited!.get(f.dinnerSet))).toEqual(["14:40", "20:00"]);
  });

  it("looks at Dinner when setting up between periods, through midnight", async () => {
    const f = await fixture("02:00");
    const windows = await run((tx) => floorBookingWindows(tx, f.restaurant, at("16:00")));
    const window = windows.get(f.dinnerSet);
    expect(window).toBeDefined();
    expect(window!.includes(FRIDAY, "19:59")).toBe(false);
    expect(window!.includes(FRIDAY, "20:00")).toBe(true);
    expect(window!.includes("2026-10-10", "01:59")).toBe(true);
    expect(window!.includes("2026-10-10", "02:00")).toBe(false);
  });

  it("includes both services when they use the same saved layout", async () => {
    const f = await fixture();
    await run(async (tx) => {
      await tx
        .update(menuPeriods)
        .set({ floorPlanSetId: f.standard })
        .where(eq(menuPeriods.id, f.dinner));
    });
    const windows = await run((tx) => floorBookingWindows(tx, f.restaurant, at("14:00")));
    const window = windows.get(f.standard);
    expect(["14:40", "16:00", "21:30"].filter((time) => window!.includes(FRIDAY, time))).toEqual([
      "14:40",
      "21:30",
    ]);
  });

  it("ends at the business-day boundary when there is no service", async () => {
    const f = await fixture();
    const windows = await run((tx) => floorBookingWindows(tx, f.restaurant, at("14:00", SUNDAY)));
    const window = windows.get(f.standard);
    expect(window).toBeDefined();
    expect(window!.includes("2026-10-12", "05:59")).toBe(true);
    expect(window!.includes("2026-10-12", "06:00")).toBe(false);
  });

  it("keeps the recorded untimed layout's booking window when the default changes", async () => {
    const f = await fixture();
    const now = at("14:00", SUNDAY);
    const configured = await run((tx) => floorBookingWindows(tx, f.restaurant, now));
    expect(configured.has(f.dinnerSet)).toBe(false);

    const recorded = await run((tx) =>
      floorBookingWindows(tx, f.restaurant, now, { setId: f.dinnerSet, occurrence: null }),
    );
    expect(recorded.get(f.dinnerSet)?.includes(SUNDAY, "14:40")).toBe(true);
    expect(recorded.has(f.standard)).toBe(false);
  });
});

describe("which floor layout is due", () => {
  it("skips layout reads until a later service is running", async () => {
    const f = await fixture();
    const zones = [
      {
        zoneId: f.zones.dining,
        recordedOccurrence: key(f.restaurant, FRIDAY, f.lunch, "12:00"),
        recordedSetId: f.standard,
        resetForStartedPeriod: true,
      },
    ];
    await run(async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        for (const time of ["14:00", "16:00"]) {
          const current = await VENUE_SERVICE.dueFloorLayouts(tx, zones, at(time));
          expect(current.get(f.zones.dining)?.due.setId ?? null).toBeNull();
        }
        const queriedSets = () =>
          spy.mock.calls.some(([q]) =>
            (q as unknown as { sql: string }).sql.includes('from "floor_plan_sets"'),
          );
        expect(queriedSets()).toBe(false);
        const dinner = await VENUE_SERVICE.dueFloorLayouts(tx, zones, at("20:00"));
        expect(dinner.get(f.zones.dining)?.due).toMatchObject({
          setId: f.dinnerSet,
          occurrence: key(f.restaurant, FRIDAY, f.dinner, "20:00"),
        });
        expect(queriedSets()).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it("keeps the edited service's layout until it runs again after a gap", async () => {
    const f = await fixture("23:00", true);
    const zones = [
      {
        zoneId: f.zones.dining,
        recordedOccurrence: key(f.restaurant, FRIDAY, f.lunch, "11:30"),
        resetForStartedPeriod: true,
      },
    ];
    const read = (time: string) =>
      run(async (tx) =>
        (await VENUE_SERVICE.dueFloorLayouts(tx, zones, at(time))).get(f.zones.dining),
      );
    expect((await read("14:00"))?.due.setId ?? null).toBeNull();
    expect((await read("20:00"))?.due).toMatchObject({
      setId: f.standard,
      occurrence: key(f.restaurant, FRIDAY, f.lunch, "20:00"),
    });
  });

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
