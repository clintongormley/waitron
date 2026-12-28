import { addShortcut } from "@waitron/menu/test/menu-home-fixture.js";
import { stampFixtureLineContexts } from "./testing/zone-menus.js";
import { taxpayer, menus, saveVenueFields } from "@waitron/db";
import { deleteDepartment } from "./service-delete.js";
import * as settingsOperations from "./operations.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_HOME_ORDER,
  buildMenuDocument,
  createMenu,
  createMenuShell,
  setVenueDefaultMenu,
  createCategory,
  createExtraList,
  createOptionList,
  addMember,
  addProductToMenu,
  createProduct,
  createSectionIn,
  deactivateMenu,
  menuDocumentHash,
  NO_LIVE_FIELDS,
  publishMenu,
  readMenuStructure,
  setProductVariants,
  updateMenuItem,
  updateOptionList,
  updateProduct,
  writeProductModifiers,
} from "@waitron/menu";
import {
  departments,
  menuPeriods,
  tableInService,
  CORE_MIGRATIONS,
  captureError,
  engineErrorMessage,
  diningTables,
  products,
  floorZones,
  floorPlanTables,
  invoiceSeries,
  kitchenCourses,
  kitchenStations,
  settings as businessDaySettingsTable,
  dayCutoverChanges,
  sales,
  withTransaction,
  workingOrderLines,
  workingOrders,
  todayColumns,
} from "@waitron/db";
import { randomUUID } from "node:crypto";
import type { Database, Transaction } from "@waitron/db";
import type { ZoneMenu, ZoneMenuState } from "@waitron/module";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedDeviceProfiles,
  seedPerson,
  seedNode,
  seedVenue,
  seedZone as seedZoneRow,
} from "@waitron/db/testing/seed.js";
import { setProfileServiceScope } from "./profile-access.js";
import { AppError } from "@waitron/shared";

import { resolveMakers, setRoutingCell } from "./routing-store.js";
import { STARTER_PERIOD_NAMES } from "./starter-content.js";
import { replaceMenuWeek, saveMenuPeriod } from "./menu-timetable.js";
import { ensureDefaultSeasons } from "./seasons.js";
import {
  type Department,
  copyOrderServiceContext,
  configureZone,
  createDepartment,
  createServiceZone,
  findOrderServiceContext,
  findOrderServiceModes,
  findOrderServiceZones,
  getOrderServiceContext,
  listDepartments,
  listSalePolicies,
  listWorkingLineContexts,
  listServiceZones,
  listVenueReadiness,
  listZoneOffers,
  recordOrderServiceContext,
  lineContextColumns,
  resolveNewOrderZone,
  resolveSalePolicy,
  saleReceiptHeader,
  resolveZoneContext,
  retargetOrderServiceContext,
  setDepartmentSalePolicyField,
  setZoneSalePolicyOverride,
  updateDepartment,
  menuState,
  orderInZones,
  offeredKey,
  productsOfferedIn,
  readLateSendMarks,
  readSentLineNutrition,
  recordLateSendMarks,
  recordSentLineNutrition,
} from "./operations.js";
import { offerMenuThroughZone } from "./testing/zone-menus.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});
beforeEach(async () => {
  await seedPerson(suite.db, { id: "person-1", displayName: "Test person-1" });
});

it("lists a zone's staff menus in the period's order, active ones only", async () => {
  await seedFixtureVenue("Ordered staff menus");
  await scoped(async (tx) => {
    const zone = await seedZoneRow(tx, { name: "Staff zone" });
    const customer = await createMenu(tx, { name: "Customer" });
    const staffIds = [
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ];
    for (const [i, id] of staffIds.entries()) {
      await tx.insert(menus).values({ id, name: `Staff ${i}` });
      await createMenuShell(tx, id);
    }
    for (const id of [customer.id, ...staffIds]) {
      const { document } = await buildMenuDocument(tx, id);
      await publishMenu(tx, id, menuDocumentHash(document), "person-1");
    }
    await saveMenuPeriod(tx, zone.departmentId, {
      name: "Lunch",
      menuId: customer.id,
      staffMenuIds: staffIds,
    });
    await tx.update(menus).set({ active: false }).where(eq(menus.id, staffIds[1]!));
    const offers = await listZoneOffers(tx, zone.id, { withDefault: false });
    expect(offers.menus.filter((menu) => menu.audience === "staff").map((menu) => menu.id)).toEqual(
      [staffIds[0], staffIds[2]],
    );
  });
});

describe("order flow from sale policies", () => {
  it("keeps a zone in its department while it is a profile's only allowed zone", async () => {
    await seedFixtureVenue("Profile zone move");
    const { source, target, zone, profileId } = await scoped(async (tx) => {
      const source = await createDepartment(tx, { name: "Source" });
      const target = await createDepartment(tx, { name: "Target" });
      const zone = await createServiceZone(tx, { name: "Terrace", departmentId: source.id });
      const [profile] = await seedDeviceProfiles(tx, { name: "Terrace till", formFactor: "pos" });
      await setProfileServiceScope(tx, profile!.id, {
        departmentId: source.id,
        startingZoneId: zone.id,
        allowedZoneIds: [zone.id],
      });
      return { source, target, zone, profileId: profile!.id };
    });
    await expect(
      scoped((tx) => configureZone(tx, { zoneId: zone.id, departmentId: target.id })),
    ).rejects.toMatchObject({
      code: "zone.profile_in_use",
      params: { zoneId: zone.id, profileId },
    });
    expect(await scoped((tx) => resolveZoneContext(tx, zone.id))).toMatchObject({
      departmentId: source.id,
    });
  });

  it("moves a zone's department without resetting overrides, and clears only an explicit order start", async () => {
    await seedFixtureVenue("Move zone row rules");
    await scoped(async (tx) => {
      const source = await createDepartment(tx, { name: "Source" });
      const target = await createDepartment(tx, { name: "Target" });
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: source.id,
        orderStart: "table",
      });
      await tx
        .update(floorZones)
        .set({ paidWhen: "ticket_then_pay", collectionNumber: "numbered" })
        .where(eq(floorZones.id, zone.id));
      const read = () =>
        tx
          .select({
            departmentId: floorZones.departmentId,
            orderStart: floorZones.orderStart,
            paidWhen: floorZones.paidWhen,
            collectionNumber: floorZones.collectionNumber,
          })
          .from(floorZones)
          .where(eq(floorZones.id, zone.id));
      await configureZone(tx, { zoneId: zone.id, departmentId: target.id });
      expect(await read()).toEqual([
        {
          departmentId: target.id,
          orderStart: "table",
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
        },
      ]);
      await configureZone(tx, { zoneId: zone.id, departmentId: target.id, orderStart: null });
      expect(await read()).toEqual([
        {
          departmentId: target.id,
          orderStart: null,
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
        },
      ]);
    });
  });

  it("a new zone carries its department and order start", async () => {
    await seedFixtureVenue("Zone row rules");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Restaurant" });
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department.id,
        orderStart: "table",
      });
      expect(
        await tx
          .select({
            departmentId: floorZones.departmentId,
            orderStart: floorZones.orderStart,
            paidWhen: floorZones.paidWhen,
            collectionNumber: floorZones.collectionNumber,
          })
          .from(floorZones)
          .where(eq(floorZones.id, zone.id)),
      ).toEqual([
        {
          departmentId: department.id,
          orderStart: "table",
          paidWhen: null,
          collectionNumber: null,
        },
      ]);
    });
  });

  it("creates a counter department without reading an obsolete style input", async () => {
    await seedFixtureVenue("Retired create input");
    await scoped(async (tx) => {
      const department = await createDepartment(
        tx,
        Object.assign({ name: "Counter" }, { defaultServiceMode: "table_tab" }),
      );
      const zone = await createServiceZone(tx, {
        name: "Counter",
        departmentId: department.id,
        orderStart: "counter",
      });
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({
        orderStart: "counter",
        paidWhen: "prepay",
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({ serviceMode: "prepay" });
    });
  });

  it("renames a department without reading an obsolete style input", async () => {
    await seedFixtureVenue("Retired update input");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Dining", orderStart: "table" });
      const zone = await createServiceZone(tx, {
        name: "Dining",
        departmentId: department.id,
      });
      await setDepartmentSalePolicyField(tx, department.id, "paidWhen", "ticket_then_pay");
      await updateDepartment(
        tx,
        department.id,
        Object.assign({ name: "Renamed" }, { defaultServiceMode: "prepay" }),
      );
      expect(await listDepartments(tx)).toContainEqual(
        expect.objectContaining({ id: department.id, name: "Renamed", tradingName: "Dining" }),
      );
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({
        orderStart: "table",
        paidWhen: "ticket_then_pay",
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({
        serviceMode: "table_tab",
      });
    });
  });

  it("moves a zone without reading an obsolete style input", async () => {
    await seedFixtureVenue("Retired zone input");
    await scoped(async (tx) => {
      const source = await createDepartment(tx, { name: "Source", orderStart: "counter" });
      const target = await createDepartment(tx, { name: "Target", orderStart: "counter" });
      const zone = await createServiceZone(tx, {
        name: "Dining",
        departmentId: source.id,
        orderStart: "table",
      });
      await setZoneSalePolicyOverride(tx, zone.id, "paidWhen", "ticket_then_pay");
      await configureZone(
        tx,
        Object.assign({ zoneId: zone.id, departmentId: target.id }, { serviceMode: "prepay" }),
      );
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({
        departmentId: target.id,
        orderStart: "table",
        paidWhen: "ticket_then_pay",
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({
        departmentId: target.id,
        serviceMode: "table_tab",
      });
    });
  });

  it.each([
    {
      old: "prepay",
      start: "table",
      zoneStart: null,
      paid: "prepay",
      zonePaid: null,
      want: "table_tab",
      override: null,
    },
    {
      old: "table_tab",
      start: "counter",
      zoneStart: "counter",
      paid: "ticket_then_pay",
      zonePaid: null,
      want: "ticket_then_pay",
      override: null,
    },
    {
      old: "table_tab",
      start: "table",
      zoneStart: "counter",
      paid: "ticket_then_pay",
      zonePaid: null,
      want: "ticket_then_pay",
      override: "ticket_then_pay",
    },
    {
      old: "table_tab",
      start: "table",
      zoneStart: "counter",
      paid: "ticket_then_pay",
      zonePaid: "prepay",
      want: "prepay",
      override: "prepay",
    },
    {
      old: "prepay",
      start: "counter",
      zoneStart: "table",
      paid: "prepay",
      zonePaid: null,
      want: "table_tab",
      override: "table_tab",
    },
  ] as const)(
    "uses $start / $zoneStart / $paid / $zonePaid",
    async ({ start, zoneStart, paid, zonePaid, want }) => {
      await seedFixtureVenue(`Flow ${randomUUID()}`);
      await scoped(async (tx) => {
        const department = await createDepartment(tx, {
          name: "Dining",
          orderStart: start,
        });
        const zone = await createServiceZone(tx, {
          name: "Flow",
          departmentId: department.id,
        });
        await tx.execute(
          sql`update departments set order_start = ${start}, paid_when = ${paid} where id = ${department.id}`,
        );
        await tx.execute(
          sql`update floor_zones set order_start = ${zoneStart}, paid_when = ${zonePaid} where id = ${zone.id}`,
        );
        expect(await resolveZoneContext(tx, zone.id)).toMatchObject({ serviceMode: want });
        const listed = await listServiceZones(tx);
        expect(listed).toMatchObject([{ id: zone.id, serviceMode: want }]);
        expect(listed[0]).not.toHaveProperty("serviceModeOverride");
      });
    },
  );

  it("stores Table on a zone created without a service in a bare department", async () => {
    await seedFixtureVenue(`Default policy ${randomUUID()}`);
    await scoped(async (tx) => {
      const [department] = await tx
        .insert(departments)
        .values({ name: "Dining", tradingName: "Dining" })
        .returning();
      const zone = await createServiceZone(tx, { name: "Flow", departmentId: department!.id });
      expect(
        await tx
          .select({ start: floorZones.orderStart })
          .from(floorZones)
          .where(eq(floorZones.id, zone.id)),
      ).toEqual([{ start: "table" }]);
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({ serviceMode: "table_tab" });
      const listed = await listServiceZones(tx);
      expect(listed).toMatchObject([{ id: zone.id, serviceMode: "table_tab" }]);
      expect(listed[0]).not.toHaveProperty("serviceModeOverride");
    });
  });
});

describe("new department service periods", () => {
  it("names a new department's period in a Spanish venue's staff language", async () => {
    const menu = await scoped((tx) => createMenu(tx, { name: `Menu ${randomUUID()}` }));
    await seedVenue(db, {
      name: `Spanish ${randomUUID()}`,
      invoiceLocales: ["es-ES"],
      defaultMenuId: menu.id,
    });
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "counter" }),
    );
    const periods = await db.execute(
      sql`select name, menu_id from menu_periods where department_id = ${department.id}`,
    );
    expect(periods.rows).toEqual([{ name: STARTER_PERIOD_NAMES.Open.es, menu_id: menu.id }]);
  });

  it("names a new department's period in the working language saved at setup", async () => {
    const menu = await scoped((tx) => createMenu(tx, { name: `Menu ${randomUUID()}` }));
    await seedVenue(db, {
      name: `Valencian ${randomUUID()}`,
      province: "Valencia",
      invoiceLocales: ["es-ES"],
      defaultMenuId: menu.id,
    });
    await scoped((tx) => saveVenueFields(tx, { staffLanguage: "ca-ES-valencia" }, null));
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Terrace", orderStart: "counter" }),
    );
    const periods = await db.execute(
      sql`select name, menu_id from menu_periods where department_id = ${department.id}`,
    );
    expect(periods.rows).toEqual([{ name: STARTER_PERIOD_NAMES.Open.ca, menu_id: menu.id }]);
  });

  it("places the venue's menu in Open from 10:00 to midnight every day", async () => {
    const menu = await scoped((tx) => createMenu(tx, { name: `Menu ${randomUUID()}` }));
    await seedFixtureVenue(`New ${randomUUID()}`);
    await scoped((tx) => setVenueDefaultMenu(tx, menu.id));
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "counter" }),
    );
    const periods = await db.execute(
      sql`select name, menu_id from menu_periods where department_id = ${department.id}`,
    );
    expect(periods.rows).toEqual([{ name: "Open", menu_id: menu.id }]);
    const slots = await db.execute(
      sql`select s.weekday, s.starts_at, s.ends_at from opening_hours s join seasons se on se.id = s.season_id and se.starts_on = '12-01' where s.department_id = ${department.id} order by s.weekday`,
    );
    expect(slots.rows).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        starts_at: "10:00:00",
        ends_at: "00:00:00",
      })),
    );
  });

  it("leaves a menu-less venue without periods", async () => {
    await seedFixtureVenue(`Empty ${randomUUID()}`);
    const empty = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "counter" }),
    );
    expect(
      (await db.execute(sql`select id from menu_periods where department_id = ${empty.id}`)).rows,
    ).toEqual([]);
  });

  async function waitingVenue(dayCutover: string) {
    const menu = await scoped((tx) => createMenu(tx, { name: `Menu ${randomUUID()}` }));
    const id = await seedFixtureVenue(`Waiting ${randomUUID()}`);
    await scoped((tx) => setVenueDefaultMenu(tx, menu.id));
    await db
      .update(businessDaySettingsTable)
      .set({ revision: 2 })
      .where(eq(businessDaySettingsTable.module, "business_day"));
    await db.insert(dayCutoverChanges).values({
      effectiveBusinessDay: "2026-11-04",
      dayCutover: `${dayCutover}:00`,
    });
    return id;
  }
  const terraces = async () =>
    (await db.execute(sql`select name from departments where name = 'Terrace'`)).rows;
  const createTerrace = () =>
    scoped((tx) => createDepartment(tx, { name: "Terrace", orderStart: "counter" }));

  it("with a 21:00 start waiting, refuses a new department whose default week would clash with it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-02T12:00:00Z") });
    try {
      await waitingVenue("21:00");
      await expect(createTerrace()).rejects.toMatchObject({
        code: "hours.clock_change_conflict",
        params: {
          dayCutover: "21:00",
          timeZone: "Europe/Madrid",
          startsAt: "2026-11-04T20:00:00.000Z",
          conflictCount: 7,
          conflicts: expect.arrayContaining([
            expect.objectContaining({
              departmentName: "Terrace",
              startsAt: "10:00",
              endsAt: "00:00",
              reason: "range",
            }),
          ]),
        },
      });
      expect(await terraces()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("with a 03:00 start waiting, adds a department with its default week", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-02T12:00:00Z") });
    try {
      await waitingVenue("03:00");
      const department = await createTerrace();
      expect(department).toMatchObject({ name: "Terrace" });
      expect(await terraces()).toEqual([{ name: "Terrace" }]);
      const slots = await db.execute(
        sql`select s.weekday, s.starts_at, s.ends_at from opening_hours s join seasons se on se.id = s.season_id and se.starts_on = '12-01' where s.department_id = ${department.id} order by s.weekday`,
      );
      expect(slots.rows).toEqual(
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          starts_at: "10:00:00",
          ends_at: "00:00:00",
        })),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

let db: Database;

beforeAll(() => {
  db = suite.db;
});

async function scoped<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(db, async (tx) => {
    return fn(tx);
  });
}

async function seedFixtureVenue(name: string, withDefault = true): Promise<void> {
  await seedVenue(db, { name, invoiceLocales: ["en-GB"] });
  if (withDefault) {
    await db.insert(kitchenStations).values({ name: "Default prep", isDefault: true });
  }
}

async function seedZone(name: string): Promise<string> {
  return (await seedZoneRow(db, { name })).id;
}

async function seedStation(name: string, active = true): Promise<string> {
  const [row] = await db
    .insert(kitchenStations)
    .values({ name, active })
    .returning({ id: kitchenStations.id });
  return row!.id;
}

/**
 * The drizzle session the query-count cases below spy on. `session` is marked `@internal`, so
 * it is on the object at runtime and off the published type.
 */
const sessionOf = (tx: Transaction) =>
  (tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }).session;

/** A served menu's version fields, without its structure and Device Home Page. */
const versionOf = ({ id, name, isDefault, versionId }: ZoneMenu) => ({
  id,
  name,
  isDefault,
  versionId,
});
const stateVersionOf = ({ menuId, versionId }: ZoneMenuState["menus"][number]) => ({
  menuId,
  versionId,
});

/** Publishes the menu's working state, as the dashboard's preview-then-publish does; the version id. */
async function publish(tx: Transaction, menuId: string): Promise<string> {
  const { document } = await buildMenuDocument(tx, menuId);
  return (await publishMenu(tx, menuId, menuDocumentHash(document), "person-1")).versionId;
}

/** Makes a copy of the menu's live version, in the document format before VAT was frozen, live. */
async function liveInEarlierFormat(tx: Transaction, menuId: string, versionId: string) {
  const earlier = randomUUID();
  await tx.execute(sql`
    insert into menu_versions (id, menu_id, number, document, content_hash, created_at, created_by)
    select ${earlier}, menu_id, number + 1, json_set(document, '$.format', 1), 'earlier',
      created_at, created_by
    from menu_versions where id = ${versionId}`);
  await tx.execute(
    sql`update menu_releases set version_id = ${earlier} where menu_id = ${menuId} and state = 'live'`,
  );
}

async function seedUnitTaxpayer(): Promise<{
  eachUnitId: string;
  kgUnitId: string;
}> {
  // `id` is named because only the insert builder generates one.
  const seeded = await db.execute<{ id: string; seed_key: "each" | "kg" }>(sql`
    insert into units (id, seed_key, staff_name, staff_abbreviation, name, abbreviation, precision, hardware_unit) values
      (${randomUUID()}, 'each', 'Each', 'ea', '{"en":"each"}', '{"en":"ea"}', 0, null),
      (${randomUUID()}, 'kg', 'Kilogram', 'kg', '{"en":"kg"}', '{"en":"kg"}', 3, 'kg')
    returning id, seed_key`);
  return {
    eachUnitId: seeded.rows.find((unit) => unit.seed_key === "each")!.id,
    kgUnitId: seeded.rows.find((unit) => unit.seed_key === "kg")!.id,
  };
}

describe("venue service routing", () => {
  it("reports an inactive default station before missing departments", async () => {
    await seedFixtureVenue("No departments", false);
    await db.insert(kitchenStations).values({
      name: "Default prep",
      isDefault: true,
      active: false,
    });

    await scoped(async (tx) => {
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        { code: "venue.default_station_missing" },
        { code: "venue.department_missing" },
      ]);
    });
  });

  it("counts a menu reaching a product only through nested sections as not empty", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Restaurant", orderStart: "table" });
      const zone = (await seedZoneRow(tx, { name: "Terrace", departmentId: department.id })).id;
      await configureZone(tx, { zoneId: zone, departmentId: department.id });
      const menu = await createMenu(tx, { name: "Terrace menu" });
      await offerMenuThroughZone(tx, zone, menu.id, { makeDefault: true });
      const { rootSectionId } = await readMenuStructure(tx, menu.id);
      const drinks = await createSectionIn(tx, rootSectionId, { internalName: "Drinks" });
      const soft = await createSectionIn(tx, drinks.id, { internalName: "Soft drinks" });
      const menuEmpty = {
        code: "zone.menu_empty",
        zoneId: zone,
        zoneName: "Terrace",
        menuId: menu.id,
        menuName: "Terrace menu",
      };
      // Sections alone sell nothing.
      await publish(tx, menu.id);
      await expect(listVenueReadiness(tx)).resolves.toEqual([menuEmpty]);

      const product = await createProduct(tx, {
        categoryId: null,
        name: "Lemonade",
        pricingUnit: "each",
        unitPrice: "3.00",
      });
      await addMember(tx, soft.id, { kind: "product", productId: product.id });
      await publish(tx, menu.id);
      await expect(listVenueReadiness(tx)).resolves.toEqual([]);
    });
  });

  it("counts a department painted in one season alone as placed, and one painted nowhere as not", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    await scoped(async (tx) => {
      const restaurant = await createDepartment(tx, { name: "Restaurant", orderStart: "table" });
      const bar = await createDepartment(tx, { name: "Bar", orderStart: "counter" });
      const menu = await createMenu(tx, { name: "Lunch menu" });
      const lunch = await saveMenuPeriod(tx, restaurant.id, {
        name: "Lunch",
        menuId: menu.id,
        staffMenuIds: [],
        colour: "blue",
      });
      const summer = (await ensureDefaultSeasons(tx)).find((season) => season.name === "Summer")!;
      await replaceMenuWeek(
        tx,
        restaurant.id,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: weekday === 3 ? [{ periodId: lunch.id, startsAt: "12:00", endsAt: "15:00" }] : [],
        })),
        new Date("2026-10-02T10:00:00Z"),
        1,
        { seasonId: summer.id },
      );
      const noPeriods = (await listVenueReadiness(tx)).filter(
        (issue) => issue.code === "department.no_periods",
      );
      expect(noPeriods).toEqual([
        { code: "department.no_periods", departmentId: bar.id, departmentName: "Bar" },
      ]);
    });
  });

  it("reports incomplete active zones and cascades department removal", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");

    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Restaurant", orderStart: "table" });
      const zone = (await seedZoneRow(tx, { name: "Terrace", departmentId: department.id })).id;
      const otherDepartment = await createDepartment(tx, { name: "Bar", orderStart: "counter" });
      const missingBar = {
        code: "department.no_periods",
        departmentId: otherDepartment.id,
        departmentName: "Bar",
      };
      const missingRestaurant = {
        code: "department.no_periods",
        departmentId: department.id,
        departmentName: "Restaurant",
      };
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        missingBar,
        missingRestaurant,
        { code: "zone.menu_unpublished", zoneId: zone, zoneName: "Terrace" },
      ]);

      await configureZone(tx, {
        zoneId: zone,
        departmentId: department.id,
      });
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        missingBar,
        missingRestaurant,
        { code: "zone.menu_unpublished", zoneId: zone, zoneName: "Terrace" },
      ]);

      const menu = await createMenu(tx, { name: "Terrace menu" });
      await offerMenuThroughZone(tx, zone, menu.id, {
        makeDefault: true,
      });
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        missingBar,
        { code: "zone.menu_unpublished", zoneId: zone, zoneName: "Terrace" },
      ]);
      await publish(tx, menu.id);
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        missingBar,
        {
          code: "zone.menu_empty",
          zoneId: zone,
          zoneName: "Terrace",
          menuId: menu.id,
          menuName: "Terrace menu",
        },
      ]);

      await expect(
        (async () => {
          await tx.execute(
            sql`update floor_zones set active = false where id in (select id from floor_zones where department_id = ${department.id})`,
          );
          await tx.execute(sql`update departments set active = false where id = ${department.id}`);
        })(),
      ).resolves.toBeUndefined();

      await tx.execute(sql`update floor_zones set active = false where id = ${zone}`);
      await expect(
        (async () => {
          await tx.execute(
            sql`update floor_zones set active = false where id in (select id from floor_zones where department_id = ${department.id})`,
          );
          await tx.execute(sql`update departments set active = false where id = ${department.id}`);
        })(),
      ).resolves.toBeUndefined();
      await tx.execute(sql`update departments set active = false where id = ${otherDepartment.id}`);
      await expect(listVenueReadiness(tx)).resolves.toEqual([{ code: "venue.department_missing" }]);
    });
  });

  it("routes one cocktail to the bar serving its service zone", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    const upstairsZone = await seedZone("Upstairs");
    const downstairsZone = await seedZone("Downstairs");
    const upstairsBar = await seedStation("Upstairs bar");
    const downstairsBar = await seedStation("Downstairs bar");

    await scoped(async (tx) => {
      const department = await createDepartment(tx, {
        name: "Restaurant and bar",
        orderStart: "table",
      });
      await configureZone(tx, {
        zoneId: upstairsZone,
        departmentId: department.id,
      });
      await configureZone(tx, {
        zoneId: downstairsZone,
        departmentId: department.id,
        orderStart: "counter",
      });
      await expect(listServiceZones(tx)).resolves.toEqual([
        {
          id: downstairsZone,
          name: "Downstairs",
          departmentId: department.id,
          departmentName: "Restaurant and bar",
          serviceMode: "prepay",
        },
        {
          id: upstairsZone,
          name: "Upstairs",
          departmentId: department.id,
          departmentName: "Restaurant and bar",
          serviceMode: "table_tab",
        },
      ]);
      await createMenu(tx, { name: "Drinks" });
      const category = await createCategory(tx, { name: "Cocktails" });
      const negroni = await createProduct(tx, {
        categoryId: category.id,
        name: "Negroni",
        pricingUnit: "each",
        unitPrice: "9.00",
      });
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: category.id }, zoneId: upstairsZone },
        { kind: "station", stationId: upstairsBar },
      );
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: category.id }, zoneId: downstairsZone },
        { kind: "station", stationId: downstairsBar },
      );

      await expect(
        resolveMakers(tx, upstairsZone, [negroni.id], new Date("2026-10-02T18:30:00Z")),
      ).resolves.toEqual(
        new Map([
          [negroni.id, { kind: "made", route: { kind: "station", stationId: upstairsBar } }],
        ]),
      );
      await expect(
        resolveMakers(tx, downstairsZone, [negroni.id], new Date("2026-10-02T18:30:00Z")),
      ).resolves.toEqual(
        new Map([
          [negroni.id, { kind: "made", route: { kind: "station", stationId: downstairsBar } }],
        ]),
      );
    });
  });

  it("uses counter service, lists zone offers, and freezes the order context", async () => {
    const { kgUnitId } = await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    const zone = await seedZone("Deli counter");
    const nodeId = await seedNode(db);

    await scoped(async (tx) => {
      const department = await createDepartment(tx, {
        name: "Deli",
        orderStart: "counter",
      });
      await configureZone(tx, {
        zoneId: zone,
        orderStart: "counter",
        departmentId: department.id,
      });
      const menu = await createMenu(tx, { name: "Deli takeaway" });
      const category = await createCategory(tx, { name: "Cold cuts" });
      const ham = await createProduct(tx, {
        categoryId: category.id,
        name: "Sliced ham",
        pricingUnit: "weight",
        unitPrice: "0.00",
      });
      const offer = await addProductToMenu(tx, {
        menuId: menu.id,
        productId: ham.id,
        grossPrice: "24.90",
      });
      const hiddenMenu = await createMenu(tx, { name: "Staff" });
      const hiddenOffer = await addProductToMenu(tx, {
        menuId: hiddenMenu.id,
        productId: ham.id,
        grossPrice: "1.00",
      });
      await offerMenuThroughZone(tx, zone, menu.id, {
        makeDefault: true,
      });
      const versionId = await publish(tx, menu.id);
      await publish(tx, hiddenMenu.id);
      await tx.execute(sql`
        update floor_zones set is_counter_default = true
        where id = ${zone}`);

      await tx.execute(sql`
        insert into working_orders (id, source, node_id, order_number, opened_at, dining) values ('00000000-0000-4000-8000-000000000001', 'dashboard', ${nodeId}, 1, ${new Date().toISOString()}, 'eat_in')`);
      await recordOrderServiceContext(tx, "00000000-0000-4000-8000-000000000001", zone);
      const workingLineId = "00000000-0000-4000-8000-000000000002";
      await tx.insert(workingOrderLines).values({
        id: workingLineId,
        workingOrderId: "00000000-0000-4000-8000-000000000001",
        lineNo: 1,
        productId: ham.id,
        name: "Sliced ham",
        descriptions: { "en-GB": "Sliced ham" },
        // 250 g, counted in whole thousandths.
        quantity: 250,
        unitPriceGross: 2490,
        lineTotal: 623,
        category: "Cold cuts",
      });
      await stampFixtureLineContexts(
        tx,
        "00000000-0000-4000-8000-000000000001",
        [{ workingOrderLineId: workingLineId, menuItemId: offer.id }],
        await listZoneOffers(tx, zone),
      );
      await configureZone(tx, {
        zoneId: zone,
        departmentId: department.id,
        orderStart: "counter",
      });

      await expect(resolveZoneContext(tx, zone)).resolves.toMatchObject({
        serviceMode: "prepay",
      });
      await expect(
        getOrderServiceContext(tx, "00000000-0000-4000-8000-000000000001"),
      ).resolves.toEqual({
        zoneId: zone,
        departmentId: department.id,
        serviceMode: "prepay",
        tablePayFirst: false,
      });
      const visible = await listZoneOffers(tx, zone);
      expect(visible.defaultMenuId).toBe(menu.id);
      expect(visible.menus.map(versionOf)).toEqual([
        { id: menu.id, name: "Deli takeaway", isDefault: true, versionId },
      ]);
      await expect(resolveNewOrderZone(tx, {})).resolves.toMatchObject({
        zoneId: zone,
        departmentId: department.id,
        serviceMode: "prepay",
      });
      await setZoneSalePolicyOverride(tx, zone, "paidWhen", "ticket_then_pay");
      await expect(resolveZoneContext(tx, zone)).resolves.toMatchObject({
        serviceMode: "ticket_then_pay",
      });
      await expect(resolveNewOrderZone(tx, {})).resolves.toMatchObject({
        zoneId: zone,
        departmentId: department.id,
        serviceMode: "ticket_then_pay",
      });
      await setZoneSalePolicyOverride(tx, zone, "paidWhen", null);
      expect(visible.offers).toHaveLength(1);
      expect(visible.offers[0]).toMatchObject({
        id: offer.id,
        productId: ham.id,
        grossPrice: "24.90",
      });
      // Published, but on a menu the zone does not sell.
      await expect(
        stampFixtureLineContexts(
          tx,
          "00000000-0000-4000-8000-000000000001",
          [{ workingOrderLineId: workingLineId, menuItemId: hiddenOffer.id }],
          visible,
        ),
      ).rejects.toMatchObject({ code: "service_zone.offer_not_allowed" });
      await tx.execute(sql`
        update menus set name = 'Renamed menu'
        where id = ${menu.id}`);
      await tx.execute(sql`
        update departments set name = 'Renamed department'
        where id = ${department.id}`);
      await expect(
        listWorkingLineContexts(tx, "00000000-0000-4000-8000-000000000001"),
      ).resolves.toEqual([
        expect.objectContaining({
          workingOrderLineId: workingLineId,
          menuItemId: offer.id,
          menuName: "Deli takeaway",
          categoryName: "Cold cuts",
          unitId: kgUnitId,
          unitName: { en: "kg" },
          unitPrecision: 3,
          hardwareUnit: "kg",
        }),
      ]);
      const attribution = await tx.execute<{
        menu_name: string;
        department_name: string;
        category_name: string;
      }>(sql`
        select menu_name, department_name, offer_category_name as category_name
        from working_order_lines
        where id = ${workingLineId}`);
      expect(attribution.rows).toEqual([
        {
          menu_name: "Deli takeaway",
          department_name: "Deli",
          category_name: "Cold cuts",
        },
      ]);

      const copiedOrderId = "00000000-0000-4000-8000-000000000003";
      await tx.execute(sql`
        insert into working_orders (id, source, node_id, order_number, opened_at, dining) values (${copiedOrderId}, 'dashboard', ${nodeId}, 2, ${new Date().toISOString()}, 'eat_in')`);
      await copyOrderServiceContext(tx, "00000000-0000-4000-8000-000000000001", copiedOrderId);
      await expect(getOrderServiceContext(tx, copiedOrderId)).resolves.toEqual({
        zoneId: zone,
        departmentId: department.id,
        serviceMode: "prepay",
        tablePayFirst: false,
      });
    });
  });

  it("records a working line context for a product with no unit (Each)", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    const zone = await seedZone("Deli counter");
    const nodeId = await seedNode(db);

    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Deli", orderStart: "counter" });
      await configureZone(tx, { zoneId: zone, departmentId: department.id });
      const menu = await createMenu(tx, { name: "Deli takeaway" });
      // Clearing its stored unit makes the offer read resolve it to the synthetic Each unit.
      const sweets = await createProduct(tx, {
        categoryId: null,
        name: "Loose sweets",
        pricingUnit: "each",
        unitPrice: "0.00",
      });
      await tx.execute(sql`update products set unit_id = null where id = ${sweets.id}`);
      const offer = await addProductToMenu(tx, {
        menuId: menu.id,
        productId: sweets.id,
        grossPrice: "1.20",
      });
      await offerMenuThroughZone(tx, zone, menu.id, {
        makeDefault: true,
      });
      await publish(tx, menu.id);
      await tx.execute(sql`
        update floor_zones set is_counter_default = true
        where id = ${zone}`);

      const orderId = "00000000-0000-4000-8000-000000000101";
      const workingLineId = "00000000-0000-4000-8000-000000000102";
      await tx.execute(sql`
        insert into working_orders (id, source, node_id, order_number, opened_at, dining)
        values (${orderId}, 'dashboard', ${nodeId}, 1, ${new Date().toISOString()}, 'eat_in')`);
      await recordOrderServiceContext(tx, orderId, zone);
      await tx.insert(workingOrderLines).values({
        id: workingLineId,
        workingOrderId: orderId,
        lineNo: 1,
        productId: sweets.id,
        name: "Loose sweets",
        descriptions: { "en-GB": "Loose sweets" },
        quantity: 1000,
        unitPriceGross: 120,
        lineTotal: 120,
        category: "Uncategorised",
      });

      await expect(
        stampFixtureLineContexts(
          tx,
          orderId,
          [{ workingOrderLineId: workingLineId, menuItemId: offer.id }],
          await listZoneOffers(tx, zone),
        ),
      ).resolves.not.toThrow();

      const ctx = await tx.execute<{ unit_id: string }>(sql`
        select unit_id from working_order_lines
        where id = ${workingLineId}`);
      expect(ctx.rows[0]!.unit_id).toBe("00000000-0000-0000-0000-000000000001");
    });
  });

  it("refuses missing configuration and supports explicit no-preparation", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    const zone = await seedZone("Terrace");

    await scoped(async (tx) => {
      const department = await createDepartment(tx, {
        name: "Restaurant",
        tradingName: "Terrace restaurant",
        orderStart: "table",
      });
      await expect(
        configureZone(tx, {
          zoneId: "00000000-0000-4000-8000-000000000099",
          departmentId: department.id,
        }),
      ).rejects.toMatchObject({ code: "service_zone.not_found" });
      await expect(
        configureZone(tx, {
          zoneId: zone,
          departmentId: "00000000-0000-4000-8000-000000000099",
        }),
      ).rejects.toMatchObject({ code: "department.not_found" });
      await expect(
        offerMenuThroughZone(tx, zone, "00000000-0000-4000-8000-000000000099"),
      ).rejects.toMatchObject({ code: "menu.not_found" });

      const menu = await createMenu(tx, { name: "Terrace" });
      await expect(
        offerMenuThroughZone(tx, "00000000-0000-4000-8000-000000000099", menu.id),
      ).rejects.toMatchObject({
        code: "service_zone.not_found",
      });
      await configureZone(tx, {
        zoneId: zone,
        departmentId: department.id,
        orderStart: "counter",
      });
      await offerMenuThroughZone(tx, zone, menu.id);
      const versionId = await publish(tx, menu.id);
      const terrace = await listZoneOffers(tx, zone);
      expect({ ...terrace, menus: terrace.menus.map(versionOf) }).toEqual({
        defaultMenuId: menu.id,
        service: {
          open: true,
          zoneOpen: true,
          closedZoneName: null,
          periodName: "Always",
          periodOccurrenceKey: expect.any(String),
          nextPeriod: null,
          keepOpen: {
            periodId: expect.any(String),
            periodName: "Always",
            endsAt: "06:00",
            running: true,
          },
        },
        menus: [{ id: menu.id, name: "Terrace", isDefault: true, versionId }],
        offers: [],
        setMenus: [],
        liveFields: NO_LIVE_FIELDS,
      });
      await expect(
        getOrderServiceContext(tx, "00000000-0000-4000-8000-000000000099"),
      ).rejects.toMatchObject({ code: "order.service_context_missing" });
    });
  });
});

async function seedRoutingVenue() {
  await seedUnitTaxpayer();
  await seedFixtureVenue("Venue");
  let zone: string;
  let otherZone: string;
  const cfg = {};
  await scoped(async (tx) => {
    const department = await createDepartment(tx, {
      name: "Restaurant",
      orderStart: "table",
    });
    zone = (await seedZoneRow(tx, { name: "Dining room", departmentId: department.id })).id;
    otherZone = (await seedZoneRow(tx, { name: "Terrace", departmentId: department.id })).id;
    await configureZone(tx, { zoneId: zone, departmentId: department.id });
    await configureZone(tx, { zoneId: otherZone, departmentId: department.id });
  });
  return {
    cfg,
    zoneId: zone!,
    otherZoneId: otherZone!,
  };
}

async function insertStation(tx: Transaction, name: string): Promise<string> {
  const [row] = await tx
    .insert(kitchenStations)
    .values({ name })
    .returning({ id: kitchenStations.id });
  return row!.id;
}

async function productWithCategory(
  tx: Transaction,
  name: string,
  withCategory = true,
): Promise<{ id: string; categoryId: string }> {
  const category = withCategory ? await createCategory(tx, { name: `${name} category` }) : null;
  const product = await createProduct(tx, {
    categoryId: category?.id ?? null,
    name,
    pricingUnit: "each",
    unitPrice: "0.00",
  });
  return { id: product.id, categoryId: category?.id ?? "" };
}

async function rejection(promise: Promise<unknown>): Promise<{ code: string; params: unknown }> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof AppError)) throw new Error(`expected an AppError, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

const station = (stationId: string) => ({ kind: "station" as const, stationId });
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000099";

describe("routing outcomes and menu readiness", () => {
  it("uses a product's cell in its zone ahead of its category's Every zone cell, which still routes another zone", async () => {
    const { zoneId, otherZoneId } = await seedRoutingVenue();
    await scoped(async (tx) => {
      const kitchen = await insertStation(tx, "Kitchen");
      const bar = await insertStation(tx, "Bar");
      await createMenu(tx, { name: "Drinks" });
      const cocktail = await productWithCategory(tx, "Cocktail");
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: cocktail.categoryId }, zoneId: null },
        station(kitchen),
      );
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: cocktail.id }, zoneId },
        station(bar),
      );

      await expect(
        resolveMakers(tx, zoneId, [cocktail.id], new Date("2026-10-02T18:30:00Z")),
      ).resolves.toEqual(new Map([[cocktail.id, { kind: "made", route: station(bar) }]]));
      await expect(
        resolveMakers(tx, otherZoneId, [cocktail.id], new Date("2026-10-02T18:30:00Z")),
      ).resolves.toEqual(new Map([[cocktail.id, { kind: "made", route: station(kitchen) }]]));
    });
  });

  it("treats a category cell naming a switched-off station without an active default as a dead end", async () => {
    const { zoneId } = await seedRoutingVenue();
    await scoped(async (tx) => {
      await tx
        .update(kitchenStations)
        .set({ isDefault: false })
        .where(sql`true`);
      const kitchen = await insertStation(tx, "Kitchen");
      const closedGrill = await insertStation(tx, "Closed grill");
      const parent = await createCategory(tx, { name: "Food" });
      const child = await createCategory(tx, { name: "Grilled", parentId: parent.id });
      await createMenu(tx, { name: "Menu" });
      const steak = await createProduct(tx, {
        categoryId: child.id,
        name: "Steak",
        pricingUnit: "each",
        unitPrice: "10.00",
      });
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: parent.id }, zoneId: null },
        station(kitchen),
      );
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: child.id }, zoneId: null },
        station(closedGrill),
      );
      await tx
        .update(kitchenStations)
        .set({ active: false })
        .where(eq(kitchenStations.id, closedGrill));

      await expect(
        resolveMakers(tx, zoneId, [steak.id], new Date("2026-10-02T18:30:00Z")),
      ).resolves.toEqual(new Map([[steak.id, { kind: "no_replacement", stationId: closedGrill }]]));
    });
  });

  // A sold-out product remains visible and still fills the live menu.
  it("serves an Unavailable product marked while readiness still judges its setup", async () => {
    const { zoneId, otherZoneId } = await seedRoutingVenue();
    await scoped(async (tx) => {
      const menu = await createMenu(tx, { name: "Tapas" });
      const croquette = await createProduct(tx, {
        categoryId: null,
        name: "Croquetas",
        pricingUnit: "each",
        unitPrice: "0.00",
        available: false,
      });
      const offer = await addProductToMenu(tx, {
        menuId: menu.id,
        productId: croquette.id,
        grossPrice: "6.00",
      });
      await offerMenuThroughZone(tx, zoneId, menu.id, { makeDefault: true });
      await publish(tx, menu.id);

      const served = (await listZoneOffers(tx, zoneId)).offers;
      expect(served.map((row) => [row.id, row.available])).toEqual([[offer.id, false]]);
      await expect(listVenueReadiness(tx)).resolves.toEqual([]);
      expect(
        (await listZoneOffers(tx, otherZoneId)).offers.map((row) => [row.id, row.available]),
      ).toEqual([[offer.id, false]]);

      await tx.execute(sql`update products set available = true where id = ${croquette.id}`);
      expect(
        (await listZoneOffers(tx, zoneId)).offers.map((row) => [row.id, row.available]),
      ).toEqual([[offer.id, true]]);
    });
  });
});

describe("service zone name refusals", () => {
  it("lists service zones and setup issues by name despite saved positions", async () => {
    await seedFixtureVenue("Ordered zones");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Restaurant", orderStart: "counter" });
      const terrace = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department.id,
        orderStart: "table",
      });
      const bar = await createServiceZone(tx, {
        name: "Bar",
        departmentId: department.id,
        orderStart: "counter",
      });
      await tx.update(floorZones).set({ displayOrder: 7 }).where(eq(floorZones.id, bar.id));
      expect((await listServiceZones(tx)).map((z) => [z.id, z.departmentId])).toEqual([
        [bar.id, department.id],
        [terrace.id, department.id],
      ]);
      expect(
        (await listVenueReadiness(tx)).filter((issue) => issue.code === "zone.menu_unpublished"),
      ).toEqual([
        { code: "zone.menu_unpublished", zoneId: bar.id, zoneName: "Bar" },
        { code: "zone.menu_unpublished", zoneId: terrace.id, zoneName: "Terrace" },
      ]);
    });
  });

  it("keeps a primary-key clash as an internal database error", async () => {
    await seedFixtureVenue("Zone key collision");
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "counter" }),
    );
    const existing = await scoped((tx) =>
      createServiceZone(tx, { name: "Terrace", departmentId: department.id }),
    );
    const generateId = vi
      .spyOn(floorZones.id as unknown as { defaultFn: () => string }, "defaultFn")
      .mockReturnValue(existing.id);
    try {
      await expect(
        scoped((tx) => createServiceZone(tx, { name: "Garden", departmentId: department.id })),
      ).rejects.toMatchObject({
        errcode: 1555,
        message: "UNIQUE constraint failed: floor_zones.id",
      });
    } finally {
      generateId.mockRestore();
    }
    expect(await scoped((tx) => listServiceZones(tx))).toEqual([
      expect.objectContaining({ id: existing.id, name: "Terrace", departmentId: department.id }),
    ]);
  });

  it("reports a duplicate zone name and leaves its original assignment intact", async () => {
    await seedFixtureVenue("Zone name collision");
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "counter" }),
    );
    const existing = await scoped((tx) =>
      createServiceZone(tx, { name: "Terrace", departmentId: department.id }),
    );
    await expect(
      scoped((tx) => createServiceZone(tx, { name: "Terrace", departmentId: department.id })),
    ).rejects.toMatchObject({ code: "zone.name_taken", params: { name: "Terrace" } });
    expect(await scoped((tx) => listServiceZones(tx))).toEqual([
      expect.objectContaining({ id: existing.id, name: "Terrace", departmentId: department.id }),
    ]);
  });
});

describe("keeping tables out of counter zones", () => {
  async function seating() {
    await seedFixtureVenue("Bar seating");
    return scoped(async (tx) => {
      const serving = await createDepartment(tx, { name: "Dining", orderStart: "table" });
      const pickup = await createDepartment(tx, { name: "Takeaway", orderStart: "counter" });
      const zone = await createServiceZone(tx, { name: "Bar seating", departmentId: serving.id });
      return { serving, pickup, zone };
    });
  }

  it("keeps a table zone independent of department settings when its stored service is empty", async () => {
    const { serving, zone } = await seating();
    await scoped(async (tx) => {
      await tx.update(floorZones).set({ orderStart: null }).where(eq(floorZones.id, zone.id));
      await tx.insert(floorPlanTables).values({ zoneId: zone.id, label: "Spare" });
      await updateDepartment(tx, serving.id, { orderStart: "counter" });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({ serviceMode: "table_tab" });
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({ orderStart: "table" });
      expect((await listSalePolicies(tx)).zones[0]!.effective.orderStart).toBe("table");
      expect(await listServiceZones(tx)).toMatchObject([{ id: zone.id, serviceMode: "table_tab" }]);
    });
  });

  it("refuses to switch a zone with a saved spare to counter service", async () => {
    const { zone } = await seating();
    await scoped(async (tx) => {
      await tx.insert(floorPlanTables).values({ zoneId: zone.id, label: "Spare" });
    });
    await expect(
      scoped((tx) => setZoneSalePolicyOverride(tx, zone.id, "orderStart", "counter")),
    ).rejects.toMatchObject({
      code: "zone.counter_has_tables",
      params: { field: "orderStart", zoneName: "Bar seating" },
    });
    expect(await scoped((tx) => resolveSalePolicy(tx, zone.id))).toMatchObject({
      orderStart: "table",
    });
  });

  it("refuses to switch a zone with tables on today's floor to counter service", async () => {
    const { zone } = await seating();
    await scoped(async (tx) => {
      await tx.insert(diningTables).values({ zoneId: zone.id, label: "Today", onFloor: true });
    });
    await expect(
      scoped((tx) => setZoneSalePolicyOverride(tx, zone.id, "orderStart", "counter")),
    ).rejects.toMatchObject({
      code: "zone.counter_has_tables",
      params: { field: "orderStart", zoneName: "Bar seating" },
    });
  });

  it("keeps table service on a move and refuses a simultaneous switch to counter", async () => {
    const { pickup, zone } = await seating();
    await scoped(async (tx) => {
      await tx.insert(floorPlanTables).values({ zoneId: zone.id, label: "Spare" });
    });
    await expect(
      scoped((tx) =>
        configureZone(tx, { zoneId: zone.id, departmentId: pickup.id, orderStart: "counter" }),
      ),
    ).rejects.toMatchObject({
      code: "zone.counter_has_tables",
      params: { field: "orderStart", zoneName: "Bar seating" },
    });
    await scoped((tx) => configureZone(tx, { zoneId: zone.id, departmentId: pickup.id }));
    expect(await scoped((tx) => resolveSalePolicy(tx, zone.id))).toMatchObject({
      departmentId: pickup.id,
      orderStart: "table",
    });
  });
});

describe("departments", () => {
  it("keeps inherited sale rules when configuring its existing assignment", async () => {
    await seedFixtureVenue("Repair zone policy");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Dining", orderStart: "table" });
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department.id,
      });
      await tx
        .update(floorZones)
        .set({ orderStart: null, paidWhen: null, collectionNumber: null })
        .where(eq(floorZones.id, zone.id));
      await configureZone(tx, { zoneId: zone.id, departmentId: department.id });
      expect(
        await tx
          .select({
            zoneId: floorZones.id,
            orderStart: floorZones.orderStart,
            paidWhen: floorZones.paidWhen,
            collectionNumber: floorZones.collectionNumber,
          })
          .from(floorZones)
          .where(eq(floorZones.id, zone.id)),
      ).toEqual([
        {
          zoneId: zone.id,
          orderStart: null,
          paidWhen: null,
          collectionNumber: null,
        },
      ]);
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({
        orderStart: "table",
        paidWhen: "prepay",
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({
        serviceMode: "table_tab",
      });
    });
  });

  it("keeps all existing zone sale overrides when moving its assignment", async () => {
    await seedFixtureVenue("Retain zone policy");
    await scoped(async (tx) => {
      const first = await createDepartment(tx, { name: "Dining", orderStart: "table" });
      const second = await createDepartment(tx, { name: "Bar", orderStart: "table" });
      const zone = await createServiceZone(tx, { name: "Terrace", departmentId: first.id });
      const overrides = {
        orderStart: "counter" as const,
        paidWhen: "ticket_then_pay" as const,
        collectionNumber: "numbered" as const,
      };
      await tx.update(floorZones).set(overrides).where(eq(floorZones.id, zone.id));
      await configureZone(tx, { zoneId: zone.id, departmentId: second.id });
      expect(
        await tx
          .select({
            zoneId: floorZones.id,
            orderStart: floorZones.orderStart,
            paidWhen: floorZones.paidWhen,
            collectionNumber: floorZones.collectionNumber,
          })
          .from(floorZones)
          .where(eq(floorZones.id, zone.id)),
      ).toEqual([
        {
          zoneId: zone.id,
          ...overrides,
        },
      ]);
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({
        departmentId: second.id,
        ...overrides,
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({
        departmentId: second.id,
        serviceMode: "ticket_then_pay",
      });
    });
  });

  it("creates a zone with explicit order start", async () => {
    await seedFixtureVenue("Explicit zone start");
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "table" }),
    );
    const zone = await scoped((tx) =>
      createServiceZone(tx, {
        name: "Counter",
        departmentId: department.id,
        orderStart: "counter",
      }),
    );
    expect(db.all(sql`select order_start from floor_zones where id=${zone.id}`)).toEqual([
      { order_start: "counter" },
    ]);
  });

  it("stores order-start inputs and resolves zone overrides", async () => {
    await seedFixtureVenue("Order start storage");
    const row = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "table" }),
    );
    const readDepartment = () =>
      db.all(sql`select order_start from departments where id=${row.id}`);
    expect(readDepartment()).toEqual([{ order_start: "table" }]);
    const zone = await scoped((tx) =>
      createServiceZone(tx, { name: "Terrace", departmentId: row.id }),
    );
    const readZone = () => db.all(sql`select order_start from floor_zones where id=${zone.id}`);
    for (const [input, , start] of [
      [{ orderStart: "counter" }, "ticket_then_pay", "counter"],
      [{ orderStart: "counter" }, "ticket_then_pay", "counter"],
      [{ orderStart: "table" }, "table_tab", "table"],
      [{ orderStart: "counter" }, "prepay", "counter"],
      [{ orderStart: null }, null, null],
      [{ orderStart: "table" }, "table_tab", "table"],
      [{ orderStart: null }, null, null],
    ] as const) {
      await scoped((tx) => configureZone(tx, { zoneId: zone.id, departmentId: row.id, ...input }));
      expect(readZone()).toEqual([{ order_start: start }]);
      expect(await scoped((tx) => resolveSalePolicy(tx, zone.id))).toMatchObject({
        orderStart: start ?? "table",
      });
      const listed = await scoped((tx) => listSalePolicies(tx));
      expect(listed.departments).toContainEqual(
        expect.objectContaining({ departmentId: row.id, orderStart: "table" }),
      );
      expect(listed.zones).toContainEqual(
        expect.objectContaining({
          zoneId: zone.id,
          orderStart: start,
          effective: expect.objectContaining({ orderStart: start ?? "table" }),
        }),
      );
    }
    for (const [, start] of [
      ["prepay", "counter"],
      ["ticket_then_pay", "counter"],
      ["table_tab", "table"],
    ] as const) {
      await scoped((tx) =>
        updateDepartment(tx, row.id, {
          name: row.name,
          tradingName: row.tradingName,
          orderStart: start,
        }),
      );
      expect(readDepartment()).toEqual([{ order_start: start }]);
    }
    await scoped((tx) =>
      updateDepartment(tx, row.id, {
        name: row.name,
        tradingName: row.tradingName,
        orderStart: "counter",
      }),
    );
    await scoped((tx) => setDepartmentSalePolicyField(tx, row.id, "orderStart", "counter"));
    expect(readDepartment()).toEqual([{ order_start: "counter" }]);
    await scoped((tx) => setDepartmentSalePolicyField(tx, row.id, "orderStart", "table"));
    expect(readDepartment()).toEqual([{ order_start: "table" }]);
    await scoped((tx) =>
      updateDepartment(tx, row.id, {
        name: row.name,
        tradingName: row.tradingName,
        orderStart: "counter",
      }),
    );
    expect(readDepartment()).toEqual([{ order_start: "counter" }]);
    for (const [value] of [
      ["counter", "prepay"],
      ["table", "table_tab"],
      [null, null],
    ] as const) {
      await scoped((tx) => setZoneSalePolicyOverride(tx, zone.id, "orderStart", value));
      expect(readZone()).toEqual([{ order_start: value }]);
    }
    for (const [style, start] of [
      ["table_tab", "table", "table_tab"],
      ["prepay", "counter", "prepay"],
      ["ticket_then_pay", "counter", "prepay"],
    ] as const) {
      const created = await scoped((tx) =>
        createDepartment(tx, { name: `Created ${style}`, orderStart: start }),
      );
      expect(db.all(sql`select order_start from departments where id=${created.id}`)).toEqual([
        { order_start: start },
      ]);
    }
    await scoped((tx) =>
      configureZone(tx, {
        zoneId: zone.id,
        departmentId: row.id,
        orderStart: "counter",
      }),
    );
    await scoped((tx) => setZoneSalePolicyOverride(tx, zone.id, "orderStart", "counter"));
    expect(readZone()).toEqual([{ order_start: "counter" }]);
    const defaulted = await scoped((tx) => createDepartment(tx, { name: "Default counter" }));
    expect(db.all(sql`select order_start from departments where id=${defaulted.id}`)).toEqual([
      { order_start: "counter" },
    ]);
  });

  it("resolves a recorded zone's receipt policy after the zone is deactivated", async () => {
    await seedFixtureVenue("Retained sale policy");
    const zoneId = await seedZone("Old counter");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "counter",
      });
      await configureZone(tx, { zoneId, departmentId: department.id });
      await setZoneSalePolicyOverride(tx, zoneId, "collectionNumber", "numbered");
      await tx.execute(sql`update floor_zones set active = false where id = ${zoneId}`);
    });

    await expect(scoped((tx) => resolveSalePolicy(tx, zoneId))).resolves.toMatchObject({
      zoneId,
    });
    await expect(
      scoped((tx) => setZoneSalePolicyOverride(tx, zoneId, "collectionNumber", "none")),
    ).rejects.toMatchObject({ code: "service_zone.not_found" });
  });

  it("clears one zone override without changing another policy field", async () => {
    await seedFixtureVenue("Cleared sale override");
    const zoneId = await seedZone("Terrace");
    const department = await scoped(async (tx) => {
      const row = await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "counter",
      });
      await configureZone(tx, { zoneId, departmentId: row.id });
      return row;
    });

    await scoped(async (tx) => {
      await setDepartmentSalePolicyField(tx, department.id, "collectionNumber", "numbered");
      await setZoneSalePolicyOverride(tx, zoneId, "paidWhen", "ticket_then_pay");
      await setZoneSalePolicyOverride(tx, zoneId, "collectionNumber", "none");
      await setZoneSalePolicyOverride(tx, zoneId, "collectionNumber", null);
      await expect(resolveSalePolicy(tx, zoneId)).resolves.toMatchObject({
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
      });
    });
  });

  it("inherits payment, collection and receipt settings from the department", async () => {
    await seedFixtureVenue("Inherited sale policy");
    const zoneId = await seedZone("Terrace");
    const department = await scoped(async (tx) => {
      const row = await createDepartment(tx, {
        name: "Restaurant",
        tradingName: "Terrace Kitchen",
        orderStart: "counter",
      });
      await configureZone(tx, { zoneId, departmentId: row.id, orderStart: "counter" });
      return row;
    });
    await db.execute(sql`
      update departments
      set paid_when = 'ticket_then_pay', collection_number = 'numbered',
          print_trading_name = 0
      where id = ${department.id}`);

    await scoped(async (tx) => {
      await expect(resolveSalePolicy(tx, zoneId)).resolves.toEqual({
        orderStart: "counter",
        zoneId,
        departmentId: department.id,
        departmentName: "Restaurant",
        tradingName: "Terrace Kitchen",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        printTradingName: false,
        dining: "eat_in",
        diningStartsAs: "eat_in",
      });
    });
  });

  it("gives a newly configured zone blank quick-sale and receipt overrides", async () => {
    await seedFixtureVenue("Zone policy defaults");
    const zoneId = await seedZone("Terrace");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "counter",
      });
      await configureZone(tx, { zoneId, departmentId: department.id });
    });

    const policies = await db.execute<{
      paid_when: string | null;
      collection_number: string | null;
    }>(sql`
      select paid_when, collection_number
      from floor_zones where id = ${zoneId}`);
    expect(policies.rows).toEqual([{ paid_when: null, collection_number: null }]);
  });

  it("gives a newly created department the quick-sale and receipt defaults", async () => {
    await seedFixtureVenue("New department policies");
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Terrace", orderStart: "counter" }),
    );

    const policies = await db.execute<{
      paid_when: string;
      collection_number: string;
      print_trading_name: number;
    }>(sql`
      select paid_when, collection_number, print_trading_name
      from departments where id = ${department.id}`);
    expect(policies.rows).toEqual([
      {
        paid_when: "prepay",
        collection_number: "none",
        print_trading_name: 1,
      },
    ]);
  });

  it("refuses department deactivation of an unknown department", async () => {
    await seedFixtureVenue("Venue");
    await scoped(async (tx) => {
      await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "table",
      });
    });
    const departmentId = UNKNOWN_ID;
    await expect(
      rejection(
        scoped((tx) =>
          deleteDepartment(
            tx,
            {
              removeSets: async () => {},
              readImpact: async () => ({ refusals: [], removes: [] }),
              clear: async () => {},
            },
            departmentId,
            new Date("2026-10-11T12:00:00Z"),
          ),
        ),
      ),
    ).resolves.toEqual({
      code: "department.not_found",
      params: { departmentId },
    });
  });

  it("refuses to remove the venue's last active department", async () => {
    await seedFixtureVenue("Single department");
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Dining", orderStart: "table" }),
    );

    await expect(
      scoped((tx) =>
        deleteDepartment(
          tx,
          {
            removeSets: async () => {},
            readImpact: async () => ({ refusals: [], removes: [] }),
            clear: async () => {},
          },
          department.id,
          new Date("2026-10-11T12:00:00Z"),
        ),
      ),
    ).rejects.toMatchObject({
      code: "department.last_active",
      params: { departmentId: department.id },
    });
    expect(await scoped((tx) => listDepartments(tx))).toEqual([
      expect.objectContaining({ id: department.id, active: true }),
    ]);
  });

  it("switches off another department and its zones while retaining their tables and service policy", async () => {
    await seedFixtureVenue("Two departments");
    const terrace = await seedZone("Terrace");
    const dining = await seedZone("Dining room");
    const { restaurant, bar, tableId } = await scoped(async (tx) => {
      const restaurant = await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "table",
      });
      const bar = await createDepartment(tx, { name: "Bar", orderStart: "counter" });
      await configureZone(tx, { zoneId: terrace, departmentId: restaurant.id });
      await configureZone(tx, { zoneId: dining, departmentId: bar.id });
      const [table] = await tx
        .insert(diningTables)
        .values({ label: "T12", zoneId: terrace })
        .returning({ id: diningTables.id });
      await tx.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, table!.id));
      return { restaurant, bar, tableId: table!.id };
    });

    await scoped((tx) =>
      (async () => {
        await tx.execute(
          sql`update floor_zones set active = false where id in (select id from floor_zones where department_id = ${restaurant.id})`,
        );
        await tx.execute(sql`update departments set active = false where id = ${restaurant.id}`);
      })(),
    );
    const departmentsAfter = await scoped((tx) => listDepartments(tx));
    expect(departmentsAfter).not.toContainEqual(expect.objectContaining({ id: restaurant.id }));
    expect(
      await db.select().from(departments).where(eq(departments.id, restaurant.id)),
    ).toContainEqual(expect.objectContaining({ id: restaurant.id, active: false }));
    expect(departmentsAfter).toContainEqual(expect.objectContaining({ id: bar.id, active: true }));
    expect(await scoped((tx) => listServiceZones(tx))).toEqual([
      expect.objectContaining({ id: dining, departmentId: bar.id }),
    ]);
    expect(
      (
        await db
          .select({ active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, terrace))
      )[0],
    ).toEqual({ active: false });
    expect(
      (
        await db
          .select({ inService: tableInService(diningTables.id).mapWith(Boolean) })
          .from(diningTables)
          .where(eq(diningTables.id, tableId))
      )[0],
    ).toEqual({ inService: false });
    expect(
      (
        await db.execute<{ zone_id: string }>(
          sql`select id as zone_id from floor_zones where id = ${terrace}`,
        )
      ).rows,
    ).toEqual([{ zone_id: terrace }]);
  });
});

/** A venue selling one product from one menu in two zones, each zone under its own department. */
async function seedSellingVenue() {
  await seedUnitTaxpayer();
  await seedFixtureVenue("Venue");
  const cfg = {};
  const nodeId = await seedNode(db);
  return scoped(async (tx) => {
    const restaurant = await createDepartment(tx, {
      name: "Restaurant",
      orderStart: "table",
    });
    const bar = await createDepartment(tx, { name: "Bar", orderStart: "table" });
    const diningZone = (await seedZoneRow(tx, { name: "Dining room", departmentId: restaurant.id }))
      .id;
    const barZone = (await seedZoneRow(tx, { name: "Bar", departmentId: bar.id })).id;
    await configureZone(tx, { zoneId: diningZone, departmentId: restaurant.id });
    await configureZone(tx, { zoneId: barZone, departmentId: bar.id, orderStart: "counter" });
    const menu = await createMenu(tx, { name: "All day" });
    const product = await createProduct(tx, {
      categoryId: null,
      name: "Tortilla",
      pricingUnit: "each",
      unitPrice: "0.00",
    });
    const offer = await addProductToMenu(tx, {
      menuId: menu.id,
      productId: product.id,
      grossPrice: "4.50",
    });
    for (const zoneId of [diningZone, barZone]) {
      await offerMenuThroughZone(tx, zoneId, menu.id, { makeDefault: true });
    }
    const versionId = await publish(tx, menu.id);
    return {
      cfg,
      menuId: menu.id,
      versionId,
      diningZone,
      barZone,
      restaurantId: restaurant.id,
      barId: bar.id,
      productId: product.id,
      menuItemId: offer.id,
      nodeId,
    };
  });
}

type SellingVenue = Awaited<ReturnType<typeof seedSellingVenue>>;

/** The receipt header `saleId` recorded. */
const recordedHeader = (saleId: string) =>
  scoped(async (tx) => {
    const [row] = await tx
      .select({
        departmentId: sales.receiptDepartmentId,
        tradingName: sales.receiptTradingName,
        printTradingName: sales.receiptPrintsTradingName,
      })
      .from(sales)
      .where(eq(sales.id, saleId));
    return row;
  });

it("keeps the receipt's department heading after the department is renamed and its switch changes", async () => {
  const venue = await seedSellingVenue();
  const saleId = await scoped(async (tx) => {
    await updateDepartment(tx, venue.barId, {
      name: "Bar",
      tradingName: "Bar La Buena",
      orderStart: "table",
    });
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: venue.nodeId, code: `H${randomUUID().slice(0, 6)}` })
      .returning({ id: invoiceSeries.id });
    const header = await saleReceiptHeader(tx, venue.barZone);
    const [sale] = await tx
      .insert(sales)
      .values({
        receiptDepartmentId: header.departmentId,
        receiptTradingName: header.tradingName,
        receiptPrintsTradingName: header.printsTradingName,
        source: "readiness_test",
        seriesId: series!.id,
        nodeId: venue.nodeId,
        invoiceNumber: 1,
        issuedAt: new Date().toISOString(),
        issuedOffsetMinutes: 0,
        total: 0,
        vatBreakdown: [],
        locale: "en-GB",
        invoiceLocales: ["en-GB"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
      })
      .returning({ id: sales.id });
    return sale!.id;
  });

  await scoped(async (tx) => {
    await updateDepartment(tx, venue.barId, {
      name: "Renamed bar",
      tradingName: "New sign",
      orderStart: "table",
    });
    await setDepartmentSalePolicyField(tx, venue.barId, "printTradingName", false);
  });
  await expect(recordedHeader(saleId)).resolves.toEqual({
    departmentId: venue.barId,
    tradingName: "Bar La Buena",
    printTradingName: true,
  });
});

it("records an empty receipt heading for a sale without a service zone", async () => {
  const venue = await seedSellingVenue();
  const saleId = await scoped(async (tx) => {
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: venue.nodeId, code: `H${randomUUID().slice(0, 6)}` })
      .returning({ id: invoiceSeries.id });
    const header = await saleReceiptHeader(tx, null);
    const [sale] = await tx
      .insert(sales)
      .values({
        receiptDepartmentId: header.departmentId,
        receiptTradingName: header.tradingName,
        receiptPrintsTradingName: header.printsTradingName,
        source: "readiness_test",
        seriesId: series!.id,
        nodeId: venue.nodeId,
        invoiceNumber: 1,
        issuedAt: new Date().toISOString(),
        issuedOffsetMinutes: 0,
        total: 0,
        vatBreakdown: [],
        locale: "en-GB",
        invoiceLocales: ["en-GB"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
      })
      .returning({ id: sales.id });
    return sale!.id;
  });
  await expect(recordedHeader(saleId)).resolves.toEqual({
    departmentId: null,
    tradingName: "",
    printTradingName: false,
  });
});

it.each(["prepay", "ticket_then_pay"] as const)(
  "snapshots %s policy for new and moved quick sales despite the retired invoice-first setting",
  async (paidWhen) => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      await configureZone(tx, {
        zoneId: venue.barZone,
        departmentId: venue.barId,
        orderStart: "counter",
      });
      await setZoneSalePolicyOverride(tx, venue.barZone, "paidWhen", paidWhen);
      const fresh = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, fresh, venue.barZone);
      expect(
        await tx
          .select({
            zoneId: workingOrders.zoneId,
            departmentId: workingOrders.departmentId,
            serviceMode: workingOrders.serviceMode,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, fresh)),
      ).toEqual([
        {
          zoneId: venue.barZone,
          departmentId: venue.barId,
          serviceMode: paidWhen,
        },
      ]);
      expect(await getOrderServiceContext(tx, fresh)).toEqual({
        zoneId: venue.barZone,
        departmentId: venue.barId,
        serviceMode: paidWhen,
        tablePayFirst: false,
      });
      const moved = await openOrder(tx, venue, 2);
      await recordOrderServiceContext(tx, moved, venue.diningZone);
      await retargetOrderServiceContext(tx, moved, venue.barZone);
      expect(await getOrderServiceContext(tx, moved)).toEqual({
        zoneId: venue.barZone,
        departmentId: venue.barId,
        serviceMode: paidWhen,
        tablePayFirst: false,
      });
    });
  },
);

it("uses an explicitly selected zone instead of the venue fallback", async () => {
  const venue = await seedSellingVenue();
  await expect(
    scoped((tx) => resolveNewOrderZone(tx, { zoneId: venue.barZone })),
  ).resolves.toMatchObject({
    zoneId: venue.barZone,
    departmentId: venue.barId,
    departmentName: "Bar",
    serviceMode: "prepay",
  });
});

it("refuses an unknown sale-policy zone with the domain error", async () => {
  await seedSellingVenue();
  const zoneId = randomUUID();
  await expect(scoped((tx) => resolveSalePolicy(tx, zoneId))).rejects.toMatchObject({
    code: "service_zone.not_found",
    params: { zoneId },
  });
});

it("refuses a sale policy for an inactive department even while its stored rules remain", async () => {
  const venue = await seedSellingVenue();
  await scoped(async (tx) => {
    await tx.update(departments).set({ active: false }).where(eq(departments.id, venue.barId));
    await expect(resolveSalePolicy(tx, venue.barZone)).rejects.toMatchObject({
      code: "service_zone.not_found",
      params: { zoneId: venue.barZone },
    });
  });
});

describe("retired and moved zones", () => {
  it("keeps an existing order and sale after their department is removed", async () => {
    const venue = await seedSellingVenue();
    const { orderId, saleId } = await scoped(async (tx) => {
      const id = await openOrder(tx, venue, 91);
      await recordOrderServiceContext(tx, id, venue.barZone);
      const [series] = await tx
        .insert(invoiceSeries)
        .values({ nodeId: venue.nodeId, code: `T${randomUUID().slice(0, 6)}` })
        .returning({ id: invoiceSeries.id });
      const [sale] = await tx
        .insert(sales)
        .values({
          source: "readiness_test",
          seriesId: series!.id,
          nodeId: venue.nodeId,
          invoiceNumber: 1,
          issuedAt: new Date().toISOString(),
          issuedOffsetMinutes: 0,
          total: 0,
          vatBreakdown: [],
          locale: "en-GB",
          invoiceLocales: ["en-GB"],
          fiscalBackend: "none",
          fiscalState: "not_applicable",
          workingOrderId: id,
        })
        .returning({ id: sales.id });
      return { orderId: id, saleId: sale!.id };
    });

    await scoped((tx) =>
      (async () => {
        await tx.execute(
          sql`update floor_zones set active = false where id in (select id from floor_zones where department_id = ${venue.barId})`,
        );
        await tx.execute(sql`update departments set active = false where id = ${venue.barId}`);
      })(),
    );

    await expect(scoped((tx) => getOrderServiceContext(tx, orderId))).resolves.toEqual({
      zoneId: venue.barZone,
      departmentId: venue.barId,
      serviceMode: "prepay",
      tablePayFirst: false,
    });
    expect(
      (
        await db
          .select({ workingOrderId: sales.workingOrderId })
          .from(sales)
          .where(eq(sales.id, saleId))
      )[0],
    ).toEqual({ workingOrderId: orderId });
  });

  it("moves a zone between departments, keeping its tables and inheriting the destination periods", async () => {
    const venue = await seedSellingVenue();
    await scoped((tx) => setZoneSalePolicyOverride(tx, venue.barZone, "orderStart", "table"));
    const destinationMenu = await scoped(async (tx) => {
      const menu = await createMenu(tx, { name: "Destination period menu" });
      await offerMenuThroughZone(tx, venue.diningZone, menu.id, { makeDefault: true });
      await publish(tx, menu.id);
      return menu.id;
    });
    const [table] = await db
      .insert(diningTables)
      .values({
        label: "B3",
        zoneId: venue.barZone,
      })
      .returning({ id: diningTables.id });

    await db.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, table!.id));

    await scoped((tx) =>
      configureZone(tx, {
        zoneId: venue.barZone,
        departmentId: venue.restaurantId,
      }),
    );

    expect(await scoped((tx) => listServiceZones(tx))).toContainEqual(
      expect.objectContaining({ id: venue.barZone, departmentId: venue.restaurantId }),
    );
    expect(
      (
        await db
          .select({
            zoneId: diningTables.zoneId,
            inService: tableInService(diningTables.id).mapWith(Boolean),
          })
          .from(diningTables)
          .where(eq(diningTables.id, table!.id))
      )[0],
    ).toEqual({
      zoneId: venue.barZone,
      inService: true,
    });
    expect(
      await db
        .select({ menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.departmentId, venue.barId)),
    ).toEqual([{ menuId: venue.menuId }]);
    expect(
      (await scoped((tx) => listZoneOffers(tx, venue.barZone))).menus.map((menu) => menu.id),
    ).toEqual([destinationMenu, venue.menuId]);
  });
});

async function openOrder(tx: Transaction, venue: SellingVenue, orderNumber: number) {
  const id = randomUUID();
  await tx.execute(sql`
    insert into working_orders (id, source, node_id, order_number, opened_at, dining)
    values (${id}, 'dashboard', ${venue.nodeId}, ${orderNumber}, ${new Date().toISOString()}, 'eat_in')`);
  return id;
}

async function addLine(tx: Transaction, venue: SellingVenue, orderId: string, lineNo: number) {
  const id = randomUUID();
  await tx.insert(workingOrderLines).values({
    id,
    workingOrderId: orderId,
    lineNo,
    productId: venue.productId,
    name: "Tortilla",
    descriptions: { "en-GB": "Tortilla" },
    quantity: 1000,
    unitPriceGross: 450,
    lineTotal: 450,
    category: "Uncategorised",
  });
  return id;
}

describe("order service context", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("moves an order onto another zone's department and service mode, keeping its line snapshots", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      const lineId = await addLine(tx, venue, orderId, 1);
      await stampFixtureLineContexts(
        tx,
        orderId,
        [{ workingOrderLineId: lineId, menuItemId: venue.menuItemId }],
        await listZoneOffers(tx, venue.diningZone),
      );

      await retargetOrderServiceContext(tx, orderId, venue.barZone);

      await expect(getOrderServiceContext(tx, orderId)).resolves.toEqual({
        zoneId: venue.barZone,
        departmentId: venue.barId,
        serviceMode: "prepay",
        tablePayFirst: false,
      });
      const snapshot = await tx.execute<{ department_id: string; department_name: string }>(sql`
        select offer_department_id as department_id, department_name from working_order_lines
        where id = ${lineId}`);
      expect(snapshot.rows).toEqual([
        { department_id: venue.restaurantId, department_name: "Restaurant" },
      ]);
    });
  });

  it("uses the destination zone's effective quick-sale payment timing when moving an order", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      await setZoneSalePolicyOverride(tx, venue.barZone, "paidWhen", "ticket_then_pay");

      await retargetOrderServiceContext(tx, orderId, venue.barZone);

      await expect(getOrderServiceContext(tx, orderId)).resolves.toEqual({
        zoneId: venue.barZone,
        departmentId: venue.barId,
        serviceMode: "ticket_then_pay",
        tablePayFirst: false,
      });
    });
  });

  it("records nothing for an empty round, even on an order that has no service context", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      const offers = await listZoneOffers(tx, venue.diningZone);
      await expect(lineContextColumns(tx, orderId, [], offers)).resolves.toEqual(new Map());

      // Control: a round with a line on the same order needs the context the order lacks.
      const lineId = await addLine(tx, venue, orderId, 1);
      await expect(
        rejection(
          stampFixtureLineContexts(
            tx,
            orderId,
            [{ workingOrderLineId: lineId, menuItemId: venue.menuItemId }],
            offers,
          ),
        ),
      ).resolves.toEqual({
        code: "order.service_context_missing",
        params: { workingOrderId: orderId },
      });
      await expect(listWorkingLineContexts(tx, orderId)).resolves.toEqual([]);
    });
  });

  it("resolves a menu item once however many lines of the round share it", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      const [first, second, third] = [
        await addLine(tx, venue, orderId, 1),
        await addLine(tx, venue, orderId, 2),
        await addLine(tx, venue, orderId, 3),
      ];
      const line = (workingOrderLineId: string) => ({
        workingOrderLineId,
        menuItemId: venue.menuItemId,
      });
      const offers = await listZoneOffers(tx, venue.diningZone);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");

      const one = await lineContextColumns(tx, orderId, [line(first!)], offers);
      const oneLine = prepared.mock.calls.length;
      prepared.mockClear();
      const many = await lineContextColumns(tx, orderId, [line(second!), line(third!)], offers);
      expect(prepared).toHaveBeenCalledTimes(oneLine);

      expect([...one, ...many].map(([id, row]) => [id, row.menuItemId]).sort()).toEqual(
        [first!, second!, third!].map((id) => [id, venue.menuItemId]).sort(),
      );
    });
  });

  it("leaves a copied bill and a bare line without context", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const from = await openOrder(tx, venue, 1);
      const to = await openOrder(tx, venue, 2);
      await addLine(tx, venue, to, 1);

      await expect(copyOrderServiceContext(tx, from, to)).resolves.toBeUndefined();

      await expect(findOrderServiceContext(tx, to)).resolves.toBeNull();
      await expect(listWorkingLineContexts(tx, to)).resolves.toEqual([]);
    });
  });
});

const NO_ICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WITH_ICE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/**
 * {@link seedSellingVenue}'s dining room with a second published menu, Dinner, after All day:
 * Lemonade at 3.00 with its Large variant, an extras list offering Extra lemon and Extra mint, and
 * an options list; and Burger.
 */
async function seedTwoMenuVenue() {
  const venue = await seedSellingVenue();
  return scoped(async (tx) => {
    const dinner = await createMenu(tx, { name: "Dinner" });
    const make = async (name: string, unitPrice: string) =>
      (
        await createProduct(tx, {
          categoryId: null,
          name,
          pricingUnit: "each",
          unitPrice,
          allergens: {},
        })
      ).id;
    const lemonade = await make("Lemonade", "3.00");
    const [large] = await setProductVariants(
      tx,
      lemonade,
      [
        {
          name: "Large",
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: "3.50",
          available: true,
        },
      ],
      "en",
    );
    const burger = await make("Burger", "12.00");
    const extraLemon = await make("Extra lemon", "0.50");
    const extraMint = await make("Extra mint", "0.50");
    const offMenu = await make("Off menu", "1.00");
    const extrasList = (
      await createExtraList(
        tx,
        {
          name: "Extras",
          minPicks: 0,
          maxPicks: 2,
          items: [
            { productId: extraLemon, price: "0.40" },
            { productId: extraMint, price: "0.40" },
          ],
        },
        "en",
      )
    ).id;
    const iceList = (
      await createOptionList(
        tx,
        {
          name: "Ice",
          defaultLabelId: NO_ICE,
          labels: [
            { id: NO_ICE, name: "No ice", available: true },
            { id: WITH_ICE, name: "With ice", available: true },
          ],
        },
        "en",
      )
    ).id;
    await writeProductModifiers(tx, lemonade, [
      { kind: "extras", id: extrasList },
      { kind: "options", id: iceList },
    ]);
    const lemonadeOffer = (await addProductToMenu(tx, { menuId: dinner.id, productId: lemonade }))
      .id;

    const burgerOffer = (await addProductToMenu(tx, { menuId: dinner.id, productId: burger })).id;
    await offerMenuThroughZone(tx, venue.diningZone, dinner.id, { displayOrder: 1 });
    return {
      ...venue,
      dinner: dinner.id,
      dinnerVersionId: await publish(tx, dinner.id),
      lemonade,
      large: large!.id,
      burger,
      extraLemon,
      extraMint,
      offMenu,
      extrasList,
      iceList,
      lemonadeOffer,
      burgerOffer,
    };
  });
}

describe("zone offers from the published menus", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records a round's line snapshots in as many queries however many distinct offers it holds", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      const lineIds = [];
      for (const lineNo of [1, 2, 3, 4]) lineIds.push(await addLine(tx, venue, orderId, lineNo));
      const offers = await listZoneOffers(tx, venue.diningZone);
      const round = (lines: { workingOrderLineId: string; menuItemId: string }[]) =>
        lineContextColumns(tx, orderId, lines, offers);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");

      await round([{ workingOrderLineId: lineIds[0]!, menuItemId: venue.menuItemId }]);
      const oneOffer = prepared.mock.calls.length;
      prepared.mockClear();
      // Three different offers, from two menus' versions.
      await round([
        { workingOrderLineId: lineIds[1]!, menuItemId: venue.menuItemId },
        { workingOrderLineId: lineIds[2]!, menuItemId: venue.lemonadeOffer },
        { workingOrderLineId: lineIds[3]!, menuItemId: venue.burgerOffer },
      ]);
      expect(prepared).toHaveBeenCalledTimes(oneOffer);
    });
  });

  it("records the version each line's offer was served from, and refuses an offer the snapshot lacks", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      const [allDay, dinner, stranger] = [
        await addLine(tx, venue, orderId, 1),
        await addLine(tx, venue, orderId, 2),
        await addLine(tx, venue, orderId, 3),
      ];
      const offers = await listZoneOffers(tx, venue.diningZone);
      await stampFixtureLineContexts(
        tx,
        orderId,
        [
          { workingOrderLineId: allDay!, menuItemId: venue.menuItemId },
          { workingOrderLineId: dinner!, menuItemId: venue.burgerOffer },
        ],
        offers,
      );
      const recorded = await tx.execute<{ working_order_line_id: string; menu_version_id: string }>(
        sql`select id as working_order_line_id, menu_version_id from working_order_lines where menu_item_id is not null`,
      );
      expect(
        recorded.rows.map((row) => [row.working_order_line_id, row.menu_version_id]).sort(),
      ).toEqual(
        [
          [allDay, venue.versionId],
          [dinner, venue.dinnerVersionId],
        ].sort(),
      );

      await expect(
        rejection(
          stampFixtureLineContexts(
            tx,
            orderId,
            [{ workingOrderLineId: stranger!, menuItemId: UNKNOWN_ID }],
            offers,
          ),
        ),
      ).resolves.toEqual({
        code: "service_zone.offer_not_allowed",
        params: { zoneId: venue.diningZone, menuItemId: UNKNOWN_ID },
      });

      await expect(
        stampFixtureLineContexts(
          tx,
          orderId,
          [{ workingOrderLineId: stranger!, menuItemId: venue.menuItemId }],
          { ...offers, menus: [] },
        ),
      ).rejects.toThrow(/no live version/);

      const noSuchVersion = await captureError(() =>
        stampFixtureLineContexts(
          tx,
          orderId,
          [{ workingOrderLineId: stranger!, menuItemId: venue.menuItemId }],
          { ...offers, menus: offers.menus.map((menu) => ({ ...menu, versionId: UNKNOWN_ID })) },
        ),
      );
      expect(engineErrorMessage(noSuchVersion)).toContain("FOREIGN KEY constraint failed");
    });
  });

  it("serves each menu's live version, not its working state, with the version id", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await updateMenuItem(tx, venue.dinner, venue.burgerOffer, { grossPrice: "11.50" });
      await updateProduct(tx, venue.burger, {
        allergens: { sulphites: {} },
      });

      const served = await listZoneOffers(tx, venue.diningZone);
      expect(served.menus.map(versionOf)).toEqual([
        { id: venue.menuId, name: "All day", isDefault: true, versionId: venue.versionId },
        { id: venue.dinner, name: "Dinner", isDefault: false, versionId: venue.dinnerVersionId },
      ]);
      const burger = served.offers.find((offer) => offer.id === venue.burgerOffer)!;
      expect(burger).toMatchObject({ unitPrice: "12.00", allergens: {}, available: true });

      const republished = await publish(tx, venue.dinner);
      const after = await listZoneOffers(tx, venue.diningZone);
      expect(after.menus[1]).toMatchObject({ id: venue.dinner, versionId: republished });
      expect(after.offers.find((offer) => offer.id === venue.burgerOffer)).toMatchObject({
        unitPrice: "11.50",
        allergens: { sulphites: {} },
      });
    });
  });

  it("serves no VAT label and no rate on the dish, its variant or its extra", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const served = (await listZoneOffers(tx, venue.diningZone)).offers.find(
        (offer) => offer.id === venue.lemonadeOffer,
      )!;
      expect(served).not.toHaveProperty("vatClass");
      expect(served).not.toHaveProperty("vatRate");
      expect(served.variants[0]).not.toHaveProperty("vatClass");
      const extras = served.offeredModifiers[0]!;
      expect(extras.kind === "extras" && extras.items[0]).not.toHaveProperty("vatClass");
    });
  });

  it("refuses serving and menu-state reads of an unsupported live document", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped((tx) => liveInEarlierFormat(tx, venue.dinner, venue.dinnerVersionId));
    await expect(scoped((tx) => listZoneOffers(tx, venue.diningZone))).rejects.toMatchObject({
      code: "menu.reset_required",
      params: { menuId: venue.dinner },
    });
    await expect(scoped((tx) => menuState(tx, venue.diningZone))).rejects.toMatchObject({
      code: "menu.reset_required",
      params: { menuId: venue.dinner },
    });
  });

  it("serves an unavailable or inactive product marked, in its place", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const before = (await listZoneOffers(tx, venue.diningZone)).offers.map((o) => o.id);
      expect(before).toEqual([venue.menuItemId, venue.lemonadeOffer, venue.burgerOffer]);
      await updateProduct(tx, venue.lemonade, { available: false });
      await tx.update(products).set({ active: false }).where(eq(products.id, venue.burger));

      const served = (await listZoneOffers(tx, venue.diningZone)).offers;
      expect(served.map((offer) => [offer.id, offer.available])).toEqual([
        [venue.menuItemId, true],
        [venue.lemonadeOffer, false],
        [venue.burgerOffer, false],
      ]);
    });
  });

  it("leaves a zone's unpublished menus out, and falls back to its first published menu", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const brunch = await createMenu(tx, { name: "Brunch" });
      await offerMenuThroughZone(tx, venue.diningZone, brunch.id, { makeDefault: true });
      const served = await listZoneOffers(tx, venue.diningZone);
      expect(served.defaultMenuId).toBe(venue.menuId);
      expect(served.menus.map((menu) => [menu.id, menu.isDefault])).toEqual([
        [venue.menuId, true],
        [venue.dinner, false],
      ]);

      // The bar zone sells All day alone; with only an unpublished menu it sells nothing.
      await offerMenuThroughZone(tx, venue.barZone, brunch.id, { makeDefault: true });
      await tx.execute(
        sql`update menu_periods set staff_menu_ids=(select json_group_array(value) from json_each(staff_menu_ids) where value <> ${venue.menuId}) where department_id=${venue.barId}`,
      );
      await expect(listZoneOffers(tx, venue.barZone)).resolves.toEqual({
        defaultMenuId: null,
        service: {
          open: true,
          zoneOpen: true,
          closedZoneName: null,
          periodName: "Always",
          periodOccurrenceKey: expect.any(String),
          nextPeriod: null,
          keepOpen: {
            periodId: expect.any(String),
            periodName: "Always",
            endsAt: "06:00",
            running: true,
          },
        },
        menus: [],
        offers: [],
        setMenus: [],
        liveFields: NO_LIVE_FIELDS,
      });
    });
  });

  it("reports a zone whose menus are all unpublished, and judges emptiness on the live version", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await expect(listVenueReadiness(tx)).resolves.toEqual([]);

      const brunch = await createMenu(tx, { name: "Brunch" });
      await offerMenuThroughZone(tx, venue.barZone, brunch.id, { makeDefault: true });
      await tx.execute(
        sql`update menu_periods set staff_menu_ids=(select json_group_array(value) from json_each(staff_menu_ids) where value <> ${venue.menuId}) where department_id=${venue.barId}`,
      );
      // The dining room's unpublished Brunch is beside published menus, so it is not reported.
      await offerMenuThroughZone(tx, venue.diningZone, brunch.id);
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        { code: "zone.menu_unpublished", zoneId: venue.barZone, zoneName: "Bar" },
      ]);

      await publish(tx, brunch.id);
      const brunchEmpty = (zoneId: string, zoneName: string) => ({
        code: "zone.menu_empty",
        zoneId,
        zoneName,
        menuId: brunch.id,
        menuName: "Brunch",
      });
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        brunchEmpty(venue.barZone, "Bar"),
        brunchEmpty(venue.diningZone, "Dining room"),
      ]);

      // Added to the working state only: the live version is still empty.
      await addProductToMenu(tx, { menuId: brunch.id, productId: venue.burger });
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        brunchEmpty(venue.barZone, "Bar"),
        brunchEmpty(venue.diningZone, "Dining room"),
      ]);
      await publish(tx, brunch.id);
      await expect(listVenueReadiness(tx)).resolves.toEqual([]);
    });
  });

  it("refuses readiness when an assigned live menu requires a venue reset", async () => {
    const venue = await seedTwoMenuVenue();
    await expect(scoped((tx) => listVenueReadiness(tx))).resolves.toEqual([]);
    await scoped((tx) => liveInEarlierFormat(tx, venue.menuId, venue.versionId));
    await expect(scoped((tx) => listVenueReadiness(tx))).rejects.toMatchObject({
      code: "menu.reset_required",
      params: { menuId: venue.menuId },
    });
  });

  it("sells nothing from a published menu once it is deactivated, and keeps selling an active one beside it", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await deactivateMenu(tx, venue.menuId);

      const dining = await listZoneOffers(tx, venue.diningZone);
      expect(dining.defaultMenuId).toBe(venue.dinner);
      expect(dining.menus.map((menu) => menu.id)).toEqual([venue.dinner]);
      expect(dining.offers.map((offer) => offer.id)).toEqual([
        venue.lemonadeOffer,
        venue.burgerOffer,
      ]);
      expect((await menuState(tx, venue.diningZone)).menus.map(stateVersionOf)).toEqual([
        { menuId: venue.dinner, versionId: venue.dinnerVersionId },
      ]);
      await expect(
        rejection(
          listZoneOffers(tx, venue.diningZone, {
            asserted: [{ menuId: venue.menuId, versionId: venue.versionId }],
          }),
        ),
      ).resolves.toEqual({
        code: "menu.version_changed",
        params: { menus: [{ menuId: venue.menuId, liveVersionId: null }] },
      });

      // The bar sells All day alone.
      await expect(listZoneOffers(tx, venue.barZone)).resolves.toEqual({
        defaultMenuId: null,
        service: {
          open: true,
          zoneOpen: true,
          closedZoneName: null,
          periodName: "Always",
          periodOccurrenceKey: expect.any(String),
          nextPeriod: null,
          keepOpen: {
            periodId: expect.any(String),
            periodName: "Always",
            endsAt: "06:00",
            running: true,
          },
        },
        menus: [],
        offers: [],
        setMenus: [],
        liveFields: NO_LIVE_FIELDS,
      });
    });
  });

  it("reports a zone whose only published menu is deactivated", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await expect(listVenueReadiness(tx)).resolves.toEqual([]);
      // The bar sells All day alone; the dining room still has Dinner, which stays active.
      await deactivateMenu(tx, venue.menuId);
      await expect(listVenueReadiness(tx)).resolves.toEqual([
        { code: "zone.menu_unpublished", zoneId: venue.barZone, zoneName: "Bar" },
      ]);
    });
  });

  it("menuState and listZoneOffers name the same live fields, and both move when a dish changes course", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const before = await menuState(tx, venue.diningZone);
      expect((await listZoneOffers(tx, venue.diningZone)).liveFields).toBe(before.liveFields);
      const [course] = await tx
        .insert(kitchenCourses)
        .values({ name: "Starters" })
        .returning({ id: kitchenCourses.id });
      await tx
        .update(products)
        .set({ courseId: course!.id })
        .where(eq(products.id, venue.lemonade));
      const after = await menuState(tx, venue.diningZone);
      expect(after.liveFields).not.toBe(before.liveFields);
      expect((await listZoneOffers(tx, venue.diningZone)).liveFields).toBe(after.liveFields);
    });
  });

  it("a zone with no published menu names NO_LIVE_FIELDS on both reads", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await deactivateMenu(tx, venue.menuId);
      expect((await menuState(tx, venue.barZone)).liveFields).toBe(NO_LIVE_FIELDS);
      expect((await listZoneOffers(tx, venue.barZone)).liveFields).toBe(NO_LIVE_FIELDS);
      expect((await menuState(tx, UNKNOWN_ID)).liveFields).toBe(NO_LIVE_FIELDS);
    });
  });

  it("reads the service state and batches live menu availability", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const menus = [
        { menuId: venue.menuId, versionId: venue.versionId },
        { menuId: venue.dinner, versionId: venue.dinnerVersionId },
      ];
      const before = await menuState(tx, venue.diningZone);
      expect({ ...before, menus: before.menus.map(stateVersionOf) }).toEqual({
        service: {
          open: true,
          zoneOpen: true,
          closedZoneName: null,
          periodName: "Always",
          periodOccurrenceKey: expect.any(String),
          nextPeriod: null,
          keepOpen: {
            periodId: expect.any(String),
            periodName: "Always",
            endsAt: "06:00",
            running: true,
          },
        },
        menus,
        unavailable: { products: [], optionLabels: [] },
        liveFields: expect.any(String),
        lastOrdersRevision: expect.any(String),
      });

      await updateProduct(tx, venue.burger, { available: false });
      await tx.update(products).set({ active: false }).where(eq(products.id, venue.productId));
      await tx.execute(sql`update products set available = false where id = ${venue.large}`);
      await updateProduct(tx, venue.extraMint, { available: false });
      await updateProduct(tx, venue.offMenu, { available: false });
      await updateOptionList(
        tx,
        venue.iceList,
        {
          name: "Ice",
          defaultLabelId: NO_ICE,
          labels: [
            { id: NO_ICE, name: "No ice", available: true },
            { id: WITH_ICE, name: "With ice", available: false },
          ],
        },
        "en",
      );
      // Neither is in a live version: a list the offer publishes only in its working state, and a
      // list no offer carries.
      const sides = (
        await createExtraList(
          tx,
          { name: "Sides", minPicks: 0, maxPicks: 1, items: [{ productId: venue.burger }] },
          "en",
        )
      ).id;
      await writeProductModifiers(tx, venue.lemonade, [
        { kind: "extras", id: venue.extrasList },
        { kind: "extras", id: sides },
        { kind: "options", id: venue.iceList },
      ]);
      await createOptionList(
        tx,
        {
          name: "Sauce",
          labels: [
            { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Aioli", available: false },
            { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "Ketchup", available: true },
          ],
        },
        "en",
      );

      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      const { menus: served, unavailable } = await menuState(tx, venue.diningZone);
      // One of them is the last-orders revision's single read of the Routes, the category tree and
      // the stations.
      expect(prepared).toHaveBeenCalledTimes(18);
      expect(served.map(stateVersionOf)).toEqual(menus);
      expect({ ...unavailable, products: [...unavailable.products].sort() }).toEqual({
        products: [venue.productId, venue.burger, venue.large, venue.extraMint].sort(),
        optionLabels: [WITH_ICE],
      });
      await expect(menuState(tx, UNKNOWN_ID)).resolves.toEqual({
        service: {
          open: false,
          zoneOpen: true,
          closedZoneName: null,
          periodName: null,
          periodOccurrenceKey: null,
          nextPeriod: null,
          keepOpen: null,
        },
        menus: [],
        unavailable: { products: [], optionLabels: [] },
        liveFields: NO_LIVE_FIELDS,
        lastOrdersRevision: expect.any(String),
      });
    });
  });

  it("lists an option label deleted since publishing, which the served offer marks unavailable", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await updateOptionList(
        tx,
        venue.iceList,
        {
          name: "Ice",
          defaultLabelId: NO_ICE,
          labels: [{ id: NO_ICE, name: "No ice", available: true }],
        },
        "en",
      );
      expect((await menuState(tx, venue.diningZone)).unavailable.optionLabels).toEqual([WITH_ICE]);
      const lemonade = (await listZoneOffers(tx, venue.diningZone)).offers.find(
        (offer) => offer.id === venue.lemonadeOffer,
      )!;
      const ice = lemonade.offeredModifiers.find((entry) => entry.kind === "options")!;
      expect(
        ice.kind === "options" && ice.labels.map((label) => [label.id, label.available]),
      ).toEqual([
        [NO_ICE, true],
        [WITH_ICE, false],
      ]);
    });
  });

  it("serves only the offers named, as the whole zone serves them, with every menu listed", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await updateProduct(tx, venue.extraMint, { available: false });
      const whole = await listZoneOffers(tx, venue.diningZone);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      const named = await listZoneOffers(tx, venue.diningZone, {
        menuItemIds: [venue.lemonadeOffer, UNKNOWN_ID],
      });
      expect(named).toEqual({
        ...whole,
        offers: whole.offers.filter((offer) => offer.id === venue.lemonadeOffer),
        liveFields: expect.any(String),
      });
      expect(named.liveFields).not.toBe(whole.liveFields);
      // The live rows are read for the named offer's products alone.
      const productReads = prepared.mock.calls
        .map(([query]) => query as unknown as { sql: string; params: unknown[] })
        .filter((query) => /from "products"/.test(query.sql));
      expect(productReads).toHaveLength(1);
      expect(productReads[0]!.params).not.toContain(venue.burger);
      expect(productReads[0]!.params).toContain(venue.lemonade);
    });
  });

  it("reads the live versions once for every zone, however many share a menu", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await offerMenuThroughZone(tx, venue.barZone, venue.dinner);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      await expect(listVenueReadiness(tx)).resolves.toEqual([]);
      const sqlOf = prepared.mock.calls.map(([query]) => (query as unknown as { sql: string }).sql);
      expect(sqlOf.filter((text) => /from "menu_releases"/.test(text))).toHaveLength(1);
      expect(sqlOf.filter((text) => /join json_each/.test(text))).toHaveLength(0);
      const periods = sqlOf.filter((text) => /from "menu_periods"/.test(text));
      expect(periods).toHaveLength(1);
      expect(periods[0]).toContain("staff_menu_ids");
      expect(periods[0]).toContain("zone_menus");
    });
  });
});

describe("each served menu's structure and Device Home Page", () => {
  /**
   * Dinner gains a "Drinks" section (customer name "Something to drink") holding Cola, and Drinks
   * and Burger as shortcuts on its Device Home Page; Dinner is republished.
   */
  async function seedDinnerHome() {
    const venue = await seedTwoMenuVenue();
    return scoped(async (tx) => {
      const cola = (
        await createProduct(tx, {
          categoryId: null,
          name: "Cola",
          pricingUnit: "each",
          unitPrice: "2.00",
          allergens: {},
        })
      ).id;
      const drinks = (
        await createSectionIn(tx, (await readMenuStructure(tx, venue.dinner)).rootSectionId, {
          internalName: "Drinks",
          names: { en: "Something to drink" },
        })
      ).id;
      await addMember(tx, drinks, { kind: "product", productId: cola });
      await addShortcut(tx, venue.dinner, { kind: "section", sectionId: drinks });
      await addShortcut(tx, venue.dinner, { kind: "product", productId: venue.burger });
      const dinnerVersionId = await publish(tx, venue.dinner);
      return { ...venue, dinnerVersionId, cola, drinks };
    });
  }

  it("serves the live structure and Device Home Page, and each menu's version alone in the menu state", async () => {
    const venue = await seedDinnerHome();
    await scoped(async (tx) => {
      const colaOffer = (await listZoneOffers(tx, venue.diningZone)).offers.find(
        (offer) => offer.productId === venue.cola,
      )!.id;
      const served = await listZoneOffers(tx, venue.diningZone);
      expect(served.menus[1]).toEqual({
        id: venue.dinner,
        name: "Dinner",
        isDefault: false,
        audience: "staff",
        orderable: true,
        endedPeriodName: null,
        pricingMenuId: venue.menuId,
        versionId: venue.dinnerVersionId,
        structure: {
          members: [
            { kind: "product", menuItemId: venue.lemonadeOffer, productId: venue.lemonade },
            { kind: "product", menuItemId: venue.burgerOffer, productId: venue.burger },
            {
              kind: "section",
              sectionId: venue.drinks,
              internalName: "Drinks",
              names: { en: "Something to drink" },
              image: null,
              color: null,
              members: [{ kind: "product", menuItemId: colaOffer, productId: venue.cola }],
            },
          ],
        },
        home: {
          shortcuts: [
            { kind: "section", sectionId: venue.drinks },
            { kind: "product", productId: venue.burger },
          ],
          order: DEFAULT_HOME_ORDER,
        },
      });
      expect((await menuState(tx, venue.diningZone)).menus).toEqual([
        {
          menuId: venue.menuId,
          versionId: venue.versionId,
          orderable: true,
          endedPeriodName: null,
          pricingMenuId: venue.menuId,
        },
        {
          menuId: venue.dinner,
          versionId: venue.dinnerVersionId,
          orderable: true,
          endedPeriodName: null,
          pricingMenuId: venue.menuId,
        },
      ]);
    });
  });

  it("names the period that ended earlier today on both reads", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    const zoneId = await seedZone("Dining room");
    const { lunchMenu, dinnerMenu } = await scoped(async (tx) => {
      const restaurant = await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "table",
      });
      await configureZone(tx, { zoneId, departmentId: restaurant.id });
      const lunchMenu = (await createMenu(tx, { name: "Lunch menu" })).id;
      const dinnerMenu = (await createMenu(tx, { name: "Dinner menu" })).id;
      await publish(tx, lunchMenu);
      await publish(tx, dinnerMenu);
      const lunch = await saveMenuPeriod(tx, restaurant.id, {
        name: "Lunch",
        menuId: lunchMenu,
        staffMenuIds: [],
      });
      const dinner = await saveMenuPeriod(tx, restaurant.id, {
        name: "Dinner",
        menuId: dinnerMenu,
        staffMenuIds: [],
      });
      await replaceMenuWeek(
        tx,
        restaurant.id,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [
            { periodId: lunch.id, startsAt: "12:00", endsAt: "14:00" },
            { periodId: dinner.id, startsAt: "20:00", endsAt: "23:00" },
          ],
        })),
        new Date("2026-10-02T10:00:00Z"),
        1,
      );
      return { lunchMenu, dinnerMenu };
    });
    // 14:05 in Madrid on Wednesday 7 October 2026.
    const at = new Date("2026-10-07T12:05:00Z");
    await scoped(async (tx) => {
      const offers = await listZoneOffers(tx, zoneId, { at });
      expect(offers.menus.map((menu) => [menu.id, menu.endedPeriodName])).toEqual(
        expect.arrayContaining([
          [lunchMenu, "Lunch"],
          [dinnerMenu, null],
        ]),
      );
      expect(offers.menus).toHaveLength(2);
      const state = await menuState(tx, zoneId, at);
      expect(state.menus.map((menu) => [menu.menuId, menu.endedPeriodName])).toEqual(
        expect.arrayContaining([
          [lunchMenu, "Lunch"],
          [dinnerMenu, null],
        ]),
      );
      expect(state.menus).toHaveLength(2);
      const pricing = await listZoneOffers(tx, zoneId, { at, withDefault: false });
      expect(pricing.menus.map((menu) => [menu.id, menu.endedPeriodName])).toEqual(
        expect.arrayContaining([
          [lunchMenu, null],
          [dinnerMenu, null],
        ]),
      );
      expect(pricing.menus).toHaveLength(2);
    });
  });

  it("names no ended period for a menu the running period also offers", async () => {
    await seedUnitTaxpayer();
    await seedFixtureVenue("Venue");
    const zoneId = await seedZone("Dining room");
    const { lunchMenu, drinksMenu } = await scoped(async (tx) => {
      const restaurant = await createDepartment(tx, {
        name: "Restaurant",
        orderStart: "table",
      });
      await configureZone(tx, { zoneId, departmentId: restaurant.id });
      const lunchMenu = (await createMenu(tx, { name: "Lunch menu" })).id;
      const afternoonMenu = (await createMenu(tx, { name: "Afternoon menu" })).id;
      const drinksMenu = (await createMenu(tx, { name: "Drinks" })).id;
      for (const menuId of [lunchMenu, afternoonMenu, drinksMenu]) await publish(tx, menuId);
      const lunch = await saveMenuPeriod(tx, restaurant.id, {
        name: "Lunch",
        menuId: lunchMenu,
        staffMenuIds: [drinksMenu],
      });
      const afternoon = await saveMenuPeriod(tx, restaurant.id, {
        name: "Afternoon",
        menuId: afternoonMenu,
        staffMenuIds: [drinksMenu],
      });
      await replaceMenuWeek(
        tx,
        restaurant.id,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [
            { periodId: lunch.id, startsAt: "12:00", endsAt: "14:00" },
            { periodId: afternoon.id, startsAt: "14:00", endsAt: "19:00" },
          ],
        })),
        new Date("2026-10-02T10:00:00Z"),
        1,
      );
      return { lunchMenu, drinksMenu };
    });
    // 14:05 in Madrid on Wednesday 7 October 2026, during Afternoon.
    const at = new Date("2026-10-07T12:05:00Z");
    await scoped(async (tx) => {
      const offers = await listZoneOffers(tx, zoneId, { at });
      expect(offers.service.periodName).toBe("Afternoon");
      const offered = (id: string) => offers.menus.find((menu) => menu.id === id);
      expect(offered(drinksMenu)).toMatchObject({ orderable: true, endedPeriodName: null });
      expect(offered(lunchMenu)).toMatchObject({ orderable: false, endedPeriodName: "Lunch" });
      const state = await menuState(tx, zoneId, at);
      const polled = (id: string) => state.menus.find((menu) => menu.menuId === id);
      expect(polled(drinksMenu)).toMatchObject({ orderable: true, endedPeriodName: null });
      expect(polled(lunchMenu)).toMatchObject({ orderable: false, endedPeriodName: "Lunch" });
    });
  });

  it("leaves out of the structure an offer whose product is Inactive, keeping its section in place (D5)", async () => {
    const venue = await seedDinnerHome();
    await scoped(async (tx) => {
      const colaOffer = (await listZoneOffers(tx, venue.diningZone)).offers.find(
        (offer) => offer.productId === venue.cola,
      )!.id;
      await tx.update(products).set({ active: false }).where(eq(products.id, venue.cola));
      await publish(tx, venue.dinner);
      const served = await listZoneOffers(tx, venue.diningZone);
      expect(served.offers.map((offer) => offer.id)).not.toContain(colaOffer);
      expect(served.menus[1]!.structure.members.at(-1)).toMatchObject({
        kind: "section",
        sectionId: venue.drinks,
        members: [],
      });
    });
  });
});

it("finds a bill with no recorded service context missing", async () => {
  const venue = await seedSellingVenue();
  await scoped(async (tx) => {
    const id = await openOrder(tx, venue, 1);
    await expect(findOrderServiceContext(tx, id)).resolves.toBeNull();
    await expect(getOrderServiceContext(tx, id)).rejects.toMatchObject({
      code: "order.service_context_missing",
      params: { workingOrderId: id },
    });
  });
});

describe("findOrderServiceModes", () => {
  it("reads every named order's stored service mode in one query, leaving out an order with none", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const dining = await openOrder(tx, venue, 1);
      const bar = await openOrder(tx, venue, 2);
      const none = await openOrder(tx, venue, 3);
      await recordOrderServiceContext(tx, dining, venue.diningZone);
      await recordOrderServiceContext(tx, bar, venue.barZone);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      prepared.mockClear();

      const modes = await findOrderServiceModes(tx, [dining, bar, none]);

      expect(prepared).toHaveBeenCalledTimes(1);
      expect(modes).toEqual(
        new Map([
          [dining, "table_tab"],
          [bar, "prepay"],
        ]),
      );
    });
  });

  it("reads nothing for no orders", async () => {
    await seedSellingVenue();
    await scoped(async (tx) => {
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      prepared.mockClear();
      await expect(findOrderServiceModes(tx, [])).resolves.toEqual(new Map());
      expect(prepared).not.toHaveBeenCalled();
    });
  });
});

describe("findOrderServiceZones", () => {
  it("reads recorded zones for many orders, omitting orders without context", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const dining = await openOrder(tx, venue, 1);
      const bar = await openOrder(tx, venue, 2);
      const none = await openOrder(tx, venue, 3);
      await recordOrderServiceContext(tx, dining, venue.diningZone);
      await recordOrderServiceContext(tx, bar, venue.barZone);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      prepared.mockClear();

      expect(await findOrderServiceZones(tx, [dining, bar, none])).toEqual(
        new Map([
          [dining, venue.diningZone],
          [bar, venue.barZone],
        ]),
      );
      expect(prepared).toHaveBeenCalledTimes(1);
    });
  });

  it("reads nothing for an empty list", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const order = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, order, venue.diningZone);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      prepared.mockClear();
      expect(await findOrderServiceZones(tx, [])).toEqual(new Map());
      expect(prepared).not.toHaveBeenCalled();
    });
  });
});

describe("orderZoneIdSql", () => {
  it("reads distinct recorded zones with orders as a base and a join", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const dining = await openOrder(tx, venue, 1);
      const bar = await openOrder(tx, venue, 2);
      const none = await openOrder(tx, venue, 3);
      await recordOrderServiceContext(tx, dining, venue.diningZone);
      await recordOrderServiceContext(tx, bar, venue.barZone);
      const ids = [dining, bar, none];
      const expression = settingsOperations.orderZoneIdSql(sql`"working_orders"."id"`);
      const query = tx
        .select({ id: workingOrders.id, zoneId: expression })
        .from(workingOrders)
        .where(inArray(workingOrders.id, ids));
      expect(query.toSQL().sql).toContain('wz.id = "working_orders"."id"');
      const expected = [
        { id: dining, zoneId: venue.diningZone },
        { id: bar, zoneId: venue.barZone },
        { id: none, zoneId: null },
      ].sort((a, b) => a.id.localeCompare(b.id));
      expect((await query).sort((a, b) => a.id.localeCompare(b.id))).toEqual(expected);
      const joined = await tx
        .select({ id: workingOrders.id, zoneId: expression })
        .from(taxpayer)
        .innerJoin(workingOrders, sql`true`)
        .where(inArray(workingOrders.id, ids));
      expect(joined.sort((a, b) => a.id.localeCompare(b.id))).toEqual(expected);
    });
  });
});

describe("orderInZones", () => {
  it("keeps orders in the named zones and orders with no zone, and leaves out the rest", async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const dining = await openOrder(tx, venue, 1);
      const bar = await openOrder(tx, venue, 2);
      const none = await openOrder(tx, venue, 3);
      await tx
        .update(workingOrders)
        .set(await resolveZoneContext(tx, venue.diningZone))
        .where(eq(workingOrders.id, dining));
      await tx
        .update(workingOrders)
        .set(await resolveZoneContext(tx, venue.barZone))
        .where(eq(workingOrders.id, bar));
      const shown = async (zoneIds: string[]) =>
        (
          await tx
            .select({ id: workingOrders.id })
            .from(workingOrders)
            .where(
              and(
                inArray(workingOrders.id, [dining, bar, none]),
                orderInZones(sql`"working_orders"."id"`, zoneIds),
              ),
            )
        )
          .map((row) => row.id)
          .sort();
      expect(await shown([venue.diningZone])).toEqual([dining, none].sort());
      expect(await shown([venue.diningZone, venue.barZone])).toEqual([dining, bar, none].sort());
      expect(await shown([])).toEqual([none]);
    });
  });
});

for (const { statement, constraint } of [
  {
    statement: sql`update departments set order_start = 'invoice_first'`,
    constraint: "departments_order_start_ck",
  },
  {
    statement: sql`update floor_zones set order_start = 'invoice_first'`,
    constraint: "floor_zones_order_start_ck",
  },
  {
    statement: sql`update working_orders set service_mode = 'invoice_first'`,
    constraint: "working_orders_service_mode_ck",
  },
]) {
  it(`refuses retired invoice-first storage through ${constraint}`, async () => {
    const venue = await seedSellingVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.barZone);
    });
    const refused = await captureError(() => scoped(async (tx) => tx.execute(statement)));
    expect(engineErrorMessage(refused)).toContain(`CHECK constraint failed: ${constraint}`);
    await expect(scoped((tx) => resolveZoneContext(tx, venue.barZone))).resolves.toMatchObject({
      serviceMode: "prepay",
    });
  });
}

describe("reserved venue names", () => {
  it.each([
    { active: true, action: "create" },
    { active: true, action: "rename" },
  ])(
    "refuses a department $action onto a reserved name (active=$active)",
    async ({ active, action }) => {
      await seedFixtureVenue("Names");
      const target = await scoped((tx) =>
        createDepartment(tx, { name: "Deli", orderStart: "counter" }),
      );
      const source = await scoped((tx) =>
        createDepartment(tx, { name: "Bar", orderStart: "counter" }),
      );
      const expected = { code: "department.name_taken", params: { name: "Deli" } };
      const write =
        action === "create"
          ? (tx: Transaction) => createDepartment(tx, { name: "Deli", orderStart: "counter" })
          : (tx: Transaction) =>
              updateDepartment(tx, source.id, {
                name: "Deli",
                tradingName: "Changed",
                orderStart: "table",
              });
      await expect(scoped<Department | void>(write)).rejects.toMatchObject(expected);
      expect(await scoped((tx) => listDepartments(tx))).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: source.id,
            name: "Bar",
            tradingName: "Bar",
          }),
          expect.objectContaining({ id: target.id, name: "Deli", active }),
        ]),
      );
      await scoped((tx) =>
        updateDepartment(tx, source.id, {
          name: "Bar",
          tradingName: "Same name allowed",
          orderStart: "counter",
        }),
      );
    },
  );

  it("reuses a deleted zone name with a new id", async () => {
    await seedFixtureVenue("Disabled zone names");
    const department = await scoped((tx) =>
      createDepartment(tx, { name: "Restaurant", orderStart: "counter" }),
    );
    const zone = await scoped((tx) =>
      createServiceZone(tx, { name: "Terrace", departmentId: department.id }),
    );
    await scoped(async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${zone.id}`),
    );
    const replacement = await scoped((tx) =>
      createServiceZone(tx, { name: "Terrace", departmentId: department.id }),
    );
    expect(replacement.id).not.toBe(zone.id);
    expect(await db.select().from(floorZones).where(eq(floorZones.id, replacement.id))).toEqual([
      expect.objectContaining({ id: replacement.id, name: "Terrace", active: true }),
    ]);
    expect(await db.select().from(floorZones).where(eq(floorZones.id, zone.id))).toEqual([
      expect.objectContaining({ name: "Terrace", active: false }),
    ]);
  });
});

describe("combined settings operations", () => {
  it("saves a bare department's settings from its column defaults", async () => {
    await seedFixtureVenue("Repair department settings");
    await scoped(async (tx) => {
      const [row] = await tx
        .insert(departments)
        .values({ name: "Dining", tradingName: "Dining" })
        .returning();
      const department = row!;
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department!.id,
      });
      await settingsOperations.saveDepartmentEditSettings(tx, department!.id, {
        name: "Restaurant",
        tradingName: "Receipt",
        orderStart: "table",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
      });
      await settingsOperations.setDepartmentSalePolicyField(
        tx,
        department!.id,
        "printTradingName",
        false,
      );
      expect(await resolveSalePolicy(tx, zone.id)).toEqual({
        zoneId: zone.id,
        departmentId: department.id,
        departmentName: "Restaurant",
        tradingName: "Receipt",
        printTradingName: false,
        orderStart: "table",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        dining: "eat_in",
        diningStartsAs: "eat_in",
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({
        serviceMode: "table_tab",
      });
    });
  });

  it("saves a zone's settings when its policy row is missing", async () => {
    await seedFixtureVenue("Repair zone settings");
    await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Dining", orderStart: "table" });
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department.id,
      });
      await tx
        .update(floorZones)
        .set({ orderStart: null, paidWhen: null, collectionNumber: null })
        .where(eq(floorZones.id, zone.id));
      await settingsOperations.saveZoneServiceSettings(tx, zone.id, {
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
      });
      expect(await resolveSalePolicy(tx, zone.id)).toMatchObject({
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
      });
      expect(await resolveZoneContext(tx, zone.id)).toMatchObject({
        serviceMode: "ticket_then_pay",
      });
    });
  });

  it("lists a bare department with its stored default policies", async () => {
    await seedFixtureVenue("Read default policies");
    await scoped(async (tx) => {
      const [department] = await tx
        .insert(departments)
        .values({ name: "Dining", tradingName: "Dining" })
        .returning();
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department!.id,
      });
      await tx
        .update(floorZones)
        .set({ orderStart: null, paidWhen: null, collectionNumber: null })
        .where(eq(floorZones.id, zone.id));
      expect((await listSalePolicies(tx)).zones).toEqual([
        {
          zoneId: zone.id,
          orderStart: null,
          paidWhen: null,
          collectionNumber: null,
          tablePayFirst: false,
          effective: {
            orderStart: "table",
            paidWhen: "prepay",
            collectionNumber: "none",
            printTradingName: true,
            tablePayFirst: false,
          },
        },
      ]);
      expect(await listSalePolicies(tx)).toEqual({
        departments: [
          {
            departmentId: department!.id,
            orderStart: "counter",
            paidWhen: "prepay",
            collectionNumber: "none",
            printTradingName: true,
            dining: "eat_in",
            diningStartsAs: "eat_in",
          },
        ],
        zones: [
          {
            zoneId: zone.id,
            orderStart: null,
            paidWhen: null,
            collectionNumber: null,
            tablePayFirst: false,
            effective: {
              orderStart: "table",
              paidWhen: "prepay",
              collectionNumber: "none",
              printTradingName: true,
              tablePayFirst: false,
            },
          },
        ],
      });
    });
  });

  it("writes department fields and zone overrides through the caller transaction", async () => {
    await seedFixtureVenue(`Settings ${randomUUID()}`);
    const { department, zone } = await scoped(async (tx) => {
      const department = await createDepartment(tx, { name: "Dining", orderStart: "table" });
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department.id,
      });
      return { department, zone };
    });
    await scoped(async (tx) => {
      await settingsOperations.setDepartmentSalePolicyField(
        tx,
        department.id,
        "printTradingName",
        true,
      );
      await settingsOperations.saveDepartmentEditSettings(tx, department.id, {
        name: "Restaurant",
        tradingName: "Receipt",
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
      });
      await settingsOperations.saveZoneServiceSettings(tx, zone.id, {
        orderStart: "table",
        paidWhen: "prepay",
        collectionNumber: "none",
      });
      expect(await resolveSalePolicy(tx, zone.id)).toEqual({
        zoneId: zone.id,
        departmentId: department.id,
        departmentName: "Restaurant",
        tradingName: "Receipt",
        printTradingName: true,
        orderStart: "table",
        paidWhen: "prepay",
        collectionNumber: "none",
        dining: "eat_in",
        diningStartsAs: "eat_in",
      });
      await settingsOperations.saveZoneServiceSettings(tx, zone.id, {
        orderStart: "counter",
        paidWhen: null,
        collectionNumber: null,
      });
      expect(await resolveSalePolicy(tx, zone.id)).toEqual({
        zoneId: zone.id,
        departmentId: department.id,
        departmentName: "Restaurant",
        tradingName: "Receipt",
        printTradingName: true,
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        dining: "eat_in",
        diningStartsAs: "eat_in",
      });
    });
  });
});

it("keeps a switched-off zone's table rows and today's rows unchanged", async () => {
  await seedFixtureVenue("Today reopen");
  await scoped(async (tx) => {
    const department = await createDepartment(tx, { name: "Dining" });
    const zone = await createServiceZone(tx, { name: "Dining", departmentId: department.id });
    const [table] = await tx
      .insert(diningTables)
      .values({
        zoneId: zone.id,
        label: "Present",
      })
      .returning();
    await tx
      .update(diningTables)
      .set({ takenOff: true, todaySeats: 3, onFloor: true })
      .where(eq(diningTables.id, table!.id));
    const before = await tx.select().from(diningTables).where(eq(diningTables.id, table!.id));
    const todayBefore = await tx
      .select(todayColumns)
      .from(diningTables)
      .where(and(eq(diningTables.onFloor, true), eq(diningTables.id, table!.id)));
    await tx.execute(sql`update floor_zones set active = false where id = ${zone.id}`);
    expect(await tx.select().from(diningTables).where(eq(diningTables.id, table!.id))).toEqual(
      before,
    );
    expect(
      await tx
        .select(todayColumns)
        .from(diningTables)
        .where(and(eq(diningTables.onFloor, true), eq(diningTables.id, table!.id))),
    ).toEqual(todayBefore);
    expect(
      await tx
        .select({ id: diningTables.id })
        .from(diningTables)
        .where(tableInService(diningTables.id)),
    ).not.toContainEqual({ id: table!.id });
    await tx.update(floorZones).set({ active: true }).where(eq(floorZones.id, zone.id));
    expect(
      await tx
        .select({ id: diningTables.id })
        .from(diningTables)
        .where(tableInService(diningTables.id)),
    ).toContainEqual({ id: table!.id });
  });
});

it.each(["create", "rename"])("allows department %s onto a deleted name", async (action) => {
  await seedFixtureVenue("Deleted names");
  const old = await scoped((tx) => createDepartment(tx, { name: "Deli", orderStart: "counter" }));
  await scoped((tx) => createDepartment(tx, { name: "Surviving", orderStart: "counter" }));
  await scoped((tx) =>
    (async () => {
      await tx.execute(
        sql`update floor_zones set active = false where id in (select id from floor_zones where department_id = ${old.id})`,
      );
      await tx.execute(sql`update departments set active = false where id = ${old.id}`);
    })(),
  );
  const replacement = await scoped((tx) =>
    createDepartment(tx, {
      name: action === "create" ? "Deli" : "Bar",
      orderStart: "counter",
    }),
  );
  if (action === "rename")
    await scoped((tx) =>
      updateDepartment(tx, replacement.id, {
        name: "Deli",
        tradingName: "Changed",
        orderStart: "table",
      }),
    );
  expect(replacement.id).not.toBe(old.id);
  expect(await db.select().from(departments).where(eq(departments.id, old.id))).toContainEqual(
    expect.objectContaining({ id: old.id, name: "Deli", active: false }),
  );
  expect(await scoped((tx) => listDepartments(tx))).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: replacement.id,
        name: "Deli",
        active: true,
        tradingName: action === "create" ? "Deli" : "Changed",
      }),
    ]),
  );
});

describe("a line sent late", () => {
  it("records a late mark on a line and reads only marked lines", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      const late = await addLine(tx, venue, orderId, 1);
      const onTime = await addLine(tx, venue, orderId, 2);
      await seedPerson(tx, { id: "person-7", displayName: "Late confirmer" });
      await stampFixtureLineContexts(
        tx,
        orderId,
        [
          {
            workingOrderLineId: late,
            menuItemId: venue.menuItemId,
            late: { periodId: null, periodName: "Lunch", confirmedBy: "person-7" },
          },
          { workingOrderLineId: onTime, menuItemId: venue.menuItemId },
        ],
        await listZoneOffers(tx, venue.diningZone),
      );
      const stored = await tx.execute<{ late_confirmed_by: string | null }>(sql`
        select late_confirmed_by from working_order_lines
        where id in (${late}, ${onTime}) order by late_confirmed_by`);
      expect(stored.rows.map((row) => row.late_confirmed_by)).toEqual([null, "person-7"]);
      await expect(readLateSendMarks(tx, [late, onTime])).resolves.toEqual(
        new Map([[late, { periodName: "Lunch", agreed: true }]]),
      );
      await expect(readLateSendMarks(tx, [])).resolves.toEqual(new Map());
    });
  });

  it("marks stored lines with or without a confirmer, leaving other lines unmarked", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const orderId = await openOrder(tx, venue, 1);
      await recordOrderServiceContext(tx, orderId, venue.diningZone);
      const lines = [
        await addLine(tx, venue, orderId, 1),
        await addLine(tx, venue, orderId, 2),
        await addLine(tx, venue, orderId, 3),
      ];
      await stampFixtureLineContexts(
        tx,
        orderId,
        lines.map((workingOrderLineId) => ({ workingOrderLineId, menuItemId: venue.menuItemId })),
        await listZoneOffers(tx, venue.diningZone),
      );
      const [asked, unasked, untouched] = lines as [string, string, string];
      await seedPerson(tx, { id: "person-7", displayName: "Late confirmer" });
      await recordLateSendMarks(tx, [
        { lineId: asked, periodId: null, periodName: "Lunch", confirmedBy: "person-7" },
        { lineId: unasked, periodId: null, periodName: "Brunch", confirmedBy: null },
      ]);
      const stored = await tx.execute<{
        working_order_line_id: string;
        late_period_name: string | null;
        late_confirmed_by: string | null;
      }>(sql`
        select id as working_order_line_id, late_period_name, late_confirmed_by
        from working_order_lines
        where id in (${asked}, ${unasked}, ${untouched})`);
      expect(
        Object.fromEntries(
          stored.rows.map((row) => [
            row.working_order_line_id,
            [row.late_period_name, row.late_confirmed_by],
          ]),
        ),
      ).toEqual({
        [asked]: ["Lunch", "person-7"],
        [unasked]: ["Brunch", null],
        [untouched]: [null, null],
      });
      await expect(readLateSendMarks(tx, [asked, unasked, untouched])).resolves.toEqual(
        new Map([
          [asked, { periodName: "Lunch", agreed: true }],
          [unasked, { periodName: "Brunch", agreed: false }],
        ]),
      );
    });
  });
});

it("keeps the allergens a dish was sent with, and none for a line without any or without a menu item", async () => {
  const venue = await seedTwoMenuVenue();
  await scoped(async (tx) => {
    const orderId = await openOrder(tx, venue, 1);
    await recordOrderServiceContext(tx, orderId, venue.diningZone);
    const sent = await addLine(tx, venue, orderId, 1);
    const unsent = await addLine(tx, venue, orderId, 2);
    const noMenuItem = await addLine(tx, venue, orderId, 3);
    await stampFixtureLineContexts(
      tx,
      orderId,
      [sent, unsent].map((id) => ({ workingOrderLineId: id, menuItemId: venue.menuItemId })),
      await listZoneOffers(tx, venue.diningZone),
    );
    const nutrition = { allergens: { milk: {} }, dietaryDeclarations: ["vegetarian"] };
    const written = [sent, noMenuItem].map((lineId) => ({ lineId, nutrition }));
    await recordSentLineNutrition(tx, written);
    const read = await readSentLineNutrition(tx, [sent, unsent, noMenuItem]);
    expect(read).toEqual(new Map([[sent, nutrition]]));
  });
});

describe("products a zone's listed menus offer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers the products and variants a listed menu of the zone offers in its live version", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const barMenu = await createMenu(tx, { name: "Bar specials" });
      const nuts = await createProduct(tx, {
        categoryId: null,
        name: "Bar nuts",
        pricingUnit: "each",
        unitPrice: "2.00",
      });
      await addProductToMenu(tx, { menuId: barMenu.id, productId: nuts.id });
      await offerMenuThroughZone(tx, venue.barZone, barMenu.id, { displayOrder: 1 });
      await publish(tx, barMenu.id);
      const offered = (items: { productId: string; variantId: string | null }[]) =>
        productsOfferedIn(tx, venue.diningZone, [venue.dinner, barMenu.id], items);

      await expect(
        offered([
          { productId: venue.burger, variantId: null },
          { productId: venue.lemonade, variantId: venue.large },
          { productId: venue.lemonade, variantId: venue.burger },
          { productId: venue.productId, variantId: null },
          { productId: nuts.id, variantId: null },
        ]),
      ).resolves.toEqual(
        new Set([offeredKey(venue.burger, null), offeredKey(venue.lemonade, venue.large)]),
      );
      expect(offeredKey(venue.lemonade, null)).toBe(`${venue.lemonade}:`);
      await expect(
        productsOfferedIn(
          tx,
          venue.barZone,
          [barMenu.id],
          [{ productId: nuts.id, variantId: null }],
        ),
      ).resolves.toEqual(new Set([offeredKey(nuts.id, null)]));
    });
  });

  it("leaves out a product the live version offers as not sold separately, and its variants", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      await updateProduct(tx, venue.lemonade, { ordering: "not_sold_separately" });
      await publish(tx, venue.dinner);
      await expect(
        productsOfferedIn(
          tx,
          venue.diningZone,
          [venue.dinner],
          [
            { productId: venue.lemonade, variantId: null },
            { productId: venue.lemonade, variantId: venue.large },
            { productId: venue.burger, variantId: null },
          ],
        ),
      ).resolves.toEqual(new Set([offeredKey(venue.burger, null)]));
    });
  });

  it("reads as many statements for five items as for one, and none for an empty list", async () => {
    const venue = await seedTwoMenuVenue();
    await scoped(async (tx) => {
      const item: { productId: string; variantId: string | null } = {
        productId: venue.burger,
        variantId: null,
      };
      const ask = (items: (typeof item)[]) =>
        productsOfferedIn(tx, venue.diningZone, [venue.dinner, venue.menuId], items);
      // The first read keeps the documents on this transaction; both measured reads find them kept.
      await ask([item]);
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      await ask([item]);
      const one = prepared.mock.calls.length;
      prepared.mockClear();
      await ask([
        item,
        { productId: venue.lemonade, variantId: null },
        { productId: venue.lemonade, variantId: venue.large },
        { productId: venue.productId, variantId: null },
        { productId: venue.offMenu, variantId: null },
      ]);
      expect(one).toBeGreaterThan(0);
      expect(prepared).toHaveBeenCalledTimes(one);
      prepared.mockClear();
      await expect(ask([])).resolves.toEqual(new Set());
      await expect(productsOfferedIn(tx, venue.diningZone, [], [item])).resolves.toEqual(new Set());
      expect(prepared).not.toHaveBeenCalled();
    });
  });
});

it("starts a seating area with table ordering off and allows payment before sending", async () => {
  const zoneId = await seedZone("Garden");
  const [zone] = await db.select().from(floorZones).where(eq(floorZones.id, zoneId));
  expect(zone?.tableOrdering).toBe("off");
  await scoped((tx) =>
    settingsOperations.saveZoneServiceSettings(tx, zoneId, {
      orderStart: "table",
      paidWhen: null,
      collectionNumber: null,
      tablePayFirst: true,
    }),
  );
  expect(
    (await scoped((tx) => settingsOperations.resolveZoneContext(tx, zoneId))).tablePayFirst,
  ).toBe(true);
});

it("refuses payment before sending with table ordering on", async () => {
  const zoneId = await seedZone("Garden");
  await db.update(floorZones).set({ tableOrdering: "on" }).where(eq(floorZones.id, zoneId));
  await expect(
    scoped((tx) =>
      settingsOperations.saveZoneServiceSettings(tx, zoneId, {
        orderStart: "table",
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst: true,
      }),
    ),
  ).rejects.toMatchObject({ code: "management.request_invalid" });
});
