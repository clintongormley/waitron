import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import {
  addMember,
  addProductToMenu,
  addSetMenuDishes,
  createMenu,
  createCategory,
  createProduct,
  requireMenuRoot,
} from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  floorZones,
  kitchenStations,
  dayCutoverChanges,
  products,
  withTransaction,
  type Transaction,
  readVenueClock,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedActivityActor } from "@waitron/db/testing/seed.js";
import { configureZone, createDepartment } from "./operations.js";
import { replaceMenuWeek, saveMenuPeriod, updateMenuPeriod } from "./menu-timetable.js";
import { clearRoutingCell, routingModel, setRoutingCell } from "./routing-store.js";
import { replaceZoneClosedWeek } from "./zone-closed-times.js";
import { closeStationForToday } from "./station-times.js";
import { stationServiceTimes, stationsServiceTimes } from "./station-service-times.js";
import { readLastOrderChoices } from "./last-order-routing.js";
import { readSeasons } from "./seasons.js";
import * as service from "./index.js";
import { saveSpecialDay, type SpecialDayInput } from "./special-days.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const day = "2026-10-12";
const at = new Date("2026-10-10T10:00:00Z");
const tx = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const week = <T>(field: "slots" | "ranges", monday: readonly T[]) =>
  Array.from({ length: 7 }, (_, weekday) => ({ weekday, [field]: weekday === 1 ? monday : [] }));
async function fixture(db: Transaction, setMenuOnly = false) {
  await seedVenue(db, {
    name: randomUUID(),
    timeZone: "Europe/Madrid",
    dayCutover: "06:00",
    invoiceLocales: ["en-GB"],
  });
  const cfg = {};
  const department = (await createDepartment(db, { name: "Dining" })).id;
  const [terrace] = await db
    .insert(floorZones)
    .values({ orderStart: "table", ...cfg, name: "Terrace", departmentId: department })
    .returning();
  await configureZone(db, { zoneId: terrace!.id, departmentId: department });
  const stations = await db
    .insert(kitchenStations)
    .values([
      { ...cfg, name: "Bar", isDefault: true },
      { ...cfg, name: "Cocktails" },
      { ...cfg, name: "Unused" },
      { ...cfg, name: "Off", active: false },
    ])
    .returning();
  const menu = (await createMenu(db, { name: randomUUID() })).id;
  const category = (await createCategory(db, { name: randomUUID() })).id;
  const product = (
    await createProduct(db, {
      name: randomUUID(),
      categoryId: category,
      unitPrice: "3",
      pricingUnit: "each",
    })
  ).id;
  if (setMenuOnly) {
    const set = await createMenu(db, {
      name: "Lunch special",
      kind: "set_menu",
      setPrice: "14.00",
    });
    await addSetMenuDishes(db, set.id, [{ productId: product, excludedVariantIds: [] }]);
    await addMember(db, await requireMenuRoot(db, menu), { kind: "set_menu", menuId: set.id });
  } else {
    await addProductToMenu(db, { menuId: menu, productId: product });
  }
  const lunch = (
    await saveMenuPeriod(db, department, {
      name: "Lunch",
      menuId: menu,
      staffMenuIds: [],
      colour: "blue",
    })
  ).id;
  const afternoon = (
    await saveMenuPeriod(db, department, {
      name: "Afternoon",
      menuId: menu,
      staffMenuIds: [],
      colour: "green",
    })
  ).id;
  const lunchRange = { periodId: lunch, startsAt: "12:00", endsAt: "16:00" };
  await replaceMenuWeek(
    db,
    department,
    week("slots", [lunchRange, { periodId: afternoon, startsAt: "16:00", endsAt: "18:00" }]),
    at,
    1,
  );
  const station = stations[1]!.id;
  await setRoutingCell(
    db,
    { row: { kind: "category", categoryId: category }, zoneId: terrace!.id },
    { kind: "no_preparation" },
    setMenuOnly ? [] : [{ periodId: lunch, target: { kind: "station", stationId: station } }],
  );
  return {
    cfg,
    department,
    terrace: terrace!.id,
    station,
    defaultStation: stations[0]!.id,
    unused: stations[2]!.id,
    off: stations[3]!.id,
    menu,
    product,
    category,
    lunch,
    afternoon,
    lunchRange,
  };
}
const planned = (f: Awaited<ReturnType<typeof fixture>>, ranges = [f.lunchRange]) => ({
  days: [{ date: day, departments: [{ departmentId: f.department, ranges }] }],
});
const specialDay = (db: Transaction, input: SpecialDayInput) =>
  saveSpecialDay(db, null, input, at, 1);
/** A second department whose Monday 15:00-17:00 service reaches the station through its own zone. */
async function paintableTakeaway(db: Transaction, f: Awaited<ReturnType<typeof fixture>>) {
  const takeaway = (await createDepartment(db, { name: "Takeaway" })).id;
  const [counter] = await db
    .insert(floorZones)
    .values({ orderStart: "table", ...f.cfg, name: "Counter", departmentId: takeaway })
    .returning();
  await configureZone(db, { zoneId: counter!.id, departmentId: takeaway });
  const period = (
    await saveMenuPeriod(db, takeaway, {
      name: "Lunch",
      menuId: f.menu,
      staffMenuIds: [],
      colour: "blue",
    })
  ).id;
  await replaceMenuWeek(
    db,
    takeaway,
    week("slots", [{ periodId: period, startsAt: "15:00", endsAt: "17:00" }]),
    at,
    1,
  );
  await setRoutingCell(
    db,
    { row: { kind: "category", categoryId: f.category }, zoneId: counter!.id },
    { kind: "station", stationId: f.station },
  );
  return takeaway;
}
it("allows a period line for a dish sold only inside a set menu and shows its painted hours", async () =>
  tx(async (db) => {
    const f = await fixture(db, true);
    const routing = await routingModel(db, at);
    expect(routing.periods.find(({ id }) => id === f.lunch)?.productIds).toEqual([f.product]);
    await setRoutingCell(
      db,
      { row: { kind: "product", productId: f.product }, zoneId: f.terrace },
      { kind: "no_preparation" },
      [{ periodId: f.lunch, target: { kind: "station", stationId: f.station } }],
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(planned(f));
  }));

it.each([false, true])(
  "gives Afternoon priority over a Lunch extension only when Bar serves it (%s)",
  async (barServesAfternoon) =>
    tx(async (db) => {
      const f = await fixture(db);
      const bar = { kind: "station", stationId: f.defaultStation } as const;
      await updateMenuPeriod(db, f.lunch, {
        lastOrders: [
          { ...bar, minutes: 60 },
          { kind: "station", stationId: f.station, minutes: -15 },
        ],
      });
      await replaceMenuWeek(
        db,
        f.department,
        week("slots", [
          { periodId: f.lunch, startsAt: "13:00", endsAt: "15:00" },
          { periodId: f.afternoon, startsAt: "15:00", endsAt: "18:00" },
        ]),
        at,
        1,
      );
      const address = {
        row: { kind: "category", categoryId: f.category },
        zoneId: f.terrace,
      } as const;
      await setRoutingCell(db, address, bar, [
        { periodId: f.lunch, target: { kind: "station", stationId: f.station } },
        { periodId: f.afternoon, target: bar },
      ]);
      if (!barServesAfternoon) {
        const other = await createMenu(db, { name: "Afternoon menu" });
        await updateMenuPeriod(db, f.afternoon, { menuId: other.id });
      }
      expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
        planned(f, [{ periodId: f.lunch, startsAt: "13:00", endsAt: "15:00" }]),
      );
      expect(await stationServiceTimes(db, f.defaultStation, day, day)).toEqual(
        planned(
          f,
          barServesAfternoon
            ? [{ periodId: f.afternoon, startsAt: "15:00", endsAt: "18:00" }]
            : [{ periodId: f.lunch, startsAt: "15:00", endsAt: "16:00" }],
        ),
      );
    }),
);

it("offers the next station when weekly service crosses the former start of day", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await db
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: "2026-10-01", dayCutover: "04:00:00" });
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      { kind: "no_preparation" },
      [
        { periodId: f.lunch, target: { kind: "station", stationId: f.station } },
        { periodId: f.afternoon, target: { kind: "station", stationId: f.defaultStation } },
      ],
    );
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [
        { periodId: f.lunch, startsAt: "04:30", endsAt: "05:00" },
        { periodId: f.afternoon, startsAt: "05:00", endsAt: "07:00" },
        { periodId: f.afternoon, startsAt: "09:00", endsAt: "12:00" },
      ]),
      at,
      1,
    );
    const choices = await readLastOrderChoices(
      db,
      {
        departmentId: f.department,
        periodId: f.lunch,
        menuId: f.menu,
        staffMenuIds: [],
      },
      at,
    );
    expect(choices.map(({ name }) => name)).toEqual(["Bar", "Cocktails"]);
  }));

it("offers the takeover station when a period ends at the changeover", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const bar = { kind: "station", stationId: f.defaultStation } as const;
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      bar,
      [{ periodId: f.lunch, target: { kind: "station", stationId: f.station } }],
    );
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [{ periodId: f.lunch, startsAt: "20:00", endsAt: "06:00" }]),
      at,
      1,
    );
    const choices = await readLastOrderChoices(db, {
      departmentId: f.department,
      periodId: f.lunch,
      menuId: f.menu,
      staffMenuIds: [],
    });
    expect(choices.map(({ name }) => name)).toEqual(["Bar", "Cocktails"]);
  }));

it("offers the fallback in a gap and a station reached only in a special day's later period", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const bar = { kind: "station", stationId: f.defaultStation } as const;
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      { kind: "no_preparation" },
      [
        { periodId: f.lunch, target: { kind: "station", stationId: f.station } },
        { periodId: f.afternoon, target: bar },
      ],
    );
    await replaceMenuWeek(db, f.department, week("slots", []), at, 1);
    await specialDay(db, {
      name: "Afternoon break",
      repeatsYearly: false,
      dates: [{ date: day, closedAllDay: false }],
      paint: [
        {
          departmentId: f.department,
          date: day,
          ranges: [
            { periodId: f.lunch, startsAt: "13:00", endsAt: "15:00" },
            { periodId: f.afternoon, startsAt: "15:30", endsAt: "17:00" },
          ],
        },
      ],
    });
    const read = () =>
      readLastOrderChoices(db, {
        departmentId: f.department,
        periodId: f.lunch,
        menuId: f.menu,
        staffMenuIds: [],
      });
    const selects = vi.spyOn(db, "select");
    try {
      const choices = await read();
      expect(choices).toEqual([
        { ...bar, name: "Bar" },
        { kind: "station", stationId: f.station, name: "Cocktails" },
        { kind: "no_preparation", name: null },
      ]);
      const count = selects.mock.calls.length;
      await specialDay(db, {
        name: "Closed for a public holiday",
        repeatsYearly: false,
        dates: [{ date: "2026-10-13", closedAllDay: true }],
        paint: [],
      });
      selects.mockClear();
      expect(await read()).toEqual(choices);
      expect(selects).toHaveBeenCalledTimes(count);
    } finally {
      selects.mockRestore();
    }
  }));

it("clips a special day's late service at a zone closure and at the business-day end", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const bar = { kind: "station", stationId: f.defaultStation } as const;
    await updateMenuPeriod(db, f.lunch, { lastOrders: [{ ...bar, minutes: 120 }] });
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      bar,
      [{ periodId: f.lunch, target: { kind: "station", stationId: f.station } }],
    );
    await specialDay(db, {
      name: "Late service",
      repeatsYearly: false,
      dates: [{ date: day, closedAllDay: false }],
      paint: [
        {
          departmentId: f.department,
          date: day,
          ranges: [
            { periodId: null, startsAt: "06:00", endsAt: "04:00" },
            { periodId: f.lunch, startsAt: "04:00", endsAt: "05:00" },
          ],
        },
      ],
      zonePaint: [
        {
          zoneId: f.terrace,
          date: day,
          ranges: [{ kind: "closed", startsAt: "05:15", endsAt: "05:30" }],
        },
      ],
    });
    expect(await stationServiceTimes(db, f.defaultStation, day, day)).toEqual(
      planned(f, [
        { periodId: f.lunch, startsAt: "05:00", endsAt: "05:15" },
        { periodId: f.lunch, startsAt: "05:30", endsAt: "06:00" },
      ]),
    );
  }));

it("shows a special date's painted Dinner 19:00-01:00 for a station routed only during Dinner", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const dinner = (
      await saveMenuPeriod(db, f.department, {
        name: "Dinner",
        menuId: f.menu,
        staffMenuIds: [],
        colour: "red",
      })
    ).id;
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      { kind: "no_preparation" },
      [{ periodId: dinner, target: { kind: "station", stationId: f.station } }],
    );
    await specialDay(db, {
      name: "Late opening",
      repeatsYearly: false,
      dates: [{ date: day, closedAllDay: false }],
      paint: [
        {
          departmentId: f.department,
          date: day,
          ranges: [{ periodId: dinner, startsAt: "19:00", endsAt: "01:00" }],
        },
      ],
    });
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [{ periodId: dinner, startsAt: "19:00", endsAt: "01:00" }]),
    );
  }));
it("shows only Lunch when the period line sends Cocktails there only during Lunch", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(planned(f));
  }));
it("applies a special day's painted ranges and zone closures", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await specialDay(db, {
      name: "Celebration",
      repeatsYearly: false,
      dates: [{ date: day, closedAllDay: false }],
      paint: [
        {
          departmentId: f.department,
          date: day,
          ranges: [
            { periodId: null, startsAt: "12:00", endsAt: "13:00" },
            { periodId: f.lunch, startsAt: "13:00", endsAt: "17:00" },
            { periodId: null, startsAt: "17:00", endsAt: "18:00" },
          ],
        },
      ],
      zonePaint: [
        {
          zoneId: f.terrace,
          date: day,
          ranges: [{ kind: "closed", startsAt: "15:00", endsAt: "06:00" }],
        },
      ],
    });
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [{ periodId: f.lunch, startsAt: "13:00", endsAt: "15:00" }]),
    );
  }));
it("cuts Lunch at 15:00 when its only routing zone closes then", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await replaceZoneClosedWeek(
      db,
      f.terrace,
      week("ranges", [{ startsAt: "15:00", endsAt: "06:00" }]),
      1,
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [{ ...f.lunchRange, endsAt: "15:00" }]),
    );
  }));
it("unions overlapping zone shares without duplicate ranges", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const [inside] = await db
      .insert(floorZones)
      .values({ orderStart: "table", ...f.cfg, name: "Inside", departmentId: f.department })
      .returning();
    await configureZone(db, { zoneId: inside!.id, departmentId: f.department });
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: inside!.id },
      { kind: "station", stationId: f.station },
    );
    await replaceZoneClosedWeek(
      db,
      f.terrace,
      week("ranges", [{ startsAt: "14:00", endsAt: "06:00" }]),
      1,
    );
    await replaceZoneClosedWeek(
      db,
      inside!.id,
      week("ranges", [
        { startsAt: "06:00", endsAt: "13:00" },
        { startsAt: "15:00", endsAt: "06:00" },
      ]),
      1,
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [{ ...f.lunchRange, endsAt: "15:00" }]),
    );
  }));
it("keeps separate surviving segments around a zone closure", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await replaceZoneClosedWeek(
      db,
      f.terrace,
      week("ranges", [{ startsAt: "13:00", endsAt: "14:00" }]),
      1,
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [
        { ...f.lunchRange, endsAt: "13:00" },
        { ...f.lunchRange, startsAt: "14:00" },
      ]),
    );
  }));
it("shows dated default demand and respects a whole-venue closure", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await clearRoutingCell(db, {
      row: { kind: "category", categoryId: f.category },
      zoneId: f.terrace,
    });
    expect(await stationServiceTimes(db, f.defaultStation, day, day)).toEqual(
      planned(f, [f.lunchRange, { periodId: f.afternoon, startsAt: "16:00", endsAt: "18:00" }]),
    );
    await specialDay(db, {
      name: "Closed",
      repeatsYearly: false,
      dates: [{ date: day, closedAllDay: true }],
      paint: [],
    });
    expect(await stationServiceTimes(db, f.defaultStation, day, day)).toEqual({
      days: [{ date: day, departments: [] }],
    });
  }));
it("refuses a deleted station instead of showing a switched-off grid", async () => {
  const f = await tx(fixture);
  await expect(tx((db) => stationServiceTimes(db, f.off, day, day))).rejects.toMatchObject({
    code: "station.not_found",
  });
});
it.each([
  "unrouted",
  "inactive zone",
  "inactive department",
  "inactive product",
  "no menu product",
  "whole venue closed",
  "whole zone closed",
] as const)("has no ranges for %s", async (kind) =>
  tx(async (db) => {
    const f = await fixture(db);
    if (kind === "inactive zone")
      await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, f.terrace));
    if (kind === "inactive department") {
      const { departments } = await import("@waitron/db");
      await db.update(departments).set({ active: false }).where(eq(departments.id, f.department));
    }
    if (kind === "inactive product")
      await db.update(products).set({ active: false }).where(eq(products.id, f.product));
    if (kind === "no menu product") {
      const { sectionMembers } = await import("@waitron/menu");
      await db.delete(sectionMembers).where(eq(sectionMembers.productId, f.product));
    }
    if (kind === "whole venue closed")
      await specialDay(db, {
        name: "Closed",
        repeatsYearly: false,
        dates: [{ date: day, closedAllDay: true }],
      });
    if (kind === "whole zone closed")
      await replaceZoneClosedWeek(
        db,
        f.terrace,
        week("ranges", [{ startsAt: "06:00", endsAt: "06:00" }]),
        1,
      );
    expect(
      await stationServiceTimes(db, kind === "unrouted" ? f.unused : f.station, day, day),
    ).toEqual({ days: [{ date: day, departments: [] }] });
  }),
);
it("planning ignores a station's daily closure", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await closeStationForToday(
      db,
      f.station,
      f.defaultStation,
      new Date("2026-10-12T11:00:00Z"),
      await seedActivityActor(db),
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(planned(f));
  }));
it.each([
  ["2026-10-12", "2026-11-23", "to"],
  ["bad", day, "from"],
  [day, "2026-02-30", "to"],
  [day, "2026-10-11", "to"],
])("refuses a bad or oversized range %s..%s", async (from, to, field) => {
  const f = await tx(fixture);
  await expect(tx((db) => stationServiceTimes(db, f.station, from!, to!))).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field },
  });
});
it("allows exactly 42 days, keeping closed dates in order", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const result = await stationServiceTimes(db, f.unused, day, "2026-11-22");
    expect(result).not.toHaveProperty("always");
    expect(result.days).toHaveLength(42);
    expect(result.days[0]).toEqual({ date: day, departments: [] });
    expect(result.days[41]).toEqual({ date: "2026-11-22", departments: [] });
  }));
it("refuses unknown stations", async () => {
  await tx(fixture);
  const stationId = randomUUID();
  await expect(tx((db) => stationServiceTimes(db, stationId, day, day))).rejects.toMatchObject({
    code: "station.not_found",
    params: { stationId },
  });
});

it("reads products from staff menus and routes a variant by its parent's category", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const empty = (await createMenu(db, { name: randomUUID() })).id;
    const [variant] = await db
      .insert(products)
      .values({ parentId: f.product, name: randomUUID(), categoryId: null })
      .returning();
    const variantMenu = (await createMenu(db, { name: randomUUID() })).id;
    await addProductToMenu(db, { menuId: variantMenu, productId: f.product });
    await db.update(products).set({ active: false }).where(eq(products.id, f.product));
    expect(variant!.parentId).toBe(f.product);
    const { updateMenuPeriod } = await import("./menu-timetable.js");
    await updateMenuPeriod(db, f.lunch, {
      name: "Lunch",
      menuId: empty,
      staffMenuIds: [variantMenu],
      colour: "blue",
    });
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(planned(f));
  }));
it("a repeating special day uses its occurrence, with an unpainted department still following the week", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const takeaway = await paintableTakeaway(db, f);
    await specialDay(db, {
      name: "Annual day",
      repeatsYearly: true,
      dates: [{ date: day, closedAllDay: false }],
      paint: [
        {
          departmentId: takeaway,
          date: day,
          ranges: [{ periodId: null, startsAt: "15:00", endsAt: "17:00" }],
        },
      ],
    });
    expect(await stationServiceTimes(db, f.station, "2037-10-12", "2037-10-12")).toEqual({
      days: [
        {
          date: "2037-10-12",
          departments: [{ departmentId: f.department, ranges: [f.lunchRange] }],
        },
      ],
    });
  }));
it("keeps cross-midnight service ranges", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [{ periodId: f.lunch, startsAt: "22:00", endsAt: "02:00" }]),
      at,
      1,
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [{ periodId: f.lunch, startsAt: "22:00", endsAt: "02:00" }]),
    );
  }));
it("keeps each active department's ranges, cut by its own zone", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const second = (await createDepartment(db, { name: "Takeaway" })).id;
    const [zone] = await db
      .insert(floorZones)
      .values({ orderStart: "table", ...f.cfg, name: "Counter", departmentId: second })
      .returning();
    await configureZone(db, { zoneId: zone!.id, departmentId: second });
    const period = (
      await saveMenuPeriod(db, second, {
        name: "Lunch",
        menuId: f.menu,
        staffMenuIds: [],
        colour: "blue",
      })
    ).id;
    await replaceMenuWeek(
      db,
      second,
      week("slots", [{ periodId: period, startsAt: "15:00", endsAt: "17:00" }]),
      at,
      1,
    );
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: zone!.id },
      { kind: "station", stationId: f.station },
    );
    await replaceZoneClosedWeek(
      db,
      zone!.id,
      week("ranges", [{ startsAt: "16:00", endsAt: "06:00" }]),
      1,
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual({
      days: [
        {
          date: day,
          departments: [
            { departmentId: f.department, ranges: [f.lunchRange] },
            {
              departmentId: second,
              ranges: [{ periodId: period, startsAt: "15:00", endsAt: "16:00" }],
            },
          ],
        },
      ],
    });
  }));

it("reads the last valid calendar date without stepping beyond its requested range", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    expect(await stationServiceTimes(db, f.unused, "9999-12-31", "9999-12-31")).toEqual({
      days: [{ date: "9999-12-31", departments: [] }],
    });
  }));

it("applies a special day's closure to the date it stands on", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await specialDay(db, {
      name: "Closed Monday",
      repeatsYearly: false,
      dates: [{ date: day, closedAllDay: true }],
    });
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual({
      days: [{ date: day, departments: [] }],
    });
  }));

it("clamps a station forecast to the following dated start", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [{ periodId: f.lunch, startsAt: "09:00", endsAt: "06:00" }]),
      at,
      1,
    );
    await db.insert(dayCutoverChanges).values({
      effectiveBusinessDay: "2026-10-13",
      dayCutover: "03:00:00",
    });
    expect(await stationServiceTimes(db, f.station, day, "2026-10-13")).toEqual({
      days: [
        {
          date: day,
          departments: [
            {
              departmentId: f.department,
              ranges: [{ periodId: f.lunch, startsAt: "09:00", endsAt: "03:00" }],
            },
          ],
        },
        { date: "2026-10-13", departments: [] },
      ],
    });
  }));

it("keeps hours and extensions out when a recorded changeover cuts through the painted range", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const bar = { kind: "station", stationId: f.defaultStation } as const;
    await updateMenuPeriod(db, f.lunch, { lastOrders: [{ ...bar, minutes: 60 }] });
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      bar,
    );
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [{ periodId: f.lunch, startsAt: "06:00", endsAt: "10:00" }]),
      at,
      1,
    );
    await db
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: day, dayCutover: "09:00:00" });
    expect((await stationServiceTimes(db, f.defaultStation, day, day)).days).toEqual([
      { date: day, departments: [] },
    ]);
  }));

it("sends nothing from a range that starts after the following dated start", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [{ periodId: f.lunch, startsAt: "04:00", endsAt: "05:00" }]),
      at,
      1,
    );
    await db.insert(dayCutoverChanges).values({
      effectiveBusinessDay: "2026-10-13",
      dayCutover: "03:00:00",
    });
    expect((await stationServiceTimes(db, f.station, day, day)).days).toEqual([
      { date: day, departments: [] },
    ]);
  }));

const seasonDates = [
  "2030-11-25",
  "2030-11-26",
  "2030-11-27",
  "2030-11-28",
  "2030-11-29",
  "2030-11-30",
  "2030-12-01",
  "2030-12-02",
];
async function seasonIds(db: Transaction) {
  const seasons = await readSeasons(db);
  return (name: string) => seasons.find((season) => season.name === name)!.id;
}
async function winterLunchOnly(db: Transaction, f: Awaited<ReturnType<typeof fixture>>) {
  const seasonId = await seasonIds(db);
  await replaceMenuWeek(db, f.department, week("slots", [f.lunchRange]), at, 1, {
    seasonId: seasonId("Winter"),
  });
  await replaceMenuWeek(db, f.department, week("slots", []), at, 1, {
    seasonId: seasonId("Autumn"),
  });
}
const lunchOn =
  (f: Awaited<ReturnType<typeof fixture>>, dates: readonly string[]) => (date: string) => ({
    date,
    departments: dates.includes(date)
      ? [{ departmentId: f.department, ranges: [f.lunchRange] }]
      : [],
  });

it("shows Winter's Monday Lunch on 2 December only, reading each date's own season", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await winterLunchOnly(db, f);
    expect(await stationServiceTimes(db, f.station, "2030-11-25", "2030-12-02")).toEqual({
      days: seasonDates.map(lunchOn(f, ["2030-12-02"])),
    });
  }));

it("cuts Lunch by the zone's closure in each date's own season", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const seasonId = await seasonIds(db);
    await replaceZoneClosedWeek(
      db,
      f.terrace,
      week("ranges", [{ startsAt: "12:00", endsAt: "16:00" }]),
      1,
      at,
      { seasonId: seasonId("Winter") },
    );
    expect(await stationServiceTimes(db, f.station, "2030-11-25", "2030-12-02")).toEqual({
      days: seasonDates.map(lunchOn(f, ["2030-11-25"])),
    });
  }));

it("reads the seasons and each season week once over a 42-day range", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const session = (db as unknown as { session: { prepareQuery: (...args: never[]) => unknown } })
      .session;
    const spy = vi.spyOn(session, "prepareQuery");
    try {
      await stationServiceTimes(db, f.station, "2030-11-01", "2030-12-12");
      const texts = spy.mock.calls.map(([query]) => (query as unknown as { sql: string }).sql);
      for (const table of ["seasons", "opening_hours"])
        expect(
          texts.filter((text) => text.includes(`from "${table}"`)),
          table,
        ).toHaveLength(table === "opening_hours" ? 2 : 1);
    } finally {
      spy.mockRestore();
    }
  }));

it("A724: a selected season supplies raw department guides and batched station demand", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await winterLunchOnly(db, f);
    const ids = await seasonIds(db);
    const result = await service.readPlannedServiceGuides?.(db, [f.station, f.unused], {
      kind: "season",
      seasonId: ids("Winter"),
      cutover: "06:00",
    });
    expect(result?.departmentRanges.get(f.department)?.get("1")).toEqual([f.lunchRange]);
    expect(result?.stationRanges.get(f.station)?.get("1")).toEqual([
      { departmentId: f.department, ranges: [f.lunchRange] },
    ]);
    expect(result?.stationRanges.get(f.unused)?.get("1")).toEqual([]);
    expect(result?.periods.find((p) => p.id === f.lunch)).toMatchObject({
      name: "Lunch",
      colour: "blue",
      departmentId: f.department,
    });
    const autumn = await service.readPlannedServiceGuides?.(db, [f.station], {
      kind: "season",
      seasonId: ids("Autumn"),
      cutover: "06:00",
    });
    expect(autumn?.stationRanges.get(f.station)?.get("1")).toEqual([]);
  }));

it("A724: scheduled default demand stays bounded and no-preparation stays empty", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await clearRoutingCell(db, {
      row: { kind: "category", categoryId: f.category },
      zoneId: f.terrace,
    });
    const ids = await seasonIds(db);
    const result = await service.readPlannedServiceGuides?.(db, [f.defaultStation], {
      kind: "season",
      seasonId: ids("Autumn"),
      cutover: "06:00",
    });
    expect(result?.stationRanges.get(f.defaultStation)?.get("1")).toEqual([
      {
        departmentId: f.department,
        ranges: [f.lunchRange, { periodId: f.afternoon, startsAt: "16:00", endsAt: "18:00" }],
      },
    ]);
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: f.terrace },
      { kind: "no_preparation" },
    );
    const none = await service.readPlannedServiceGuides?.(db, [f.defaultStation], {
      kind: "season",
      seasonId: ids("Autumn"),
      cutover: "06:00",
    });
    expect(none?.stationRanges.get(f.defaultStation)?.get("1")).toEqual([]);
  }));

it("A724: batched dated forecasts retain distinct sending departments", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const takeaway = await paintableTakeaway(db, f);
    const clock = await readVenueClock(db);
    const result = await service.readPlannedServiceGuides?.(db, [f.station, f.unused], {
      kind: "dates",
      dates: [day],
      clock,
    });
    expect(result?.stationRanges.get(f.station)?.get(day)).toEqual([
      { departmentId: f.department, ranges: [f.lunchRange] },
      {
        departmentId: takeaway,
        ranges: [{ periodId: expect.any(String), startsAt: "15:00", endsAt: "17:00" }],
      },
    ]);
    expect(result?.stationRanges.get(f.unused)?.get(day)).toEqual([]);
  }));

it("A724: a full-day sending window", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    await replaceMenuWeek(
      db,
      f.department,
      week("slots", [{ periodId: f.lunch, startsAt: "06:00", endsAt: "06:00" }]),
      at,
      1,
    );
    const result = await stationServiceTimes(db, f.station, day, day);
    expect(
      result.days[0]!.departments.flatMap((d) => d.ranges.map((r) => [r.startsAt, r.endsAt])),
    ).toEqual([["06:00", "06:00"]]);
  }));

it("A724: season forecasting batches stations and never reads calendar dates", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const ids = await seasonIds(db);
    const session = (db as unknown as { session: { prepareQuery: (...args: never[]) => unknown } })
      .session;
    const spy = vi.spyOn(session, "prepareQuery");
    try {
      await service.readPlannedServiceGuides(db, [f.station, f.defaultStation, f.unused], {
        kind: "season",
        seasonId: ids("Autumn"),
        cutover: "06:00",
      });
      const texts = spy.mock.calls.map(([query]) => (query as unknown as { sql: string }).sql);
      for (const table of ["opening_hours", "menu_periods", "routing_cells"])
        expect(
          texts.filter((text) => text.includes(`from "${table}"`)),
          table,
        ).toHaveLength(table === "opening_hours" ? 2 : 1);
      expect(texts.filter((text) => text.includes('from "products"'))).toHaveLength(2);
      expect(
        texts.filter((text) => /from "(?:special_days|special_day_dates|seasons)"/.test(text)),
      ).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  }));

it("A724: two reaching zones union their open shares without filling a shared closure", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const [second] = await db
      .insert(floorZones)
      .values({ orderStart: "table", ...f.cfg, name: "Inside", departmentId: f.department })
      .returning();
    await configureZone(db, { zoneId: second!.id, departmentId: f.department });
    await setRoutingCell(
      db,
      { row: { kind: "category", categoryId: f.category }, zoneId: second!.id },
      { kind: "station", stationId: f.station },
    );
    await replaceMenuWeek(db, f.department, week("slots", [f.lunchRange]), at, 1);
    await replaceZoneClosedWeek(
      db,
      f.terrace,
      week("ranges", [{ startsAt: "13:00", endsAt: "15:00" }]),
      1,
      at,
    );
    await replaceZoneClosedWeek(
      db,
      second!.id,
      week("ranges", [{ startsAt: "14:00", endsAt: "16:00" }]),
      1,
      at,
    );
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(
      planned(f, [
        { periodId: f.lunch, startsAt: "12:00", endsAt: "14:00" },
        { periodId: f.lunch, startsAt: "15:00", endsAt: "16:00" },
      ]),
    );
  }));

it("reads every active station through one dated planning batch", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const session = (db as unknown as { session: { prepareQuery: (...args: never[]) => unknown } })
      .session;
    const spy = vi.spyOn(session, "prepareQuery");
    try {
      expect(await stationsServiceTimes(db, day, day)).toEqual({
        [f.defaultStation]: { days: [{ date: day, departments: [] }] },
        [f.station]: planned(f),
        [f.unused]: { days: [{ date: day, departments: [] }] },
      });
      const texts = spy.mock.calls.map(([query]) => (query as unknown as { sql: string }).sql);
      for (const table of ["menu_periods", "routing_cells"])
        expect(
          texts.filter((text) => text.includes(`from "${table}"`)),
          table,
        ).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    await clearRoutingCell(db, {
      row: { kind: "category", categoryId: f.category },
      zoneId: f.terrace,
    });
    expect(await stationsServiceTimes(db, day, day)).toEqual({
      [f.defaultStation]: planned(f, [
        f.lunchRange,
        { periodId: f.afternoon, startsAt: "16:00", endsAt: "18:00" },
      ]),
      [f.station]: { days: [{ date: day, departments: [] }] },
      [f.unused]: { days: [{ date: day, departments: [] }] },
    });
  }));

it("refuses an all-station request beyond six weeks", async () =>
  tx(async (db) => {
    await fixture(db);
    await expect(stationsServiceTimes(db, "2030-11-01", "2030-12-13")).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "to" },
    });
  }));

it("counts terrace dishes only in the periods and areas that serve them", async () =>
  tx(async (db) => {
    const f = await fixture(db);
    const [inside] = await db
      .insert(floorZones)
      .values({ orderStart: "table", name: "Inside", departmentId: f.department })
      .returning();
    await configureZone(db, { zoneId: inside!.id, departmentId: f.department });
    const empty = (await createMenu(db, { name: "Inside menu" })).id;
    await updateMenuPeriod(db, f.lunch, {
      menuId: empty,
      zoneMenus: [{ zoneId: f.terrace, menuId: f.menu }],
    });
    await updateMenuPeriod(db, f.afternoon, {
      zoneMenus: [{ zoneId: f.terrace, menuId: empty }],
    });
    expect(await stationServiceTimes(db, f.station, day, day)).toEqual(planned(f));
    expect(await stationServiceTimes(db, f.defaultStation, day, day)).toEqual(
      planned(f, [{ periodId: f.afternoon, startsAt: "16:00", endsAt: "18:00" }]),
    );
    expect((await routingModel(db, at)).periods.find((p) => p.id === f.lunch)?.productIds).toEqual([
      f.product,
    ]);
    await configureZone(db, {
      zoneId: inside!.id,
      departmentId: f.department,
      orderStart: "counter",
    });
    expect(await stationServiceTimes(db, f.defaultStation, day, day)).toEqual(
      planned(f, [f.lunchRange, { periodId: f.afternoon, startsAt: "16:00", endsAt: "18:00" }]),
    );
  }));
