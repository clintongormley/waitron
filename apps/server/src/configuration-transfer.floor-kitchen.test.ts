import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  departments,
  diningTables,
  tableMerges,
  floorZones,
  floorPlanTables,
  kitchenCourses,
  kitchenStations,
  printAgents,
  printers,
  products,
  todaySet,
  withTransaction,
} from "@waitron/db";
import { hashPassword, hashPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { planVenue, type VenueRequest } from "@waitron/provisioning";
import { applyHistoricalTestVenue } from "@waitron/provisioning/testing/allocated-venue";
import { createProduct } from "@waitron/menu";
import { claimPrintJobs } from "@waitron/printing";
import { nodeId } from "@waitron/shared";
import { setZoneSalePolicyOverride } from "@waitron/venue-service";
import { ALL_MODULES } from "./modules.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import {
  buildConfigurationBundle,
  importConfigurationTables,
  validateConfigurationBundle,
  decodeConfigurationBundle,
  encodeConfigurationBundle,
} from "./configuration-transfer.js";
import { deviceRequestCfg } from "./testing/session-device.js";
import { fireNewOrder } from "./testing/split-extras-venue.js";
import { useTestProducer } from "./testing/test-producer.js";
import { routeProductTo } from "./testing/zone-offers.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const [EXPORT_MERGE, SOURCE_P, SOURCE_Q, SOURCE_OLD] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
];
function request(taxId: string): VenueRequest {
  return {
    country: "ES",
    taxId,
    legalName: "Test restaurant SL",
    taxpayerDomicile: "Street 1, Madrid",
    name: "Test restaurant",
    invoiceLocales: ["en-GB"],
    fiscalTerritory: "ES-common",
    addressLine1: "Street 1",
    addressLine2: null,
    postalCode: "28001",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "06:00",
    seriesCode: "F",
    fullSeriesCode: "FF",
    correctiveSeriesCode: "R",
    admin: {
      displayName: "Admin",
      email: `${taxId}@example.test`,
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("a secure password"),
    },
  };
}
it("leaves today's floor changes and station closure behind when importing", async () => {
  const prepared = await applyHistoricalTestVenue(planVenue(request("B44001122"), ALL_MODULES), {
    db: source.db,
    modules: ALL_MODULES,
  });
  await withTransaction(source.db, async (tx) => {
    const [zone] = await tx.select({ id: floorZones.id }).from(floorZones);
    await setZoneSalePolicyOverride(tx, zone!.id, "orderStart", "table");
    await tx.update(departments).set({ noOrderWarnMinutes: null, quietWarnMinutes: 30 });
    const [master] = await tx
      .insert(floorPlanTables)
      .values({ zoneId: zone!.id, label: "Saved table", shortName: "S1" })
      .returning();
    await tx.insert(tableMerges).values({ id: EXPORT_MERGE, zoneId: zone!.id, seats: 6 });
    await tx.insert(diningTables).values({
      mergeId: EXPORT_MERGE,
      mergeBeforeX: 1,
      mergeBeforeY: 2,
      mergeBeforeRotation: 30,
      id: randomUUID(),
      zoneId: zone!.id,
      label: "Saved table",
      shortName: "S1",
      planTableId: master!.id,
      ...todaySet({
        seats: 6,
        fixed: false,
        x: 10,
        y: 20,
        width: 8,
        height: 8,
        shape: "rect",
        rotation: 90,
        takenOff: true,
        name: "Today's name",
      }),
    });
    await tx.execute(
      sql`update floor_zones set today_business_day='2026-11-12', today_revision=7, today_layout_revision=3, today_occurrence='lunch' where id=${zone!.id}`,
    );
    await tx.insert(kitchenCourses).values({
      name: "Shared course",
      heldUntilFired: true,
      warnMinutes: null,
      customerNames: { en: "To share", es: "Para compartir" },
    });
    const drinks = { name: "Drinks any time", fireAnyTime: true };
    await tx.insert(kitchenCourses).values(drinks);
    const [destination] = await tx.select({ id: kitchenStations.id }).from(kitchenStations);
    await tx.insert(kitchenStations).values({
      name: "Grill closed today",
      closedOnDay: "2026-11-12",
      closedSendsToStationId: destination!.id,
    });
  });
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  const bundle = await buildConfigurationBundle(
    source.db,
    prepared,
    ALL_MODULES,
    new Date("2026-11-12T22:00:00Z"),
    versions,
  );
  expect(() =>
    decodeConfigurationBundle(
      encodeConfigurationBundle(
        { ...bundle, version: 67 } as unknown as typeof bundle,
        "a secure passphrase",
      ),
      "a secure passphrase",
    ),
  ).toThrowError(expect.objectContaining({ code: "setup.configuration_outdated" }));
  expect(bundle.tables.floor_zones!.length).toBeGreaterThan(0);
  expect(bundle.tables.kitchen_stations!.length).toBeGreaterThan(0);
  for (const row of bundle.tables.floor_zones!)
    for (const column of [
      "today_business_day",
      "today_revision",
      "today_set_id",
      "today_layout_revision",
      "today_occurrence",
    ])
      expect(row).not.toHaveProperty(column);
  expect(bundle.tables.dining_tables).toHaveLength(1);
  const [saved] = await source.db.select().from(diningTables);
  expect(bundle.tables.dining_tables![0]).toMatchObject({
    label: "Saved table",
    short_name: "S1",
    zone_id: saved!.zoneId,
    plan_table_id: saved!.planTableId,
  });
  for (const row of bundle.tables.dining_tables!)
    for (const column of [
      "on_floor",
      "today_seats",
      "today_fixed",
      "today_x",
      "today_y",
      "today_width",
      "today_height",
      "today_shape",
      "today_rotation",
      "taken_off",
      "today_name",
      "merge_id",
      "merge_before_x",
      "merge_before_y",
      "merge_before_rotation",
    ])
      expect(row).not.toHaveProperty(column);
  for (const row of bundle.tables.kitchen_stations!)
    for (const column of ["closed_on_day", "closed_sends_to_station_id"])
      expect(row).not.toHaveProperty(column);
  expect(bundle.tables).not.toHaveProperty("department_courses");
  expect(() =>
    validateConfigurationBundle(
      { ...bundle, tables: { ...bundle.tables, department_courses: [] } },
      ALL_MODULES,
      versions,
    ),
  ).toThrowError(expect.objectContaining({ code: "setup.request_invalid" }));
  const course = bundle.tables.kitchen_courses?.find(({ name }) => name === "Shared course");
  expect(JSON.parse(course?.customer_names as string)).toEqual({
    en: "To share",
    es: "Para compartir",
  });
  for (const [field, value] of [
    ["customer_names", '{"en":3}'],
    ["customer_names", '{"en":" To share "}'],
    ["customer_names", '{"es":" "}'],
    ["held_until_fired", 2],
    ["fire_any_time", 1],
    ["fire_any_time", 2],
    ["warn_minutes", 1.5],
    ["warn_minutes", 121],
  ] as const) {
    expect(() =>
      validateConfigurationBundle(
        {
          ...bundle,
          tables: {
            ...bundle.tables,
            kitchen_courses: bundle.tables.kitchen_courses!.map((row) =>
              row === course ? { ...row, [field]: value } : row,
            ),
          },
        },
        ALL_MODULES,
        versions,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: `kitchen_courses.${field}` },
      }),
    );
  }
  await applyHistoricalTestVenue(planVenue(request("B44001133"), ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  expect(
    await target.db
      .select({
        noOrderWarnMinutes: departments.noOrderWarnMinutes,
        quietWarnMinutes: departments.quietWarnMinutes,
      })
      .from(departments),
  ).toEqual([{ noOrderWarnMinutes: null, quietWarnMinutes: 30 }]);
  expect(await target.db.select().from(kitchenCourses)).toContainEqual(
    expect.objectContaining({
      name: "Shared course",
      heldUntilFired: true,
      warnMinutes: null,
      customerNames: { en: "To share", es: "Para compartir" },
    }),
  );
  expect(await target.db.select().from(kitchenCourses)).toContainEqual(
    expect.objectContaining({ name: "Drinks any time", fireAnyTime: true, heldUntilFired: false }),
  );
  expect(bundle.tables).not.toHaveProperty("table_merges");
  expect(
    target.db.all(
      sql`select on_floor, merge_id, merge_before_x, merge_before_y, merge_before_rotation from dining_tables`,
    ),
  ).toEqual([
    {
      on_floor: 0,
      merge_id: null,
      merge_before_x: null,
      merge_before_y: null,
      merge_before_rotation: null,
    },
  ]);
  expect(target.db.all(sql`select today_business_day from floor_zones`)).toEqual(
    bundle.tables.floor_zones!.map(() => ({ today_business_day: null })),
  );
  expect(
    target.db.all(sql`select closed_on_day, closed_sends_to_station_id from kitchen_stations`),
  ).toEqual(
    bundle.tables.kitchen_stations!.map(() => ({
      closed_on_day: null,
      closed_sends_to_station_id: null,
    })),
  );
});

it("A1510 exports where a station's dishes go when closed, and imports it naming the imported station", async () => {
  const prepared = await applyHistoricalTestVenue(planVenue(request("B44001144"), ALL_MODULES), {
    db: source.db,
    modules: ALL_MODULES,
  });
  await withTransaction(source.db, async (tx) => {
    const [early] = await tx
      .insert(kitchenStations)
      .values({ name: "Early grill" })
      .returning({ id: kitchenStations.id });
    const [late] = await tx
      .insert(kitchenStations)
      .values({ name: "Late fryer" })
      .returning({ id: kitchenStations.id });
    await tx
      .update(kitchenStations)
      .set({ whenClosedSendsToStationId: late!.id })
      .where(sql`${kitchenStations.id} = ${early!.id}`);
    await tx
      .update(kitchenStations)
      .set({ whenClosedSendsToStationId: early!.id })
      .where(sql`${kitchenStations.id} = ${late!.id}`);
  });
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  const bundle = await buildConfigurationBundle(
    source.db,
    prepared,
    ALL_MODULES,
    new Date("2026-11-12T22:00:00Z"),
    versions,
  );
  await applyHistoricalTestVenue(planVenue(request("B44001155"), ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  expect(
    target.db.all(
      sql`select s.name as name, d.name as sendsTo from kitchen_stations s
        left join kitchen_stations d on d.id = s.when_closed_sends_to_station_id
        where s.name in ('Early grill', 'Late fryer') order by s.name`,
    ),
  ).toEqual([
    { name: "Early grill", sendsTo: "Late fryer" },
    { name: "Late fryer", sendsTo: "Early grill" },
  ]);
});

it("imports station lists under the same printer ids and prunes a deleted printer", async () => {
  const prepared = await applyHistoricalTestVenue(planVenue(request("B44001166"), ALL_MODULES), {
    db: source.db,
    modules: ALL_MODULES,
  });
  await withTransaction(source.db, async (tx) => {
    await tx.insert(printers).values([
      { id: SOURCE_P, name: "One", transport: "network_tcp", host: "192.0.2.1" },
      { id: SOURCE_Q, name: "Two", transport: "network_tcp", host: "192.0.2.2" },
      {
        id: SOURCE_OLD,
        name: "Deleted",
        transport: "cloud_poll",
        pollId: "old",
        active: false,
        deletedAt: "2026-11-13T10:00:00Z",
      },
    ]);
    await tx.insert(kitchenStations).values([
      { name: "S", printerIds: [SOURCE_P, SOURCE_Q] },
      { name: "T", printerIds: [SOURCE_OLD] },
    ]);
  });
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  const bundle = await buildConfigurationBundle(
    source.db,
    prepared,
    ALL_MODULES,
    new Date("2026-11-13T10:00:00Z"),
    versions,
  );
  await applyHistoricalTestVenue(planVenue(request("B44001177"), ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  const imported = await target.db.select().from(printers).orderBy(printers.name);
  expect(imported.map((p) => p.name)).toEqual(["One", "Two"]);
  expect(imported.map((p) => p.id)).toEqual([SOURCE_P, SOURCE_Q]);
  const stations = await target.db.select().from(kitchenStations);
  expect(stations.find((s) => s.name === "S")!.printerIds).toEqual(
    imported.map((p) => p.id).sort(),
  );
  expect(stations.find((s) => s.name === "T")!.printerIds).toEqual([]);
  expect(stations.flatMap((station) => station.printerIds)).not.toContain(SOURCE_OLD);
});

it("queues a dish's ticket for the station's imported network printer", async () => {
  const prepared = await applyHistoricalTestVenue(planVenue(request("B44001188"), ALL_MODULES), {
    db: source.db,
    modules: ALL_MODULES,
  });
  await withTransaction(source.db, async (tx) => {
    await tx
      .insert(printers)
      .values({ id: SOURCE_P, name: "Grill", transport: "network_tcp", host: "192.0.2.10" });
    const [grill] = await tx
      .insert(kitchenStations)
      .values({ name: "Grill", printerIds: [SOURCE_P] })
      .returning();
    const steak = await createProduct(tx, {
      categoryId: null,
      name: "Steak",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    await routeProductTo(tx, steak.id, grill!.id);
  });
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  const bundle = await buildConfigurationBundle(
    source.db,
    prepared,
    ALL_MODULES,
    new Date("2026-11-13T10:00:00Z"),
    versions,
  );
  const imported = await applyHistoricalTestVenue(planVenue(request("B44001199"), ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  const cfg = await deviceRequestCfg(target.db, {
    nodeId: nodeId(imported.nodeId),
    locale: "en-GB",
    simplifiedInvoiceLimit: null,
  });
  const jobs = await withTransaction(target.db, async (tx) => {
    const [steak] = await tx.select().from(products).where(eq(products.name, "Steak"));
    await fireNewOrder(tx, cfg, [{ productId: steak!.id, quantity: "1" }]);
    const [agent] = await tx
      .insert(printAgents)
      .values({ name: "Box", tokenHash: "synthetic-hash" })
      .returning();
    return claimPrintJobs(tx, agent!.id, { visibleKeys: [] });
  });
  expect(jobs).toEqual([expect.objectContaining({ transport: "network_tcp", host: "192.0.2.10" })]);
});
