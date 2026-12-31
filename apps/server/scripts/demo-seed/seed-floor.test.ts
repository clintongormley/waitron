/**
 * `seedFloor`: the floor-plan zones and the placed tables.
 *
 * `floor_zones.active` is read RAW below, and a raw read reaches no column mapper, so a boolean
 * column arrives as 0 or 1.
 */

import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { floorZones, readSettings, withTransaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { listAvailableProducts } from "@waitron/menu";
import { listSalePolicies, readFloorPlanSets, resolveMakers } from "@waitron/venue-service";
import { readLayout } from "../../src/floor-plan.js";
import { defaultLayout } from "../../src/testing/floor-sets.js";
import type { Placement } from "../../src/floor-reset-plan.js";
import { createTable } from "../../src/testing/live-table.js";

import { bookingProfiles, ONLINE_BOOKING_SETTINGS } from "@waitron/bookings";
import { DEMO_TABLES } from "./testing/data.js";
import { seedFloor } from "./seed-floor.js";
import { seedMenus } from "./seed-menus.js";
import { CASA_DELGADO_ES } from "./testing/data.js";

import type { SeedLocale } from "./locale.js";
import { createDemoVenueProvisioner } from "./testing/provision-venue.js";

const LOCALE: SeedLocale = "en";
const TRADING_NAMES = { restaurant: "Front Bar", deli: "Back Deli" };

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const provisionVenue = createDemoVenueProvisioner(() => suite.db, {
  nifBase: 60_000_000,
  invoiceLocale: "es-ES",
  staffLanguage: LOCALE,
});

describe("seedFloor", () => {
  it("keeps dataset station names and reporting-category overrides together", async () => {
    await provisionVenue();
    const dataSet = {
      ...CASA_DELGADO_ES,
      stations: {
        kitchen: { en: "Preparation", es: "Preparation" },
        downstairsBar: { en: "Ground drinks", es: "Ground drinks" },
        upstairsBar: { en: "Upper drinks", es: "Upper drinks" },
        deli: { en: "Takeaway", es: "Takeaway" },
      },
      menus: {
        ...CASA_DELGADO_ES.menus,
        restaurant: {
          ...CASA_DELGADO_ES.menus.restaurant,
          categories: CASA_DELGADO_ES.menus.restaurant.categories.map((category) =>
            category.station === "bar"
              ? {
                  ...category,
                  categoryName: {
                    en: `Report ${category.name.en}`,
                    es: `Report ${category.name.es}`,
                  },
                }
              : category,
          ),
        },
      },
    };
    const rows = await withTransaction(suite.db, async (tx) => {
      const { menuIds } = await seedMenus(tx, { locale: LOCALE, dataSet });
      await seedFloor(tx, {
        locale: LOCALE,
        dataSet,
        menuIds,
        departmentTradingNames: TRADING_NAMES,
      });
      return (
        await tx.execute<{ category_name: string; station_name: string }>(sql`
        select c.name as category_name, s.name as station_name from routing_cells r
        join categories c on c.id = r.category_id join kitchen_stations s on s.id = r.station_id
        join floor_zones z on z.id = r.zone_id
        where z.name = 'Upstairs bar' order by c.name`)
      ).rows;
    });
    expect(rows).toEqual([
      { category_name: "Report Cocktails", station_name: "Ground drinks" },
      { category_name: "Report Coffee", station_name: "Ground drinks" },
      { category_name: "Report Soft drinks", station_name: "Ground drinks" },
      { category_name: "Report Wine and beer", station_name: "Ground drinks" },
    ]);
  });

  it("seeds no station hours and routes drinks downstairs at dinner", async () => {
    await provisionVenue();
    const result = await withTransaction(suite.db, async (tx) => {
      const { menuIds } = await seedMenus(tx, {
        locale: LOCALE,
        dataSet: CASA_DELGADO_ES,
      });
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
        menuIds,
      });
      const { rows: hours } = await tx.execute(sql`
        select name from sqlite_master where type = 'table' and name = 'hours_week_cells'`);
      const { rows: periods } = await tx.execute<{ department: string; name: string }>(sql`
        select d.name as department, p.name from menu_periods p
        join departments d on d.id = p.department_id order by d.name, p.name`);
      const { rows: zones } = await tx.execute<{ id: string }>(sql`
        select id from floor_zones where name = 'Upstairs bar'`);
      const { rows: stations } = await tx.execute<{ id: string }>(sql`
        select id from kitchen_stations where name = 'Downstairs bar prep'`);
      const { products } = await listAvailableProducts(tx);
      const drink = products.find((product) => product.name === "House Negroni")!;
      const makers = [];
      for (const instant of ["2026-10-02T18:00:00Z", "2026-10-06T18:00:00Z"]) {
        makers.push(await resolveMakers(tx, zones[0]!.id, [drink.id], new Date(instant)));
      }
      return { hours, periods, makers, stationId: stations[0]!.id, productId: drink.id };
    });
    expect.soft(result.hours).toEqual([]);
    expect(result.periods).toEqual([
      { department: "Deli", name: "Open" },
      { department: "Restaurant and bar", name: "Bar" },
      { department: "Restaurant and bar", name: "Dinner" },
      { department: "Restaurant and bar", name: "Lunch" },
    ]);
    expect(result.makers).toEqual(
      [0, 1].map(
        () =>
          new Map([
            [
              result.productId,
              { kind: "made", route: { kind: "station", stationId: result.stationId } },
            ],
          ]),
      ),
    );
  });

  it("seeds no configured station fallback", async () => {
    await provisionVenue();
    const rows = await withTransaction(suite.db, async (tx) => {
      const { menuIds } = await seedMenus(tx, {
        locale: LOCALE,
        dataSet: CASA_DELGADO_ES,
      });
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
        menuIds,
      });
      return (
        await tx.execute(sql`select name from sqlite_master
        where type = 'table' and name = 'station_fallbacks'`)
      ).rows;
    });
    expect(rows).toEqual([]);
  });

  it("leaves every seeded department and service zone with a sale policy for management reads", async () => {
    await provisionVenue();

    const policies = await withTransaction(suite.db, async (tx) => {
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
      });
      return listSalePolicies(tx);
    });

    expect(policies.departments).toHaveLength(2);
    expect(policies.zones).toHaveLength(6);
    expect(policies.zones.map((zone) => zone.effective.paidWhen)).toEqual([
      "prepay",
      "prepay",
      "prepay",
      "prepay",
      "prepay",
      "prepay",
    ]);
  });

  it("sells the deli to take away and the restaurant eaten here, and makes the deli's drinks at the deli", async () => {
    await provisionVenue();
    const result = await withTransaction(suite.db, async (tx) => {
      const { menuIds, productsByImage, stationIds, deliListed } = await seedMenus(tx, {
        locale: LOCALE,
        dataSet: CASA_DELGADO_ES,
      });
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
        menuIds,
        deliListed,
      });
      const { rows: departments } = await tx.execute<{ name: string; dining: string }>(sql`
        select name, dining from departments order by name`);
      const { rows: zones } = await tx.execute<{ id: string }>(sql`
        select id from floor_zones where name = 'Deli counter'`);
      const drinks = ["refresco-cola.png", "coca-cola-zero-lata.png", "botellin-cerveza.png"].map(
        (image) => productsByImage.get(image)!,
      );
      const makers = await resolveMakers(
        tx,
        zones[0]!.id,
        drinks,
        new Date("2026-10-06T10:00:00Z"),
      );
      return { departments, makers, drinks, deliStationId: stationIds.deli };
    });
    expect(result.departments).toEqual([
      { name: "Deli", dining: "takeaway" },
      { name: "Restaurant and bar", dining: "eat_in" },
    ]);
    expect(result.makers).toEqual(
      new Map(
        result.drinks.map((id) => [
          id,
          { kind: "made", route: { kind: "station", stationId: result.deliStationId } },
        ]),
      ),
    );
  });

  it("paints the restaurant's booking hours in every season, and leaves online booking off", async () => {
    await provisionVenue();
    const read = await withTransaction(suite.db, async (tx) => {
      const { menuIds } = await seedMenus(tx, { locale: "es", dataSet: CASA_DELGADO_ES });
      await seedFloor(tx, {
        locale: "es",
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
        menuIds,
      });
      return {
        paint: tx.all(sql`
          select s.name as season, group_concat(distinct weekday) as days, p.name,
            substr(b.starts_at, 1, 5) || '-' || substr(b.ends_at, 1, 5) as hours
          from booking_paint_blocks b join booking_paint_days d on d.id = b.day_id
          join seasons s on s.id = d.season_id
          join booking_profiles p on p.id = b.profile_id
          join departments on departments.id = d.department_id and departments.name = ${CASA_DELGADO_ES.floor.departmentNames.restaurant.es}
          group by s.name, p.name, hours order by s.name, p.name, hours`),
        seasons: tx.all<{ name: string }>(sql`select name from seasons order by name`),
        profiles: await tx.select().from(bookingProfiles).orderBy(bookingProfiles.name),
        zones: new Map((await tx.select().from(floorZones)).map(({ id, name }) => [name, id])),
        settings: await readSettings(tx, ONLINE_BOOKING_SETTINGS),
      };
    });
    expect(read.seasons.length).toBeGreaterThan(1);
    expect(read.paint).toEqual(
      read.seasons.flatMap(({ name: season }) => [
        { season, name: "Concurrido", days: "0,6", hours: "13:00-16:00" },
        { season, name: "Concurrido", days: "5,6", hours: "20:00-23:00" },
        { season, name: "Tranquilo", days: "2,3,4,5", hours: "13:00-15:00" },
        { season, name: "Tranquilo", days: "2,3,4", hours: "20:00-22:30" },
      ]),
    );
    const [dining, terrace] = ["Comedor", "Terraza"].map((name) => read.zones.get(name));
    const any = [null, null, null, null];
    expect(read.profiles).toMatchObject([
      {
        name: "Concurrido",
        colour: "orange",
        arrivals: { kind: "sittings", times: ["13:30", "15:30", "20:30", "22:30"] },
        largestParty: 8,
        zones: [
          { zoneId: dining, sizes: [2, 5, null, null, ...any], walkInTables: 2 },
          { zoneId: terrace, sizes: [0, 3, null, null, ...any], walkInTables: 0 },
        ],
        accept: { kind: "sometimes", partiesOver: 6, lessThanHours: 3 },
      },
      {
        name: "Tranquilo",
        colour: "teal",
        arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime: 12 },
        largestParty: 8,
        zones: [
          { zoneId: dining, sizes: [...any, ...any], walkInTables: 0 },
          { zoneId: terrace, sizes: [...any, null, null, 0, 0], walkInTables: 0 },
        ],
        accept: { kind: "sometimes", partiesOver: 6, lessThanHours: null },
      },
    ]);
    expect(read.settings.doc).toEqual({});
  });

  it("creates restaurant and deli service zones and the placed restaurant floor", async () => {
    await provisionVenue();

    const res = await withTransaction(suite.db, async (tx) => {
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
      });

      const { rows: zones } = await tx.execute<{ name: string; active: number }>(
        sql`select name, active from floor_zones  order by name`,
      );
      const { rows: tables } = await tx.execute<{
        label: string;
        zone_id: string | null;
        seats: number | null;
        x: number | null;
        y: number | null;
        shape: string | null;
      }>(
        sql`select d.label, d.zone_id, p.seats, pl.x, pl.y, pl.shape
            from dining_tables d left join floor_plan_tables p on p.id = d.plan_table_id
            left join floor_plan_placements pl on pl.plan_table_id = p.id
             order by d.label`,
      );
      return { zones, tables };
    });

    expect(res.zones.map((z) => z.name)).toEqual([
      "Bar seating",
      "Deli counter",
      "Dining room",
      "Downstairs bar",
      "Terrace",
      "Upstairs bar",
    ]);
    expect(res.zones.every((z) => z.active === 1)).toBe(true);

    expect(res.tables.length).toBe(16);
    for (const table of res.tables) {
      expect(table.zone_id).not.toBeNull();
      expect(table.seats).not.toBeNull();
      expect(table.x).not.toBeNull();
      expect(table.y).not.toBeNull();
      expect(table.shape).not.toBeNull();
    }
  });

  it("keeps pickup and seated service separate at the downstairs bar", async () => {
    await provisionVenue();
    const rows = await withTransaction(suite.db, async (tx) => {
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
      });
      return tx.all(sql`
        select z.name, z.is_counter_default, z.order_start,
          d.label, d.on_floor
        from floor_zones z
        left join dining_tables d on d.zone_id = z.id
        where z.name in ('Downstairs bar', 'Bar seating')
        order by z.is_counter_default desc, d.label
      `);
    });
    expect(rows).toEqual([
      {
        name: "Downstairs bar",
        is_counter_default: 1,
        order_start: "counter",
        label: null,
        on_floor: null,
      },
      ...["Bar 1", "Bar 2", "Bar 3"].map((label) => ({
        name: "Bar seating",
        is_counter_default: 0,
        order_start: "table",
        label,
        on_floor: 1,
      })),
    ]);
  });

  it.each([
    [
      "en",
      [
        ["Dining 1", "D1"],
        ["Dining 8", "D8"],
        ["Terrace 3", "T3"],
        ["Bar 2", "B2"],
      ],
    ],
    [
      "es",
      [
        ["Comedor 1", "C1"],
        ["Comedor 8", "C8"],
        ["Terraza 3", "T3"],
        ["Barra 2", "B2"],
      ],
    ],
  ] as const)(
    "names every table in the seed's language with a short name of its own (%s)",
    async (locale, expected) => {
      await provisionVenue();
      const rows = await withTransaction(suite.db, async (tx) => {
        await seedFloor(tx, {
          locale,
          departmentTradingNames: TRADING_NAMES,
          dataSet: CASA_DELGADO_ES,
        });
        return tx.all<{
          label: string;
          short_name: string | null;
          plan_label: string;
          plan_short_name: string | null;
        }>(sql`
          select d.label, d.short_name, p.label as plan_label, p.short_name as plan_short_name
          from dining_tables d join floor_plan_tables p on p.id = d.plan_table_id
          order by d.label`);
      });
      expect(rows).toHaveLength(16);
      for (const [label, shortName] of expected) {
        expect(rows).toContainEqual({
          label,
          short_name: shortName,
          plan_label: label,
          plan_short_name: shortName,
        });
      }
      const shortNames = rows.map((row) => row.short_name);
      expect(shortNames.every((name) => name !== null && name.length <= 5)).toBe(true);
      expect(new Set(shortNames).size).toBe(rows.length);
    },
  );

  it("gives every zone with tables a default set layout and today's plan, every table placed and none overlapping", async () => {
    await provisionVenue();

    const res = await withTransaction(suite.db, async (tx) => {
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
      });
      const { rows: zones } = await tx.execute<{ zone_id: string }>(
        sql`select distinct zone_id from dining_tables `,
      );
      const plans = [];
      for (const { zone_id } of zones)
        plans.push(await readLayout(tx, await defaultLayout(tx, zone_id)));
      const { rows: today } = await tx.execute<{
        label: string;
        zone_id: string;
        fixed: number;
        x: number | null;
        y: number | null;
        width: number | null;
        height: number | null;
        shape: string | null;
        rotation: number | null;
      }>(
        sql`select d.label, d.zone_id, d.today_fixed as fixed, d.today_x as x, d.today_y as y, d.today_width as width, d.today_height as height, d.today_shape as shape, d.today_rotation as rotation
            from dining_tables d where d.on_floor = 1
            `,
      );
      const { rows: todayZones } = await tx.execute<{ zone_id: string }>(
        sql`select id as zone_id from floor_zones where today_business_day is not null`,
      );
      return { plans, today, todayZones };
    });

    // A table turns about its centre, so its footprint is the box around the turned rectangle.
    const footprint = ({ x, y, width, height, rotation }: Placement) => {
      const turn = (rotation * Math.PI) / 180;
      const cos = Math.abs(Math.cos(turn));
      const sin = Math.abs(Math.sin(turn));
      const halfWidth = (width * cos + height * sin) / 2;
      const halfHeight = (width * sin + height * cos) / 2;
      const cx = x + width / 2;
      const cy = y + height / 2;
      return {
        left: cx - halfWidth,
        right: cx + halfWidth,
        top: cy - halfHeight,
        bottom: cy + halfHeight,
      };
    };
    const overlapping = (rects: { label: string; placement: Placement }[]): string[] => {
      const pairs: string[] = [];
      for (const [i, a] of rects.entries()) {
        for (const b of rects.slice(i + 1)) {
          const p = footprint(a.placement);
          const q = footprint(b.placement);
          if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom)
            pairs.push(`${a.label}/${b.label}`);
        }
      }
      return pairs;
    };

    expect(res.plans).toHaveLength(3);
    expect(res.todayZones.map((z) => z.zone_id).sort()).toEqual(
      res.plans.map((p) => p.zoneId).sort(),
    );
    expect(res.plans.flatMap((p) => p.tables)).toHaveLength(16);
    expect(res.today).toHaveLength(16);
    for (const plan of res.plans) {
      expect(plan.revision).toBeGreaterThanOrEqual(1);
      for (const table of plan.tables) {
        expect(table.id).not.toBeNull();
        expect(table.liveTableId).not.toBeNull();
        expect(table.placement).not.toBeNull();
        expect(table.fixed).toBe(table.label.startsWith("B"));
      }
      const placed = plan.tables.map((t) => ({ label: t.label, placement: t.placement! }));
      expect(overlapping(placed)).toEqual([]);
      const todays = res.today
        .filter((t) => t.zone_id === plan.zoneId)
        .map((t) => ({ label: t.label, placement: t as unknown as Placement }));
      expect(overlapping(todays)).toEqual([]);
    }
    for (const t of res.today) {
      expect([t.x, t.y, t.width, t.height, t.shape, t.rotation]).not.toContain(null);
      expect(t.fixed).toBe(t.label.startsWith("B") ? 1 : 0);
    }
    const bar = res.plans.flatMap((p) => p.tables).filter((t) => t.label.startsWith("B"));
    expect(bar.map((t) => t.placement)).toEqual([
      { x: 17, y: 59, width: 2, height: 2, shape: "round", rotation: 0 },
      { x: 22, y: 59, width: 2, height: 2, shape: "round", rotation: 0 },
      { x: 19, y: 65, width: 2, height: 2, shape: "round", rotation: 0 },
    ]);
  });

  it.each([
    ["en", "Standard"],
    ["es", "Estándar"],
  ] as const)(
    "gives each department a Standard set holding its zones' tables (%s)",
    async (locale, setName) => {
      await provisionVenue();
      const res = await withTransaction(suite.db, async (tx) => {
        await seedFloor(tx, {
          locale,
          departmentTradingNames: TRADING_NAMES,
          dataSet: CASA_DELGADO_ES,
        });
        const { rows: departments } = await tx.execute<{ id: string }>(
          sql`select id from departments where active`,
        );
        const sets = await readFloorPlanSets(tx);
        const placed: Record<string, string[]> = {};
        for (const set of sets) {
          for (const zoneId of set.zoneIds) {
            const layout = await readLayout(tx, { setId: set.setId, zoneId });
            placed[zoneId] = layout.tables
              .filter((t) => t.placement !== null)
              .map((t) => t.label)
              .sort();
          }
        }
        const { rows: seeded } = await tx.execute<{ zone_id: string; label: string }>(
          sql`select zone_id, label from dining_tables `,
        );
        return { departments, sets, placed, seeded };
      });

      expect(
        res.sets.map((s) => ({
          departmentId: s.departmentId,
          name: s.name,
          isDefault: s.isDefault,
        })),
      ).toEqual(
        expect.arrayContaining(
          res.departments.map((d) => ({ departmentId: d.id, name: setName, isDefault: true })),
        ),
      );
      expect(res.sets).toHaveLength(res.departments.length);
      const seededByZone: Record<string, string[]> = {};
      for (const { zone_id, label } of res.seeded) (seededByZone[zone_id] ??= []).push(label);
      expect(res.seeded).toHaveLength(16);
      for (const [zoneId, labels] of Object.entries(seededByZone))
        expect(res.placed[zoneId]).toEqual(labels.sort());
    },
  );

  it("sizes a table by how many it seats, and draws only a round table round", () => {
    const placementOf = (label: string) => DEMO_TABLES.find((t) => t.label.en === label)!;
    expect([
      placementOf("Dining 1"),
      placementOf("Dining 3"),
      placementOf("Dining 7"),
      placementOf("Dining 8"),
    ]).toMatchObject([
      { capacity: 2, shape: "round", placement: { width: 6, height: 6, shape: "round" } },
      { capacity: 4, shape: "square", placement: { width: 8, height: 8, shape: "rect" } },
      { capacity: 6, shape: "rect", placement: { width: 10, height: 8, shape: "rect" } },
      { capacity: 8, shape: "rect", placement: { width: 14, height: 8, shape: "rect" } },
    ]);
  });

  it("refuses, naming it, a table in a seeded zone that the seed did not create", async () => {
    await provisionVenue();
    const seeding = withTransaction(suite.db, async (tx) => {
      const { rows } = await tx.execute<{ zone_id: string }>(
        sql`select id as zone_id from floor_zones
            where is_counter_default limit 1`,
      );
      await createTable(tx, {
        label: "Stray",
        zoneId: rows[0]!.zone_id,
      });
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: CASA_DELGADO_ES,
      });
    });
    await expect(seeding).rejects.toThrow(/"Stray"/);
  });

  it("refuses a stray table outside today's plan even in a seeded zone without seed tables", async () => {
    await provisionVenue();
    const seeding = withTransaction(suite.db, async (tx) => {
      const { rows } = await tx.execute<{ zone_id: string }>(sql`
        select id as zone_id from floor_zones
        where is_counter_default limit 1`);
      await createTable(
        tx,
        { label: "Disabled stray", zoneId: rows[0]!.zone_id },
        { today: false },
      );
      await seedFloor(tx, {
        locale: LOCALE,
        departmentTradingNames: TRADING_NAMES,
        dataSet: {
          ...CASA_DELGADO_ES,
          floor: {
            ...CASA_DELGADO_ES.floor,
            tables: CASA_DELGADO_ES.floor.tables.filter((table) => table.zoneKey !== "bar"),
          },
        },
      });
    });
    await expect(seeding).rejects.toThrow(/"Disabled stray"/);
  });

  it.each(["en", "es"] as const)(
    "gives the departments the trading names it is handed, whatever the seed language (%s)",
    async (locale) => {
      await provisionVenue();

      const rows = await withTransaction(suite.db, async (tx) => {
        await seedFloor(tx, {
          locale,
          departmentTradingNames: TRADING_NAMES,
          dataSet: CASA_DELGADO_ES,
        });
        const { rows } = await tx.execute<{ name: string; trading_name: string }>(
          sql`select d.name, d.trading_name from departments d
               order by d.name desc`,
        );
        return rows;
      });

      expect(rows).toEqual(
        locale === "en"
          ? [
              { name: "Restaurant and bar", trading_name: "Front Bar" },
              { name: "Deli", trading_name: "Back Deli" },
            ]
          : [
              { name: "Restaurante y bar", trading_name: "Front Bar" },
              { name: "Charcutería", trading_name: "Back Deli" },
            ],
      );
    },
  );
});

it("gives both demo departments types and matches each table to its capacity", async () => {
  await provisionVenue();
  await withTransaction(suite.db, async (tx) => {
    await seedFloor(tx, {
      locale: LOCALE,
      departmentTradingNames: TRADING_NAMES,
      dataSet: CASA_DELGADO_ES,
    });
    const types = await tx.all<{ name: string; seats: number; lost: number }>(sql`
      select name, seats, lost_per_side as lost from table_types order by seats`);
    expect(types).toEqual([
      { name: "Table for 2", seats: 2, lost: 0 },
      { name: "Table for 2", seats: 2, lost: 0 },
      { name: "Table for 4", seats: 4, lost: 1 },
      { name: "Table for 4", seats: 4, lost: 1 },
      { name: "Table for 6", seats: 6, lost: 1 },
      { name: "Table for 6", seats: 6, lost: 1 },
      { name: "Table for 8", seats: 8, lost: 1 },
    ]);
    const rows = await tx.all<{ label: string; seats: number }>(sql`
      select p.label,t.seats from floor_plan_tables p
      join floor_zones z on z.id=p.zone_id
      join table_types t on t.id=p.type_id and t.department_id=z.department_id`);
    expect(rows).toHaveLength(DEMO_TABLES.length);
    for (const table of DEMO_TABLES)
      expect(rows).toContainEqual({ label: table.label.en, seats: table.capacity });
  });
});
