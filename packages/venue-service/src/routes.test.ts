import { unusedBookingRoom } from "@waitron/module/src/testing/booking-room.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addProductToMenu,
  buildMenuDocument,
  createMenu,
  createCategory,
  createProduct,
  menuDocumentHash,
  publishMenu,
} from "@waitron/menu";
import {
  departments,
  CORE_MIGRATIONS,
  diningTables,
  floorZones,
  floorPlanTables,
  kitchenCourses,
  kitchenStations,
  parties,
  routingCells,
  saveVenueFields,
  withTransaction,
  workingOrderLines,
  workingOrders,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedDevice,
  seedDeviceProfiles,
  seedTaxpayer,
  seedVenueSettings,
  seedBusinessDay,
  seedWorkingOrder,
  seedZone,
} from "@waitron/db/testing/seed.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import type { ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE, type Logger } from "@waitron/server-kit";
import {
  configureZone,
  createDepartment,
  createServiceZone,
  listServiceZones,
  recordOrderServiceContext,
} from "./operations.js";
import { replaceMenuWeek, saveMenuPeriod } from "./menu-timetable.js";
import { setProfileServiceAccess } from "./profile-access.js";
import { setRoutingCell } from "./routing-store.js";
import { offerMenuThroughZone } from "./testing/zone-menus.js";
import { VENUE_SERVICE_PERMISSIONS } from "./permissions.js";
import { VENUE_SERVICE_ROUTES } from "./routes.js";
import { unusedBookingAdvances } from "@waitron/module/src/testing/booking-advances.js";

registerModulePermissions(VENUE_SERVICE_PERMISSIONS);

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

const noopLog: Logger = () => {};

interface Fixture {
  app: Hono;
  managerCookie: string;
  staffCookie: string;
  supervisorCookie: string;
  zoneId: string;
  stationId: string;
  menuId: string;
  categoryId: string;
}

async function fixture(
  operationDescriptionRequired?: boolean,
  operationDescriptionDefault?: string,
  phonePaymentAvailable?: ModuleRouteContext["phonePaymentAvailable"],
): Promise<Fixture> {
  await seedTaxpayer(db);
  await seedVenueSettings(db, {
    name: "Venue",
    invoiceLocales: ["en-GB"],
  });
  await seedBusinessDay(db, {});
  const fixtureId = randomUUID();
  const [unavailable] = await db
    .insert(departments)
    .values({ name: "Unavailable", tradingName: "Unavailable", active: false })
    .returning();
  const zone = await seedZone(db, { name: "Terrace", departmentId: unavailable!.id });
  const [station] = await db
    .insert(kitchenStations)
    .values({ name: "Terrace bar", isDefault: true })
    .returning({ id: kitchenStations.id });

  const { menuId, categoryId, managerSessionId, staffSessionId, supervisorSessionId } =
    await db.transaction(async (tx) => {
      const menu = await createMenu(tx, { name: `Drinks ${fixtureId}` });
      const category = await createCategory(tx, { name: `Cocktails ${fixtureId}` });
      const [manager] = await seedPersons(tx, {
        displayName: `Manager ${fixtureId}`,
        pinHash: hashPin("1234"),
        role: "manager",
      });
      const [staff] = await seedPersons(tx, {
        displayName: `Staff ${fixtureId}`,
        pinHash: hashPin("1234"),
        role: "staff",
      });
      const [supervisor] = await seedPersons(tx, {
        displayName: `Supervisor ${fixtureId}`,
        pinHash: hashPin("1234"),
        role: "supervisor",
      });
      const managerSession = await startManagementSession(tx, {
        method: "password",
        personId: manager!.id,
      });
      const staffSession = await startManagementSession(tx, {
        method: "password",
        personId: staff!.id,
      });
      const supervisorSession = await startManagementSession(tx, {
        method: "password",
        personId: supervisor!.id,
      });
      return {
        menuId: menu.id,
        categoryId: category.id,
        managerSessionId: managerSession.token,
        staffSessionId: staffSession.token,
        supervisorSessionId: supervisorSession.token,
      };
    });

  const app = new Hono();
  VENUE_SERVICE_ROUTES.mount(
    app,
    {
      db,
      phonePaymentAvailable,
      cfg: Object.assign(
        {},
        { operationDescriptionRequired },
        operationDescriptionDefault === undefined ? {} : { operationDescriptionDefault },
      ),
      core: {
        bookingAdvances: unusedBookingAdvances(),
        bookingRoom: unusedBookingRoom(),
        bookingTableOffLayout: async () => undefined,
        seatTable: () => Promise.reject(new Error("route fixture: seating needs the server seat")),
        floorPlanSets: {
          copyLayouts: () => Promise.reject(new Error("unused floor plan sets")),
          readLayouts: () => Promise.reject(new Error("unused floor plan sets")),
          zonesShowing: () => Promise.reject(new Error("unused floor plan sets")),
        },
        floorDeletion: {
          removeSets: async () => {},
          readImpact: async (tx, zoneIds) => {
            const tables =
              zoneIds.length === 0
                ? []
                : await tx
                    .select()
                    .from(diningTables)
                    .where(inArray(diningTables.zoneId, [...zoneIds]))
                    .orderBy(diningTables.label);
            return {
              refusals: [],
              removes:
                tables.length === 0
                  ? []
                  : [
                      {
                        key: "tables",
                        count: tables.length,
                        targets: tables.map(({ id, label }) => ({ id, name: label })),
                      },
                    ],
            };
          },
          clear: async (tx, zoneIds) => {
            const tables =
              zoneIds.length === 0
                ? []
                : await tx
                    .select()
                    .from(diningTables)
                    .where(inArray(diningTables.zoneId, [...zoneIds]));
            if (tables.length > 0)
              throw new Error("route fixture: physical table deletion needs the server seat");
          },
        },
      } as ModuleRouteContext["core"],
    },
    noopLog,
  );
  return {
    app,
    managerCookie: `${MANAGEMENT_COOKIE}=${managerSessionId}`,
    staffCookie: `${MANAGEMENT_COOKIE}=${staffSessionId}`,
    supervisorCookie: `${MANAGEMENT_COOKIE}=${supervisorSessionId}`,
    zoneId: zone!.id,
    stationId: station!.id,
    menuId,
    categoryId,
  };
}

async function send(
  app: Hono,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  cookie?: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const departmentSettings = {
  name: "New dining",
  tradingName: "Dining receipt",
  paidWhen: "ticket_then_pay",
  collectionNumber: "numbered",
} as const;
const zoneSettings = {
  orderStart: "counter",
  paidWhen: "ticket_then_pay",
  collectionNumber: "numbered",
} as const;

async function settingsFixture(available?: ModuleRouteContext["phonePaymentAvailable"]) {
  const fx = await fixture(undefined, undefined, available);
  const department = await withTransaction(db, async (tx) => {
    const department = await createDepartment(tx, {
      name: "Dining",
    });
    await tx
      .update(departments)
      .set({ printTradingName: true })
      .where(eq(departments.id, department.id));
    await configureZone(tx, {
      zoneId: fx.zoneId,
      departmentId: department.id,
      orderStart: "table",
    });
    return department;
  });
  return {
    ...fx,
    departmentId: department.id,
    departmentPath: `/management-api/venue-service/departments/${department.id}/settings`,
    zonePath: `/management-api/venue-service/zones/${fx.zoneId}/service-settings`,
  };
}

async function settingsSnapshot(fx: Awaited<ReturnType<typeof settingsFixture>>) {
  const model = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
  expect(model.status).toBe(200);
  const transfers = await send(
    fx.app,
    "GET",
    `/management-api/venue-service/departments/${fx.departmentId}/transfers`,
    fx.managerCookie,
  );
  expect(transfers.status).toBe(200);
  return { model: await model.json(), transfers: await transfers.json() };
}

async function rawSettingsSnapshot() {
  return withTransaction(db, async (tx) => {
    const tables = await tx.execute<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != 'dashboard_sessions' order by name`,
    );
    const rows: Record<string, unknown[]> = {};
    for (const { name } of tables.rows)
      rows[name] = (
        await tx.execute(sql`select * from ${sql.identifier(name)} order by rowid`)
      ).rows;
    return rows;
  });
}

describe("whole service settings saves", () => {
  it("saves Pay before sending and refuses switching it off while a named table has a round waiting", async () => {
    const fx = await settingsFixture();
    const setPayFirst = (tablePayFirst: boolean) =>
      send(fx.app, "PUT", fx.zonePath, fx.managerCookie, {
        orderStart: "table",
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst,
      });
    const readPolicy = async () => {
      const { model } = await settingsSnapshot(fx);
      return model.salePolicies.zones.find((row: { zoneId: string }) => row.zoneId === fx.zoneId);
    };
    expect(await readPolicy()).toMatchObject({ tablePayFirst: false });
    expect((await setPayFirst(true)).status).toBe(204);
    expect(await readPolicy()).toMatchObject({
      tablePayFirst: true,
      effective: { orderStart: "table", tablePayFirst: true },
    });
    await withTransaction(db, async (tx) => {
      const [waiter] = await seedPersons(tx, {
        displayName: "Waiting table operator",
        role: "staff",
      });
      const [party] = await tx
        .insert(parties)
        .values({ openedBy: waiter!.id, tableNames: ["Terrace 4"] })
        .returning();
      const order = await seedWorkingOrder(tx, {
        partyId: party!.id,
        zoneId: fx.zoneId,
        departmentId: fx.departmentId,
        serviceMode: "table_tab",
        billNumber: 1,
      });
      await tx.insert(workingOrderLines).values({
        workingOrderId: order.id,
        lineNo: 1,
        name: "Soup",
        descriptions: { "en-GB": "Soup" },
        quantity: 1000,
        unitPriceGross: 500,
        lineTotal: 500,
      });
    });
    const before = await settingsSnapshot(fx);
    const switched = await setPayFirst(false);
    expect(switched.status).toBe(409);
    expect(await switched.json()).toMatchObject({
      error: {
        code: "zone.table_payment_waiting",
        params: { tableName: "Terrace 4" },
      },
    });
    expect(await settingsSnapshot(fx)).toEqual(before);
  });

  it("saves new and existing zones with the department and clears hidden counter overrides", async () => {
    const fx = await settingsFixture();
    const save = (zones: unknown[]) =>
      send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        zones,
      });
    const first = { id: fx.zoneId, name: "Front", ...zoneSettings, paidWhen: "prepay" };
    const saved = await save([first, { name: "Bar", ...zoneSettings }]);
    expect(saved.status).toBe(200);
    const { model } = await settingsSnapshot(fx);
    expect(await saved.json()).toEqual(model);
    expect(model.zones).toEqual([
      expect.objectContaining({ name: "Bar", departmentId: fx.departmentId }),
      expect.objectContaining({ name: "Front", id: fx.zoneId, serviceMode: "prepay" }),
    ]);
    const bar = model.zones[0];
    const changed = await save([
      {
        id: bar.id,
        name: "Bar",
        orderStart: "table",
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst: true,
      },
    ]);
    expect(changed.status).toBe(200);
    expect((await settingsSnapshot(fx)).model.salePolicies.zones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ zoneId: bar.id, orderStart: "table", tablePayFirst: true }),
        expect.objectContaining({
          zoneId: fx.zoneId,
          paidWhen: null,
          collectionNumber: null,
          effective: expect.objectContaining({ paidWhen: "ticket_then_pay" }),
        }),
      ]),
    );
  });

  it("swaps zone names in one department save without swapping their identities", async () => {
    const fx = await settingsFixture();
    const first = (await settingsSnapshot(fx)).model.zones[0];
    const other = await withTransaction(db, (tx) =>
      createServiceZone(tx, { departmentId: fx.departmentId, name: "Garden" }),
    );
    const result = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      zones: [
        { id: fx.zoneId, name: "Garden", ...zoneSettings },
        { id: other.id, name: first.name, ...zoneSettings },
      ],
    });
    expect(result.status).toBe(200);
    expect((await settingsSnapshot(fx)).model.zones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: fx.zoneId, name: "Garden" }),
        expect.objectContaining({ id: other.id, name: first.name }),
      ]),
    );
  });

  it("identifies the zone missing a service and rolls back the department", async () => {
    const fx = await settingsFixture();
    const before = await settingsSnapshot(fx);
    const result = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      zones: [
        { name: "New", ...zoneSettings },
        { name: "Bar", ...zoneSettings, orderStart: null },
      ],
    });
    expect(await result.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "orderStart", zoneIndex: 1 } },
    });
    expect(await settingsSnapshot(fx)).toEqual(before);
  });

  it("rolls back earlier rows and the department for a taken name or a zone in another department", async () => {
    const fx = await settingsFixture();
    const other = await withTransaction(db, async (tx) => {
      const department = await createDepartment(tx, { name: "Outside" });
      return createServiceZone(tx, { departmentId: department.id, name: "Garden" });
    });
    const before = await settingsSnapshot(fx);
    for (const [row, code] of [
      [{ name: "New" }, "zone.name_taken"],
      [{ name: "Garden" }, "zone.name_taken"],
      [{ id: other.id, name: "Side" }, "service_zone.not_found"],
    ] as const) {
      const result = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        zones: [
          { name: "New", ...zoneSettings },
          { ...row, ...zoneSettings },
        ],
      });
      expect(await result.json()).toMatchObject({ error: { code, params: { zoneIndex: 1 } } });
      expect(await settingsSnapshot(fx)).toEqual(before);
    }
  });

  it("answers with the stored department settings", async () => {
    const fx = await settingsFixture();
    const saved = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
    });
    expect(saved.status).toBe(200);
    const answer = await saved.json();
    expect(answer).toEqual((await settingsSnapshot(fx)).model);
    expect(
      answer.departments.find((row: { id: string }) => row.id === fx.departmentId),
    ).toMatchObject({ name: departmentSettings.name });
  });
  it("saves every department field and optional transfers in one PUT", async () => {
    const fx = await settingsFixture();
    const destination = await withTransaction(db, (tx) =>
      createDepartment(tx, {
        name: "Bar",
      }),
    );
    const saved = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      transfers: { receivingProfileId: null, destinationDepartmentIds: [destination.id] },
    });
    expect(saved.status).toBe(200);
    const { model, transfers } = await settingsSnapshot(fx);
    expect(model.departments.find((row: { id: string }) => row.id === fx.departmentId)).toEqual({
      id: fx.departmentId,
      name: "New dining",
      tradingName: "Dining receipt",
      active: true,
      isDefault: false,
    });
    expect(
      model.salePolicies.departments.find(
        (row: { departmentId: string }) => row.departmentId === fx.departmentId,
      ),
    ).toEqual({
      departmentId: fx.departmentId,
      paidWhen: "ticket_then_pay",
      collectionNumber: "numbered",
      printTradingName: true,
      dining: "eat_in",
      diningStartsAs: "eat_in",
    });
    expect(transfers).toEqual({
      departmentId: fx.departmentId,
      receivingProfileId: null,
      destinationDepartmentIds: [destination.id],
    });
    expect(
      (
        await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
          ...departmentSettings,
          paidWhen: "prepay",
        })
      ).status,
    ).toBe(200);
    const read = await settingsSnapshot(fx);
    expect(read.transfers).toEqual(transfers);
    expect(
      read.model.salePolicies.zones.find((row: { zoneId: string }) => row.zoneId === fx.zoneId)
        .effective.orderStart,
    ).toBe("table");
    expect(
      read.model.salePolicies.departments.find(
        (row: { departmentId: string }) => row.departmentId === fx.departmentId,
      ).printTradingName,
    ).toBe(true);
    expect(
      (await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, departmentSettings)).status,
    ).toBe(200);

    expect(
      (await settingsSnapshot(fx)).model.salePolicies.zones.find(
        (row: { zoneId: string }) => row.zoneId === fx.zoneId,
      ).effective.orderStart,
    ).toBe("table");
  });

  it("saves how the department sells and which way a till-choice order starts", async () => {
    const fx = await settingsFixture();
    const saved = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      dining: "till_choice",
      diningStartsAs: "takeaway",
    });
    expect(saved.status).toBe(200);
    expect(
      (await saved.json()).salePolicies.departments.find(
        (row: { departmentId: string }) => row.departmentId === fx.departmentId,
      ),
    ).toMatchObject({ dining: "till_choice", diningStartsAs: "takeaway" });
    expect(
      await db
        .select({ dining: departments.dining, startsAs: departments.diningStartsAs })
        .from(departments)
        .where(eq(departments.id, fx.departmentId)),
    ).toEqual([{ dining: "till_choice", startsAs: "takeaway" }]);
  });

  it("leaves how the department sells alone when the save does not name it", async () => {
    const fx = await settingsFixture();
    await db
      .update(departments)
      .set({ dining: "takeaway", diningStartsAs: "takeaway" })
      .where(eq(departments.id, fx.departmentId));
    expect(
      (await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, departmentSettings)).status,
    ).toBe(200);
    expect(
      await db
        .select({ dining: departments.dining, startsAs: departments.diningStartsAs })
        .from(departments)
        .where(eq(departments.id, fx.departmentId)),
    ).toEqual([{ dining: "takeaway", startsAs: "takeaway" }]);
  });

  it("saves eaten in while the department holds an open takeaway order, leaving that order takeaway", async () => {
    const fx = await settingsFixture();
    await db
      .update(departments)
      .set({ dining: "takeaway" })
      .where(eq(departments.id, fx.departmentId));
    const order = await withTransaction(db, async (tx) => {
      const order = await seedWorkingOrder(tx, { orderNumber: 1, dining: "takeaway" });
      await recordOrderServiceContext(tx, order.id, fx.zoneId);
      return order;
    });
    const saved = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      dining: "eat_in",
      diningStartsAs: "eat_in",
    });
    expect(saved.status).toBe(200);
    expect(
      (await db.select().from(departments).where(eq(departments.id, fx.departmentId)))[0]!.dining,
    ).toBe("eat_in");
    expect(
      await db
        .select({ dining: workingOrders.dining })
        .from(workingOrders)
        .where(eq(workingOrders.id, order.id)),
    ).toEqual([{ dining: "takeaway" }]);
  });

  it("refuses a live name clash without writing any settings", async () => {
    const fx = await settingsFixture();
    const other = await withTransaction(db, (tx) => createDepartment(tx, { name: "Taken" }));
    await db.update(departments).set({ active: true }).where(eq(departments.id, other.id));
    const before = await settingsSnapshot(fx);
    const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      name: "Taken",
      transfers: { receivingProfileId: null, destinationDepartmentIds: [other.id] },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "department.name_taken" },
    });
    expect(await settingsSnapshot(fx)).toEqual(before);
  });

  it("both zone settings routes refuse counter service while the zone has tables", async () => {
    const fx = await settingsFixture();
    const zoneName = await withTransaction(db, async (tx) => {
      await tx.insert(floorPlanTables).values({ zoneId: fx.zoneId, label: "Spare" });
      const [zone] = await tx
        .select({ name: floorZones.name })
        .from(floorZones)
        .where(eq(floorZones.id, fx.zoneId));
      return zone!.name;
    });
    const before = await settingsSnapshot(fx);
    for (const [method, resource, body] of [
      ["PUT", fx.zonePath, zoneSettings],
      [
        "PUT",
        fx.departmentPath,
        { ...departmentSettings, zones: [{ id: fx.zoneId, name: zoneName, ...zoneSettings }] },
      ],
      [
        "PATCH",
        `/management-api/venue-service/zones/${fx.zoneId}/sale-policy/orderStart`,
        { value: "counter" },
      ],
    ] as const) {
      const answer = await send(fx.app, method, resource, fx.managerCookie, body);
      expect(answer.status).toBe(409);
      expect(await answer.json()).toEqual({
        error: {
          code: "zone.counter_has_tables",
          params: {
            field: "orderStart",
            zoneName,
            ...(resource === fx.departmentPath ? { zoneIndex: 0 } : {}),
          },
        },
      });
      expect(await settingsSnapshot(fx)).toEqual(before);
    }
  });

  it("rolls back the department and sale policy when a transfer names itself", async () => {
    const fx = await settingsFixture();
    const other = await withTransaction(db, (tx) => createDepartment(tx, { name: "Bar" }));
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/departments/${fx.departmentId}/transfers`,
          fx.managerCookie,
          {
            receivingProfileId: null,
            destinationDepartmentIds: [other.id],
          },
        )
      ).status,
    ).toBe(204);
    const before = await settingsSnapshot(fx);
    const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      transfers: { receivingProfileId: null, destinationDepartmentIds: [fx.departmentId] },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: {
        code: "department_transfer.settings_invalid",
        params: { field: "destinationDepartmentIds" },
      },
    });
    expect(await settingsSnapshot(fx)).toEqual(before);
  });

  it.each([
    { patch: { name: "  " }, field: "name" },
    { patch: { unexpected: true }, field: "unexpected" },
    { patch: { receiptPrintMode: "auto" }, field: "receiptPrintMode" },
    { patch: { orderStart: null }, field: "orderStart" },
    { patch: { orderStart: "counter" }, field: "orderStart" },
    { patch: { paidWhen: ["prepay"] }, field: "paidWhen" },
    { patch: { collectionNumber: ["none"] }, field: "collectionNumber" },
    { patch: { printTradingName: null }, field: "printTradingName" },
    { patch: { transfers: null }, field: "transfers" },
    {
      patch: { transfers: { receivingProfileId: null, destinationDepartmentIds: [], extra: true } },
      field: "extra",
    },
    {
      patch: { transfers: { receivingProfileId: null, destinationDepartmentIds: "invalid" } },
      field: "destinationDepartmentIds",
    },
    {
      patch: { transfers: { receivingProfileId: 1, destinationDepartmentIds: [] } },
      field: "receivingProfileId",
    },
    {
      patch: { transfers: { receivingProfileId: null, destinationDepartmentIds: [1] } },
      field: "destinationDepartmentIds",
    },
    { patch: { dining: "sometimes" }, field: "dining" },
    { patch: { dining: null }, field: "dining" },
    { patch: { diningStartsAs: "till_choice" }, field: "diningStartsAs" },
  ])(
    "refuses malformed department settings at $field without writes ($patch)",
    async ({ patch, field }) => {
      const fx = await settingsFixture();
      const before = await settingsSnapshot(fx);
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        ...patch,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
      expect(await settingsSnapshot(fx)).toEqual(before);
    },
  );

  it("refuses a disabled department without writes", async () => {
    const fx = await settingsFixture();
    const path = fx.departmentPath;
    await db.update(departments).set({ active: false }).where(eq(departments.id, fx.departmentId));
    const before = await rawSettingsSnapshot();
    const response = await send(fx.app, "PUT", path, fx.managerCookie, departmentSettings);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "department.not_found" } });
    expect(await rawSettingsSnapshot()).toEqual(before);
    const transfers = await send(
      fx.app,
      "GET",
      `/management-api/venue-service/departments/${fx.departmentId}/transfers`,
      fx.managerCookie,
    );
    expect(transfers.status).toBe(404);
    expect(await transfers.json()).toMatchObject({ error: { code: "department.not_found" } });
  });

  it("saves zone service and lets payment and collection follow the department", async () => {
    const fx = await settingsFixture();
    expect(
      (
        await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
          ...departmentSettings,
        })
      ).status,
    ).toBe(200);
    for (const [input, , effective] of [
      [zoneSettings, "prepay", zoneSettings],
      [
        {
          orderStart: "table",
          paidWhen: "prepay",
          collectionNumber: "none",
        },
        "table_tab",
        {
          orderStart: "table",
          paidWhen: "prepay",
          collectionNumber: "none",
        },
      ],
      [
        { orderStart: "table", paidWhen: null, collectionNumber: null },
        null,
        {
          orderStart: "table",
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
        },
      ],
    ] as const) {
      expect((await send(fx.app, "PUT", fx.zonePath, fx.managerCookie, input)).status).toBe(204);
      const { model } = await settingsSnapshot(fx);
      expect(model.salePolicies.zones).toEqual([
        {
          zoneId: fx.zoneId,
          ...input,
          tablePayFirst: false,
          effective: { ...effective, printTradingName: true, tablePayFirst: false },
        },
      ]);
      const [stored] = await db
        .select({
          zoneId: floorZones.id,
          orderStart: floorZones.orderStart,
          paidWhen: floorZones.paidWhen,
          collectionNumber: floorZones.collectionNumber,
        })
        .from(floorZones)
        .where(eq(floorZones.id, fx.zoneId));
      expect(stored!.orderStart).toBe(input.orderStart);
    }
    expect((await send(fx.app, "PUT", fx.zonePath, fx.managerCookie, zoneSettings)).status).toBe(
      204,
    );
    const [retained] = await db
      .select({
        zoneId: floorZones.id,
        orderStart: floorZones.orderStart,
        paidWhen: floorZones.paidWhen,
        collectionNumber: floorZones.collectionNumber,
      })
      .from(floorZones)
      .where(eq(floorZones.id, fx.zoneId));
    expect(retained!.orderStart).toBe("counter");
  });

  it.each([
    { receiptPrintMode: "auto" },
    { unexpected: true },
    { paidWhen: ["prepay"] },
    { orderStart: "table_tab" },
    { orderStart: null },
    { collectionNumber: true },
    { tablePayFirst: null },
    { tablePayFirst: "false" },
  ])("refuses invalid zone settings without writes (%j)", async (patch) => {
    const fx = await settingsFixture();
    const before = await settingsSnapshot(fx);
    const response = await send(fx.app, "PUT", fx.zonePath, fx.managerCookie, {
      ...zoneSettings,
      ...patch,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: Object.keys(patch)[0] } },
    });
    expect(await settingsSnapshot(fx)).toEqual(before);
  });

  it("refuses a disabled zone with service_zone.not_found", async () => {
    const fx = await settingsFixture();
    await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, fx.zoneId));
    const before = await settingsSnapshot(fx);
    const response = await send(fx.app, "PUT", fx.zonePath, fx.managerCookie, zoneSettings);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "service_zone.not_found" } });
    expect(await settingsSnapshot(fx)).toEqual(before);
  });

  it("keeps department phone approval rules and lets a zone return to inheritance", async () => {
    const fx = await settingsFixture();
    const save = (patch: Record<string, unknown>) =>
      send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, { ...departmentSettings, ...patch });
    const zone = { id: fx.zoneId, name: "Garden", ...zoneSettings, orderStart: "table" };
    const rules = {
      phoneOrders: false,
      orderDeviceIds: [],
      phonePayment: true,
      approveEveryOrder: true,
      approvalDishes: 12,
      approvalCents: 15500,
    };
    expect(
      (
        await save({
          ...rules,
          zones: [{ ...zone, phonePayment: false, approveEveryOrder: false }],
        })
      ).status,
    ).toBe(200);
    expect((await save({ zones: [zone] })).status).toBe(200);
    const { model } = await settingsSnapshot(fx);
    expect(model.phoneByDepartment[fx.departmentId]).toEqual(rules);
    expect(model.zones).toContainEqual(
      expect.objectContaining({ id: fx.zoneId, phonePayment: false, approveEveryOrder: false }),
    );
    const reset = await save({ zones: [{ ...zone, phonePayment: null, approveEveryOrder: null }] });
    expect(reset.status).toBe(200);
    expect((await reset.json()).zones).toContainEqual(
      expect.objectContaining({ id: fx.zoneId, phonePayment: null, approveEveryOrder: null }),
    );
  });

  it.each([{ approveEveryOrder: null }, { approvalDishes: 0 }, { approvalCents: 1.5 }])(
    "refuses invalid department approval settings (%j)",
    async (patch) => {
      const fx = await settingsFixture();
      const result = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        ...patch,
      });
      expect(result.status).toBe(400);
      expect(await result.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: Object.keys(patch)[0] } },
      });
    },
  );

  it("refuses phone settings that are not on or off, for a department and for its zones", async () => {
    const fx = await settingsFixture();
    const zone = { id: fx.zoneId, name: "Garden", ...zoneSettings };
    for (const [params, patch] of [
      [{ field: "phonePayment" }, { phonePayment: "yes" }],
      [{ field: "phoneOrders" }, { phoneOrders: "yes" }],
      [{ field: "phonePayment", zoneIndex: 0 }, { zones: [{ ...zone, phonePayment: "yes" }] }],
      [
        { field: "approveEveryOrder", zoneIndex: 0 },
        { zones: [{ ...zone, approveEveryOrder: "yes" }] },
      ],
    ] as const) {
      const body = { ...departmentSettings, ...patch };
      const result = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, body);
      expect(result.status).toBe(400);
      expect((await result.json()).error).toMatchObject({
        code: "management.request_invalid",
        params,
      });
    }
  });

  it("saves the department warning timings independently and keeps Off on a later edit", async () => {
    const fx = await settingsFixture();
    const timings = async (patch: Record<string, unknown>) => {
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        ...patch,
      });
      expect(response.status).toBe(200);
      const model = await response.json();
      return model.warningMinutesByDepartment?.[fx.departmentId];
    };
    expect(await timings({})).toEqual({ noOrderWarnMinutes: 5, quietWarnMinutes: 20 });
    expect(await timings({ noOrderWarnMinutes: null, quietWarnMinutes: 30 })).toEqual({
      noOrderWarnMinutes: null,
      quietWarnMinutes: 30,
    });
    expect(await timings({ quietWarnMinutes: 45 })).toEqual({
      noOrderWarnMinutes: null,
      quietWarnMinutes: 45,
    });
  });

  it.each([{ noOrderWarnMinutes: 20 }, { quietWarnMinutes: "20" }])(
    "refuses a timing outside its choices (%j)",
    async (patch) => {
      const fx = await settingsFixture();
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        ...patch,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: Object.keys(patch)[0] } },
      });
    },
  );

  async function needsClearingIds(fx: Awaited<ReturnType<typeof settingsFixture>>) {
    const model = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(model.status).toBe(200);
    return ((await model.json()) as { needsClearingDepartmentIds: string[] })
      .needsClearingDepartmentIds;
  }

  it("saves a department's Needs clearing switch and lists it in the model", async () => {
    const fx = await settingsFixture();
    const on = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      needsClearing: true,
    });
    expect(on.status).toBe(200);
    expect(await needsClearingIds(fx)).toEqual([fx.departmentId]);
    const off = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      needsClearing: false,
    });
    expect(off.status).toBe(200);
    expect(await needsClearingIds(fx)).toEqual([]);
  });

  it("leaves the switch as it was when the save does not name it", async () => {
    const fx = await settingsFixture();
    await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      needsClearing: true,
    });
    const saved = await send(
      fx.app,
      "PUT",
      fx.departmentPath,
      fx.managerCookie,
      departmentSettings,
    );
    expect(saved.status).toBe(200);
    expect(await needsClearingIds(fx)).toEqual([fx.departmentId]);
  });

  it("refuses a switch that is not true or false, naming it, and writes nothing", async () => {
    const fx = await settingsFixture();
    for (const needsClearing of ["true", 1, null, [true]]) {
      const before = await rawSettingsSnapshot();
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        needsClearing,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "needsClearing" } },
      });
      expect(await rawSettingsSnapshot()).toEqual(before);
    }
  });

  async function lateSendManagerIds(fx: Awaited<ReturnType<typeof settingsFixture>>) {
    const model = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(model.status).toBe(200);
    return ((await model.json()) as { lateSendManagerDepartmentIds: string[] })
      .lateSendManagerDepartmentIds;
  }

  it("saves a department's lateSendNeedsManager switch and lists it in the model", async () => {
    const fx = await settingsFixture();
    expect(await lateSendManagerIds(fx)).toEqual([]);
    const on = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      lateSendNeedsManager: true,
    });
    expect(on.status).toBe(200);
    expect(await lateSendManagerIds(fx)).toEqual([fx.departmentId]);
    const off = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      lateSendNeedsManager: false,
    });
    expect(off.status).toBe(200);
    expect(await lateSendManagerIds(fx)).toEqual([]);
  });

  it("leaves lateSendNeedsManager as it was when the save does not name it", async () => {
    const fx = await settingsFixture();
    await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      lateSendNeedsManager: true,
    });
    const saved = await send(
      fx.app,
      "PUT",
      fx.departmentPath,
      fx.managerCookie,
      departmentSettings,
    );
    expect(saved.status).toBe(200);
    expect(await lateSendManagerIds(fx)).toEqual([fx.departmentId]);
  });

  it("refuses a lateSendNeedsManager that is not true or false, naming it, and writes nothing", async () => {
    const fx = await settingsFixture();
    for (const lateSendNeedsManager of ["yes", 1, null, [true]]) {
      const before = await rawSettingsSnapshot();
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        lateSendNeedsManager,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "lateSendNeedsManager" } },
      });
      expect(await rawSettingsSnapshot()).toEqual(before);
    }
    expect(await lateSendManagerIds(fx)).toEqual([]);
  });

  async function estimatedMargins(fx: Awaited<ReturnType<typeof settingsFixture>>) {
    const model = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(model.status).toBe(200);
    return ((await model.json()) as { estimatedMarginByDepartment: Record<string, string> })
      .estimatedMarginByDepartment;
  }

  async function storedMarginBp(departmentId: string) {
    const [row] = await db
      .select({ estimatedMarginBp: departments.estimatedMarginBp })
      .from(departments)
      .where(eq(departments.id, departmentId));
    return row!.estimatedMarginBp;
  }

  it("saves a department's estimated margin as basis points and reads it back with two places", async () => {
    const fx = await settingsFixture();
    expect(await estimatedMargins(fx)).toEqual({});
    const saved = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      estimatedMargin: "30",
    });
    expect(saved.status).toBe(200);
    expect(
      ((await saved.json()) as { estimatedMarginByDepartment: Record<string, string> })
        .estimatedMarginByDepartment,
    ).toEqual({ [fx.departmentId]: "30.00" });
    expect(await storedMarginBp(fx.departmentId)).toBe(3000);
    for (const [margin, bp, shown] of [
      ["30.5", 3050, "30.50"],
      ["0", 0, "0.00"],
      ["100", 10000, "100.00"],
      ["12.34", 1234, "12.34"],
    ] as const) {
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        estimatedMargin: margin,
      });
      expect(response.status).toBe(200);
      expect(await storedMarginBp(fx.departmentId)).toBe(bp);
      expect(await estimatedMargins(fx)).toEqual({ [fx.departmentId]: shown });
    }
  });

  it("clears a department's estimated margin when the save sends null", async () => {
    const fx = await settingsFixture();
    await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      estimatedMargin: "30",
    });
    const cleared = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      estimatedMargin: null,
    });
    expect(cleared.status).toBe(200);
    expect(await storedMarginBp(fx.departmentId)).toBeNull();
    expect(await estimatedMargins(fx)).toEqual({});
  });

  it("leaves the estimated margin as it was when the save does not name it", async () => {
    const fx = await settingsFixture();
    await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      estimatedMargin: "30",
    });
    const saved = await send(
      fx.app,
      "PUT",
      fx.departmentPath,
      fx.managerCookie,
      departmentSettings,
    );
    expect(saved.status).toBe(200);
    expect(await storedMarginBp(fx.departmentId)).toBe(3000);
    expect(await estimatedMargins(fx)).toEqual({ [fx.departmentId]: "30.00" });
  });

  it("refuses an estimated margin outside 0 to 100 or not a two-place dot-decimal string, naming it, and writes nothing", async () => {
    const fx = await settingsFixture();
    for (const estimatedMargin of [
      "101",
      "100.01",
      "-1",
      "30.001",
      "abc",
      "",
      "30,5",
      " 30",
      30,
      true,
      ["30"],
    ]) {
      const before = await rawSettingsSnapshot();
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        estimatedMargin,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "estimatedMargin" } },
      });
      expect(await rawSettingsSnapshot()).toEqual(before);
    }
    expect(await storedMarginBp(fx.departmentId)).toBeNull();
  });

  it("refuses the retired course settings field without writing department settings", async () => {
    const fx = await settingsFixture();
    const courseId = await seedCourse("Mains");
    const before = await rawSettingsSnapshot();
    const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      ...departmentSettings,
      courseSettings: [{ courseId, heldUntilFired: true, reminderMinutes: 10 }],
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "courseSettings" } },
    });
    expect(await rawSettingsSnapshot()).toEqual(before);
  });

  async function seedCourse(name: string, active = true) {
    const [row] = await db
      .insert(kitchenCourses)
      .values({ name, displayOrder: 1, active })
      .returning({ id: kitchenCourses.id });
    return row!.id;
  }

  it.each(["departmentPath", "zonePath"] as const)("requires a manager for %s", async (path) => {
    const fx = await settingsFixture();
    const body = path === "departmentPath" ? departmentSettings : zoneSettings;
    expect((await send(fx.app, "PUT", fx[path], undefined, body)).status).toBe(401);
    expect((await send(fx.app, "PUT", fx[path], fx.staffCookie, body)).status).toBe(403);
  });
});

describe("venue service management routes", () => {
  it("saves directional transfer settings only for a manager", async () => {
    const fx = await fixture();
    const { source, destination } = await withTransaction(db, async (tx) => ({
      source: await createDepartment(tx, { name: "Deli" }),
      destination: await createDepartment(tx, {
        name: "Restaurant",
      }),
    }));
    const path = `/management-api/venue-service/departments/${source.id}/transfers`;
    expect((await send(fx.app, "GET", path)).status).toBe(401);
    expect(
      (
        await send(fx.app, "PUT", path, fx.staffCookie, {
          receivingProfileId: null,
          destinationDepartmentIds: [destination.id],
        })
      ).status,
    ).toBe(403);
    expect((await send(fx.app, "GET", `${path}/profiles`, fx.staffCookie)).status).toBe(403);
    const choices = await send(fx.app, "GET", `${path}/profiles`, fx.managerCookie);
    expect(choices.status).toBe(200);
    expect(await choices.json()).toEqual([]);
    const saved = await send(fx.app, "PUT", path, fx.managerCookie, {
      receivingProfileId: null,
      destinationDepartmentIds: [destination.id],
    });
    expect(saved.status).toBe(204);
    const read = await send(fx.app, "GET", path, fx.managerCookie);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      departmentId: source.id,
      receivingProfileId: null,
      destinationDepartmentIds: [destination.id],
    });
    const reverse = await send(
      fx.app,
      "GET",
      `/management-api/venue-service/departments/${destination.id}/transfers`,
      fx.managerCookie,
    );
    expect(await reverse.json()).toEqual({
      departmentId: destination.id,
      receivingProfileId: null,
      destinationDepartmentIds: [],
    });
  });

  it.each([
    [{ destinationDepartmentIds: [] }, "receivingProfileId"],
    [{ receivingProfileId: null }, "destinationDepartmentIds"],
    [{ receivingProfileId: [], destinationDepartmentIds: [] }, "receivingProfileId"],
    [{ receivingProfileId: null, destinationDepartmentIds: null }, "destinationDepartmentIds"],
    [
      { receivingProfileId: null, destinationDepartmentIds: ["invalid"] },
      "destinationDepartmentIds",
    ],
    [{ receivingProfileId: null, destinationDepartmentIds: [], surprise: true }, "surprise"],
  ])("refuses malformed transfer settings %j", async (body, field) => {
    const fx = await fixture();
    const source = await withTransaction(db, (tx) => createDepartment(tx, { name: "Deli" }));
    const path = `/management-api/venue-service/departments/${source.id}/transfers`;
    const response = await send(fx.app, "PUT", path, fx.managerCookie, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
  });

  it("department and zone answers omit retired style fields", async () => {
    const fx = await fixture();
    const created = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      { name: "Answer" },
    );
    expect(created.status).toBe(201);
    const department = await created.json();
    expect(department).not.toHaveProperty("defaultServiceMode");
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/zones/${fx.zoneId}`,
          fx.managerCookie,
          { departmentId: department.id },
        )
      ).status,
    ).toBe(204);

    const model = await (
      await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
    ).json();
    expect(
      model.departments.find((row: { id: string }) => row.id === department.id),
    ).not.toHaveProperty("defaultServiceMode");
    expect(model.zones.find((row: { id: string }) => row.id === fx.zoneId)).not.toHaveProperty(
      "serviceModeOverride",
    );
  });

  it.each(["prepay", "table_tab", "ticket_then_pay", null])(
    "refuses retired department request fields without writes (%s)",
    async (defaultServiceMode) => {
      const fx = await fixture();
      const department = await withTransaction(db, (tx) =>
        createDepartment(tx, { name: "Dining" }),
      );
      const before = await (
        await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
      ).json();
      for (const method of ["POST", "PATCH"] as const) {
        const path =
          method === "POST"
            ? "/management-api/venue-service/departments"
            : `/management-api/venue-service/departments/${department.id}`;
        const response = await send(fx.app, method, path, fx.managerCookie, {
          name: "Changed",
          tradingName: "Changed receipt",
          defaultServiceMode,
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field: "defaultServiceMode" } },
        });
        expect(
          await (
            await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
          ).json(),
        ).toEqual(before);
      }
    },
  );

  it("patches only the trading name without changing the department name or service settings", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, (tx) =>
      createDepartment(tx, {
        name: "Dining",
        tradingName: "Original receipt",
      }),
    );
    const before = await db.all(
      sql`select id as department_id, paid_when, collection_number, print_trading_name from departments where id = ${department.id}`,
    );
    const response = await send(
      fx.app,
      "PATCH",
      `/management-api/venue-service/departments/${department.id}`,
      fx.managerCookie,
      { tradingName: "New receipt" },
    );
    expect(response.status).toBe(204);
    expect(
      await db.select().from(departments).where(eq(departments.id, department.id)),
    ).toMatchObject([{ name: "Dining", tradingName: "New receipt", active: true }]);
    expect(
      await db.all(
        sql`select id as department_id, paid_when, collection_number, print_trading_name from departments where id = ${department.id}`,
      ),
    ).toEqual(before);
  });

  it.each(["table", "counter"] as const)(
    "moving a zone retains its service overrides (%s)",
    async (orderStart) => {
      const fx = await fixture();
      const [source, target] = await withTransaction(db, async (tx) => {
        const source = await createDepartment(tx, { name: "Source" });
        const target = await createDepartment(tx, { name: "Target" });
        await configureZone(tx, { zoneId: fx.zoneId, departmentId: source.id, orderStart });
        await tx.run(
          sql`update floor_zones set paid_when = 'ticket_then_pay', collection_number = 'numbered' where id = ${fx.zoneId}`,
        );
        return [source, target];
      });
      const before = await db.all(
        sql`select id as zone_id, order_start, paid_when, collection_number from floor_zones where id = ${fx.zoneId}`,
      );
      const response = await send(
        fx.app,
        "PUT",
        `/management-api/venue-service/zones/${fx.zoneId}`,
        fx.managerCookie,
        { departmentId: target!.id },
      );
      expect(response.status).toBe(204);
      expect(
        await db.all(
          sql`select id as zone_id, order_start, paid_when, collection_number from floor_zones where id = ${fx.zoneId}`,
        ),
      ).toEqual(before);
      expect(
        await db
          .select({ departmentId: floorZones.departmentId })
          .from(floorZones)
          .where(eq(floorZones.id, fx.zoneId)),
      ).toEqual([{ departmentId: target!.id }]);
      expect(source!.id).not.toBe(target!.id);
    },
  );

  it("refuses manual zone positions without changing the department", async () => {
    const fx = await settingsFixture();
    const target = await withTransaction(db, (tx) => createDepartment(tx, { name: "Counter" }));
    const active = await seedZone(db, { name: "Bench", departmentId: target.id });
    const inactive = await seedZone(db, {
      name: "Retired",
      departmentId: target.id,
      active: false,
    });
    await db.insert(diningTables).values({ label: "T1", zoneId: fx.zoneId, onFloor: true });
    const path = `/management-api/venue-service/zones/${fx.zoneId}`;
    const read = () => db.select().from(floorZones).orderBy(floorZones.id);
    const before = await read();
    for (const beforeZoneId of [active.id, null, fx.zoneId, inactive.id, randomUUID(), "abc"]) {
      const refused = await send(fx.app, "PUT", path, fx.managerCookie, {
        departmentId: target.id,
        beforeZoneId,
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "beforeZoneId" } },
      });
    }
    const foreignAnchor = await send(fx.app, "PUT", path, fx.managerCookie, {
      departmentId: fx.departmentId,
      beforeZoneId: active.id,
    });
    expect(foreignAnchor.status).toBe(400);
    expect(await foreignAnchor.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "beforeZoneId" } },
    });
    const move = { departmentId: target.id };
    expect((await send(fx.app, "PUT", path, fx.supervisorCookie, move)).status).toBe(403);
    expect(await read()).toEqual(before);
    expect((await send(fx.app, "PUT", path, fx.managerCookie, move)).status).toBe(204);
    expect(await read()).toEqual(
      before.map((row) => (row.id === fx.zoneId ? { ...row, departmentId: target.id } : row)),
    );
  });

  it.each(["prepay", "table_tab", "ticket_then_pay", null])(
    "refuses the retired zone request field without writes (%s)",
    async (serviceMode) => {
      const fx = await fixture();
      const department = await withTransaction(db, (tx) =>
        createDepartment(tx, { name: "Dining" }),
      );
      await withTransaction(db, (tx) =>
        configureZone(tx, {
          zoneId: fx.zoneId,
          departmentId: department.id,
          orderStart: "counter",
        }),
      );
      const before = await (
        await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
      ).json();
      const response = await send(
        fx.app,
        "PUT",
        `/management-api/venue-service/zones/${fx.zoneId}`,
        fx.managerCookie,
        { departmentId: department.id, serviceMode },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "serviceMode" } },
      });
      expect(
        await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
      ).toEqual(before);
    },
  );

  it("refuses the retired invoice-first style without changing departments or zones", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, (tx) => createDepartment(tx, { name: "Dining" }));
    await withTransaction(db, (tx) =>
      configureZone(tx, { zoneId: fx.zoneId, departmentId: department.id }),
    );
    const before = await (
      await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
    ).json();
    for (const [method, path, body, field] of [
      [
        "POST",
        "/management-api/venue-service/departments",
        { name: "Retired", defaultServiceMode: "invoice_first" },
        "defaultServiceMode",
      ],
      [
        "PATCH",
        `/management-api/venue-service/departments/${department.id}`,
        { name: "Retired", tradingName: "Retired", defaultServiceMode: "invoice_first" },
        "defaultServiceMode",
      ],
      [
        "PUT",
        `/management-api/venue-service/zones/${fx.zoneId}`,
        { departmentId: department.id, serviceMode: "invoice_first" },
        "serviceMode",
      ],
    ] as const) {
      const response = await send(fx.app, method, path, fx.managerCookie, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
      expect(
        await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
      ).toEqual(before);
    }
  });

  it.each(["table", "counter"])("creates a zone with its own %s service", async (orderStart) => {
    const fx = await fixture();
    const { id: departmentId } = await withTransaction(db, (tx) =>
      createDepartment(tx, { name: "Dining" }),
    );
    const response = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/zones",
      fx.managerCookie,
      { name: "Garden", departmentId, orderStart },
    );
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect(await db.select().from(floorZones).where(eq(floorZones.id, id))).toMatchObject([
      { name: "Garden", active: true, departmentId, orderStart },
    ]);
  });

  it.each([undefined, null, "department", { value: "table" }])(
    "refuses zone service %j without creating a zone",
    async (orderStart) => {
      const fx = await fixture();
      const { id: departmentId } = await withTransaction(db, (tx) =>
        createDepartment(tx, { name: "Dining" }),
      );
      const response = await send(
        fx.app,
        "POST",
        "/management-api/venue-service/zones",
        fx.managerCookie,
        { name: "Garden", departmentId, orderStart },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "orderStart" } },
      });
      expect(await db.select().from(floorZones)).toMatchObject([{ name: "Terrace" }]);
    },
  );

  it("refuses an array zone-creation body", async () => {
    const fx = await fixture();
    const response = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/zones",
      fx.managerCookie,
      [],
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });
  });

  it.each([true, false])(
    "refuses reassignment without changing zone active=%s or adding policies",
    async (active) => {
      const fx = await fixture();
      const department = await withTransaction(db, (tx) =>
        createDepartment(tx, { name: "Disabled department" }),
      );
      await withTransaction(db, async (tx) => {
        await tx
          .update(departments)
          .set({ active: false })
          .where(eq(departments.id, department.id));
        await tx.update(floorZones).set({ active }).where(eq(floorZones.id, fx.zoneId));
      });
      const original = await db
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, fx.zoneId));
      const before = await rawSettingsSnapshot();
      const response = await send(
        fx.app,
        "PUT",
        `/management-api/venue-service/zones/${fx.zoneId}`,
        fx.managerCookie,
        { departmentId: department.id },
      );
      expect(response.status).toBe(active ? 400 : 404);
      expect(await response.json()).toMatchObject({
        error: active
          ? { code: "department.not_found", params: { departmentId: department.id } }
          : { code: "service_zone.not_found", params: { zoneId: fx.zoneId } },
      });
      expect(await rawSettingsSnapshot()).toEqual(before);
      const policies = await db
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, fx.zoneId));
      expect(policies).toEqual(original);
      expect(
        await db
          .select({ active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, fx.zoneId)),
      ).toEqual([{ active }]);
    },
  );

  it("refuses a missing department without retaining a floor zone", async () => {
    const fx = await fixture();
    const response = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/zones",
      fx.managerCookie,
      { name: "Orphan garden", orderStart: "table", departmentId: crypto.randomUUID() },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "department.not_found" } });
    expect(await db.select().from(floorZones).where(eq(floorZones.name, "Orphan garden"))).toEqual(
      [],
    );
  });

  it("refuses a blank zone name at the write boundary", async () => {
    const fx = await fixture();
    const department = (await (
      await send(fx.app, "POST", "/management-api/venue-service/departments", fx.managerCookie, {
        name: "Garden service",
      })
    ).json()) as { id: string };
    const response = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/zones",
      fx.managerCookie,
      { name: "   ", orderStart: "table", departmentId: department.id },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });
  });

  it("reports a duplicate zone name and leaves its department assignment unchanged", async () => {
    const fx = await fixture();
    const department = (await (
      await send(fx.app, "POST", "/management-api/venue-service/departments", fx.managerCookie, {
        name: "Garden service",
      })
    ).json()) as { id: string };
    const original = await db.select().from(floorZones).where(eq(floorZones.id, fx.zoneId));
    const response = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/zones",
      fx.managerCookie,
      { name: "Terrace", orderStart: "table", departmentId: department.id },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "zone.name_taken" } });
    expect(await db.select().from(floorZones).where(eq(floorZones.id, fx.zoneId))).toEqual(
      original,
    );
  });

  it("rolls back the floor zone when its department assignment fails", async () => {
    const fx = await fixture();
    const department = (await (
      await send(fx.app, "POST", "/management-api/venue-service/departments", fx.managerCookie, {
        name: "Garden service",
      })
    ).json()) as { id: string };
    await db.execute(sql`
      create trigger refuse_garden_assignment before insert on floor_zones
      when new.name = 'Rollback garden'
      begin select raise(abort, 'assignment refused'); end
    `);
    try {
      const response = await send(
        fx.app,
        "POST",
        "/management-api/venue-service/zones",
        fx.managerCookie,
        { name: "Rollback garden", orderStart: "table", departmentId: department.id },
      );
      expect(response.status).toBe(500);
      expect(
        await db.select().from(floorZones).where(eq(floorZones.name, "Rollback garden")),
      ).toEqual([]);
    } finally {
      await db.execute(sql`drop trigger refuse_garden_assignment`);
    }
  });

  it("previews department delete with all physical tables and zone names", async () => {
    const fx = await fixture();
    const department = (await (
      await send(fx.app, "POST", "/management-api/venue-service/departments", fx.managerCookie, {
        name: "Restaurant",
      })
    ).json()) as { id: string };
    const secondZone = await seedZone(db, {
      name: "Dining room",
    });
    await withTransaction(db, async (tx) => {
      await configureZone(tx, {
        zoneId: fx.zoneId,
        departmentId: department.id,
      });
      await configureZone(tx, {
        zoneId: secondZone!.id,
        departmentId: department.id,
      });
      const tables = await tx
        .insert(diningTables)
        .values([
          { label: "T1", zoneId: fx.zoneId },
          { label: "T2", zoneId: fx.zoneId },
          { label: "D1", zoneId: secondZone!.id },
          { label: "D2", zoneId: secondZone!.id },
        ])
        .returning();
      for (const table of tables.filter((table) => table.label !== "T2"))
        await tx.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, table.id));
    });

    const response = await send(
      fx.app,
      "GET",
      `/management-api/venue-service/departments/${department.id}/delete-impact`,
      fx.managerCookie,
    );
    expect(response.status).toBe(200);
    const physical = await db.select().from(diningTables).orderBy(diningTables.label);
    expect(await response.json()).toEqual({
      target: { id: department.id, name: "Restaurant" },
      refusals: [
        { code: "department.last_active", params: { departmentId: department.id }, targets: [] },
      ],
      ends: [],
      removes: [
        {
          key: "tables",
          count: 4,
          targets: ["D1", "D2", "T1", "T2"].map((name) => ({
            id: physical.find((table) => table.label === name)!.id,
            name,
          })),
        },
        {
          key: "zones",
          count: 2,
          targets: [
            { id: secondZone!.id, name: "Dining room" },
            { id: fx.zoneId, name: "Terrace" },
          ],
        },
      ],
    });
  });

  it("retires the module zone removal preview without changing its tables", async () => {
    const fx = await fixture();
    const tables = await db
      .insert(diningTables)
      .values([
        { label: "T1", zoneId: fx.zoneId, onFloor: true },
        { label: "T2", zoneId: fx.zoneId },
      ])
      .returning();
    for (const table of tables.filter((table) => table.label !== "T2"))
      await db.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, table.id));
    const response = await send(
      fx.app,
      "GET",
      `/management-api/venue-service/zones/${fx.zoneId}/removal-impact`,
      fx.managerCookie,
    );
    expect(response.status).toBe(404);
    expect(await db.select().from(diningTables)).toEqual(tables);
    const [otherVenue] = await db
      .insert(floorZones)
      .values({
        orderStart: "table",
        name: "Other terrace",
        departmentId: (await db.select().from(departments))[0]!.id,
      })
      .returning({ zoneId: floorZones.id });
    expect(
      (
        await send(
          fx.app,
          "GET",
          `/management-api/venue-service/zones/${otherVenue!.zoneId}/removal-impact`,
          fx.managerCookie,
        )
      ).status,
    ).toBe(404);
  });

  it("reads inherited sale policy and edits one field with a clearable zone override", async () => {
    const fx = await fixture();
    const created = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      {
        name: "Restaurant",
        tradingName: "Dining Room",
      },
    );
    expect(created.status).toBe(201);
    const department = (await created.json()) as { id: string };
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/zones/${fx.zoneId}`,
          fx.managerCookie,
          {
            departmentId: department.id,
          },
        )
      ).status,
    ).toBe(204);

    const departmentPath = `/management-api/venue-service/departments/${department.id}/sale-policy/collectionNumber`;
    const zonePath = `/management-api/venue-service/zones/${fx.zoneId}/sale-policy/paidWhen`;
    expect(
      (await send(fx.app, "PATCH", departmentPath, fx.managerCookie, { value: "numbered" })).status,
    ).toBe(204);
    expect(
      (await send(fx.app, "PATCH", zonePath, fx.managerCookie, { value: "ticket_then_pay" }))
        .status,
    ).toBe(204);
    const read = async () =>
      (
        (await (
          await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
        ).json()) as {
          salePolicies: {
            departments: { departmentId: string; collectionNumber: string }[];
            zones: {
              zoneId: string;
              paidWhen: string | null;
              effective: { paidWhen: string };
            }[];
          };
        }
      ).salePolicies;
    expect(await read()).toMatchObject({
      departments: [{ departmentId: department.id, collectionNumber: "numbered" }],
      zones: [
        {
          zoneId: fx.zoneId,
          paidWhen: "ticket_then_pay",
          effective: { paidWhen: "ticket_then_pay" },
        },
      ],
    });
    expect((await send(fx.app, "PATCH", zonePath, fx.managerCookie, { value: null })).status).toBe(
      204,
    );
    expect((await read()).zones[0]).toMatchObject({
      paidWhen: null,
      effective: { paidWhen: "prepay" },
    });
  });

  it("says whether the venue's region charges a different VAT rate on food taken away", async () => {
    const fx = await fixture();
    const read = async () =>
      (
        (await (
          await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
        ).json()) as { takeawayVat: boolean }
      ).takeawayVat;
    expect(await read()).toBe(true);
    await db.execute(sql`update taxpayer set country = 'GB'`);
    await withTransaction(db, (tx) => saveVenueFields(tx, { fiscalTerritory: "GB-vat" }, null));
    expect(await read()).toBe(false);
  });

  it("persists department and zone collection settings and the department receipt-heading switch", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, async (tx) => {
      const row = await createDepartment(tx, { name: "Restaurant" });
      await configureZone(tx, { zoneId: fx.zoneId, departmentId: row.id });
      return row;
    });
    const departmentPath = `/management-api/venue-service/departments/${department.id}/sale-policy`;
    const zonePath = `/management-api/venue-service/zones/${fx.zoneId}/sale-policy`;
    for (const [path, value] of [
      [`${departmentPath}/collectionNumber`, "numbered"],
      [`${zonePath}/collectionNumber`, "none"],
      [`${departmentPath}/printTradingName`, false],
    ] as const) {
      expect((await send(fx.app, "PATCH", path, fx.managerCookie, { value })).status).toBe(204);
    }
    const read = async () =>
      (await (
        await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
      ).json()) as { salePolicies: { departments: unknown[]; zones: unknown[] } };
    expect((await read()).salePolicies).toMatchObject({
      departments: [
        { departmentId: department.id, collectionNumber: "numbered", printTradingName: false },
      ],
      zones: [
        {
          zoneId: fx.zoneId,
          collectionNumber: "none",
          effective: { collectionNumber: "none", printTradingName: false },
        },
      ],
    });
    expect(
      (
        await send(fx.app, "PATCH", `${zonePath}/collectionNumber`, fx.managerCookie, {
          value: null,
        })
      ).status,
    ).toBe(204);
    expect((await read()).salePolicies.zones[0]).toMatchObject({
      collectionNumber: null,
      effective: { collectionNumber: "numbered" },
    });
    for (const field of ["collectionNumber", "printTradingName"] as const) {
      const response = await send(fx.app, "PATCH", `${departmentPath}/${field}`, fx.managerCookie, {
        value: "bad",
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
  });

  it("refuses invalid policy values and unauthorized writes", async () => {
    const fx = await fixture();
    const created = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      {
        name: "Restaurant",
        tradingName: "Restaurant",
      },
    );
    const department = (await created.json()) as { id: string };
    const path = `/management-api/venue-service/departments/${department.id}/sale-policy/paidWhen`;
    for (const value of [null, 1, "invoice_first", "bad"]) {
      const response = await send(fx.app, "PATCH", path, fx.managerCookie, { value });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "paidWhen" } },
      });
    }
    const unknown = await send(
      fx.app,
      "PATCH",
      `/management-api/venue-service/departments/${department.id}/sale-policy/unknown`,
      fx.managerCookie,
      { value: true },
    );
    expect(unknown.status).toBe(400);
    expect(
      (await send(fx.app, "PATCH", path, fx.staffCookie, { value: "ticket_then_pay" })).status,
    ).toBe(403);
  });

  it("accepts service changes only for zones and refuses unknown values", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, async (tx) => {
      const row = await createDepartment(tx, { name: "Start route" });
      await configureZone(tx, { zoneId: fx.zoneId, departmentId: row.id });
      return row;
    });
    const departmentPath = `/management-api/venue-service/departments/${department.id}/sale-policy/orderStart`;
    const zonePath = `/management-api/venue-service/zones/${fx.zoneId}/sale-policy/orderStart`;
    expect(
      (await send(fx.app, "PATCH", departmentPath, fx.managerCookie, { value: "table" })).status,
    ).toBe(400);
    expect(
      (await send(fx.app, "PATCH", zonePath, fx.managerCookie, { value: "counter" })).status,
    ).toBe(204);
    for (const path of [departmentPath, zonePath]) {
      const bad = await send(fx.app, "PATCH", path, fx.managerCookie, { value: "tab" });
      expect(bad.status).toBe(400);
      expect(await bad.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "orderStart" } },
      });
    }
    expect(db.all(sql`select order_start from floor_zones where id=${fx.zoneId}`)).toEqual([
      { order_start: "counter" },
    ]);
    expect((await send(fx.app, "PATCH", zonePath, fx.managerCookie, { value: null })).status).toBe(
      400,
    );
    expect(db.all(sql`select order_start from floor_zones where id=${fx.zoneId}`)).toEqual([
      { order_start: "counter" },
    ]);
  });

  it.each(["department", "zone"] as const)(
    "refuses retired %s receipt policy writes without changing rows",
    async (kind) => {
      const fx = await fixture();
      const department = await withTransaction(db, async (tx) => {
        const row = await createDepartment(tx, {
          name: "Receipt boundary",
        });
        await configureZone(tx, {
          zoneId: fx.zoneId,
          departmentId: row.id,
        });
        return row;
      });
      const path =
        kind === "department"
          ? `/management-api/venue-service/departments/${department.id}/sale-policy/receiptPrintMode`
          : `/management-api/venue-service/zones/${fx.zoneId}/sale-policy/receiptPrintMode`;
      const rows = () =>
        db.all(
          kind === "department"
            ? sql`select id as department_id, paid_when, collection_number, print_trading_name from departments where id = ${department.id}`
            : sql`select id as zone_id, order_start, paid_when, collection_number from floor_zones where id = ${fx.zoneId}`,
        );
      const before = rows();
      for (const value of ["auto", "on_request", null]) {
        const response = await send(fx.app, "PATCH", path, fx.managerCookie, { value });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "receiptPrintMode" } },
        });
        expect(rows()).toEqual(before);
      }
    },
  );

  it("refuses an unknown zone policy field without clearing the payment override", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, async (tx) => {
      const row = await createDepartment(tx, {
        name: "Restaurant",
      });
      await configureZone(tx, {
        zoneId: fx.zoneId,
        departmentId: row.id,
      });
      return row;
    });
    expect(department.id).toBeTruthy();
    const base = `/management-api/venue-service/zones/${fx.zoneId}/sale-policy`;
    expect(
      (
        await send(fx.app, "PATCH", `${base}/paidWhen`, fx.managerCookie, {
          value: "ticket_then_pay",
        })
      ).status,
    ).toBe(204);
    const unknown = await send(fx.app, "PATCH", `${base}/nonsense`, fx.managerCookie, {
      value: null,
    });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "nonsense" } },
    });
    const saved = await db.execute<{ paid_when: string }>(sql`
      select paid_when from floor_zones where id = ${fx.zoneId}`);
    expect(saved.rows).toEqual([{ paid_when: "ticket_then_pay" }]);
  });

  it("serves no interval-list hours writes and no department hours in the venue read", async () => {
    const fx = await fixture();
    const department = (await (
      await send(fx.app, "POST", "/management-api/venue-service/departments", fx.managerCookie, {
        name: "Restaurant",
      })
    ).json()) as { id: string };
    const hours = [{ weekday: 5, opensAt: "19:00", closesAt: "21:00" }];
    for (const path of [
      `/management-api/venue-service/stations/${fx.stationId}/hours`,
      `/management-api/venue-service/departments/${department.id}/hours`,
    ])
      expect((await send(fx.app, "PUT", path, fx.managerCookie, { hours })).status).toBe(404);
    const listed = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(listed.status).toBe(200);
    expect(Object.keys((await listed.json()) as object)).not.toContain("hours");
  });

  it("the retired station fallback route answers 404 without changing routing", async () => {
    const fx = await fixture();
    const path = `/management-api/venue-service/stations/${fx.stationId}/fallback`;
    const [another] = await db
      .insert(kitchenStations)
      .values({ name: "Second bar" })
      .returning({ id: kitchenStations.id });
    const readRouting = async () => {
      const response = await send(
        fx.app,
        "GET",
        "/management-api/venue-service/routing",
        fx.managerCookie,
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    const before = await readRouting();
    for (const body of [
      { fallbackStationId: another!.id },
      { fallbackStationId: null },
      { fallbackStationId: fx.stationId },
      { fallbackStationId: randomUUID() },
      { fallbackStationId: "invalid" },
      {},
    ]) {
      expect((await send(fx.app, "PUT", path, fx.managerCookie, body)).status).toBe(404);
      expect(await readRouting()).toEqual(before);
    }
    for (const id of [randomUUID(), "invalid"]) {
      expect(
        (
          await send(
            fx.app,
            "PUT",
            `/management-api/venue-service/stations/${id}/fallback`,
            fx.managerCookie,
            { fallbackStationId: another!.id },
          )
        ).status,
      ).toBe(404);
      expect(await readRouting()).toEqual(before);
    }
  });

  it("the retired dashboard station today route answers 404 without changing its state", async () => {
    const fx = await fixture();
    const path = `/management-api/venue-service/stations/${fx.stationId}/today`;
    const read = async () =>
      (await send(fx.app, "GET", "/management-api/venue-service/routing", fx.managerCookie)).json();
    const before = await read();
    for (const state of ["closed", "open", null, "unknown", undefined]) {
      expect(
        (await send(fx.app, "PUT", path, fx.managerCookie, state === undefined ? {} : { state }))
          .status,
      ).toBe(404);
    }
    expect(await read()).toEqual(before);
  });
  it("edits a department in place", async () => {
    const fx = await fixture();
    const created = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      {
        name: "Restaurant",
      },
    );
    const department = (await created.json()) as { id: string };
    const departmentInput = {
      name: "Deli",
      tradingName: "Deli counter",
    };
    expect(
      (
        await send(
          fx.app,
          "PATCH",
          `/management-api/venue-service/departments/${department.id}`,
          fx.managerCookie,
          departmentInput,
        )
      ).status,
    ).toBe(204);
    const listed = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(await listed.json()).toMatchObject({
      departments: [{ id: department.id, ...departmentInput, active: true }],
    });
  });

  it("checks edit permissions and rejects malformed fields without changing rows", async () => {
    const fx = await fixture();
    const department = (await (
      await send(fx.app, "POST", "/management-api/venue-service/departments", fx.managerCookie, {
        name: "Restaurant",
      })
    ).json()) as { id: string };
    const paths = [
      {
        method: "PATCH" as const,
        path: `/management-api/venue-service/departments/${department.id}`,
        body: { name: "Deli", tradingName: "Deli" },
      },
    ];
    for (const { method, path, body } of paths) {
      expect((await send(fx.app, method, path, undefined, body)).status).toBe(401);
      expect((await send(fx.app, method, path, fx.staffCookie, body)).status).toBe(403);
      expect((await send(fx.app, method, path, fx.managerCookie, {})).status).toBe(400);
      expect(
        (await send(fx.app, method, path.replace(/[^/]+$/, "bad-id"), fx.managerCookie, body))
          .status,
      ).toBe(400);
    }
    for (const body of [
      { name: "", tradingName: "Deli", defaultServiceMode: "prepay" },
      { name: "Deli", tradingName: "", defaultServiceMode: "prepay" },
      { name: "Deli", tradingName: "Deli", defaultServiceMode: "wrong" },
    ])
      expect((await send(fx.app, "PATCH", paths[0]!.path, fx.managerCookie, body)).status).toBe(
        400,
      );
    expect(
      await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
    ).toMatchObject({
      departments: [{ id: department.id, name: "Restaurant" }],
    });
  });

  describe("a department's active field on the edit route", () => {
    async function twoDepartments(fx: Fixture) {
      const ids: string[] = [];
      for (const name of ["Restaurant", "Events"]) {
        const created = await send(
          fx.app,
          "POST",
          "/management-api/venue-service/departments",
          fx.managerCookie,
          { name },
        );
        ids.push(((await created.json()) as { id: string }).id);
      }
      return ids as [string, string];
    }
    async function listed(fx: Fixture) {
      return (
        (await (
          await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
        ).json()) as {
          departments: { id: string; name: string; active: boolean }[];
          zones: { id: string; active?: boolean }[];
        }
      ).departments;
    }

    it("delete is permanent and leaves the surviving department and retained zone names intact", async () => {
      const fx = await fixture();
      const [restaurant, events] = await twoDepartments(fx);
      await withTransaction(db, (tx) =>
        configureZone(tx, { zoneId: fx.zoneId, departmentId: restaurant }),
      );
      const path = `/management-api/venue-service/departments/${restaurant}`;
      expect((await send(fx.app, "DELETE", path, fx.managerCookie)).status).toBe(200);
      expect(await listed(fx)).toEqual([
        expect.objectContaining({ id: events, name: "Events", active: true }),
      ]);
      expect(
        await db
          .select({ active: floorZones.active, name: floorZones.name })
          .from(floorZones)
          .where(eq(floorZones.id, fx.zoneId)),
      ).toEqual([{ active: false, name: "Terrace" }]);
      const response = await send(fx.app, "PATCH", path, fx.managerCookie, { name: "Reborn" });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "department.not_found" } });
      expect(
        await db
          .select({ active: departments.active, name: departments.name })
          .from(departments)
          .where(eq(departments.id, restaurant)),
      ).toEqual([{ active: false, name: "Restaurant" }]);
    });

    it("rejects an edit mixed with active without changing the name", async () => {
      const fx = await fixture();
      const [restaurant] = await twoDepartments(fx);
      const path = `/management-api/venue-service/departments/${restaurant}`;
      const before = await listed(fx);
      const response = await send(fx.app, "PATCH", path, fx.managerCookie, {
        name: "Dining",
        tradingName: "Dining room",
        active: true,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "active" } },
      });
      expect(await listed(fx)).toEqual(before);
    });

    it("refuses to delete the last active department with department.last_active", async () => {
      const fx = await fixture();
      const [restaurant, events] = await twoDepartments(fx);
      await send(
        fx.app,
        "DELETE",
        `/management-api/venue-service/departments/${events}`,
        fx.managerCookie,
      );
      const refused = await send(
        fx.app,
        "DELETE",
        `/management-api/venue-service/departments/${restaurant}`,
        fx.managerCookie,
      );
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        error: { code: "department.last_active", params: { departmentId: restaurant } },
      });
      expect(await listed(fx)).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: restaurant, active: true })]),
      );
    });

    it("refuses an explicit null or a non-boolean active, and changes nothing", async () => {
      const fx = await fixture();
      const [restaurant] = await twoDepartments(fx);
      const path = `/management-api/venue-service/departments/${restaurant}`;
      for (const active of [true, false, null, "false", 0, []]) {
        const refused = await send(fx.app, "PATCH", path, fx.managerCookie, { active });
        expect(refused.status, String(active)).toBe(400);
        expect(await refused.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field: "active" } },
        });
      }
      expect(await listed(fx)).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: restaurant, active: true })]),
      );
    });

    it("refuses a rename from a staff session", async () => {
      const fx = await fixture();
      const [restaurant] = await twoDepartments(fx);
      const path = `/management-api/venue-service/departments/${restaurant}`;
      const refused = await send(fx.app, "PATCH", path, fx.staffCookie, { name: "Changed" });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    });
  });

  it("omits a deleted configured zone from management and new-order choices", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, (tx) =>
      createDepartment(tx, {
        name: "Restaurant",
      }),
    );
    await withTransaction(db, (tx) =>
      configureZone(tx, {
        zoneId: fx.zoneId,
        departmentId: department.id,
      }),
    );
    await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, fx.zoneId));

    const response = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(response.status).toBe(200);
    expect(
      ((await response.json()) as { zones: { id: string; active: boolean }[] }).zones,
    ).not.toContainEqual(expect.objectContaining({ id: fx.zoneId }));
    expect(await withTransaction(db, (tx) => listServiceZones(tx))).not.toContainEqual(
      expect.objectContaining({ id: fx.zoneId }),
    );
  });

  it("lists only the venue's live departments and zones for a manager", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, (tx) =>
      createDepartment(tx, { name: "Restaurant" }),
    );
    await withTransaction(db, (tx) =>
      configureZone(tx, { zoneId: fx.zoneId, departmentId: department.id }),
    );
    await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, fx.zoneId));
    const path = "/management-api/venue-service/departments-and-zones";

    expect((await send(fx.app, "GET", path)).status).toBe(401);
    expect((await send(fx.app, "GET", path, fx.staffCookie)).status).toBe(403);
    const response = await send(fx.app, "GET", path, fx.managerCookie);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, { id: string; active?: boolean }[]>;
    const whole = (await (
      await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
    ).json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["departments", "zones"]);
    expect(body.departments).toEqual(whole.departments);
    expect(body.zones).toEqual(whole.zones);
    expect(body.zones).not.toContainEqual(expect.objectContaining({ id: fx.zoneId }));
  });

  it("marks every listed zone active, which the device profile form filters on", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, (tx) => createDepartment(tx, { name: "Deli" }));
    await withTransaction(db, (tx) =>
      configureZone(tx, { zoneId: fx.zoneId, departmentId: department.id }),
    );
    for (const path of [
      "/management-api/venue-service/departments-and-zones",
      "/management-api/venue-service",
    ]) {
      const response = await send(fx.app, "GET", path, fx.managerCookie);
      expect(response.status).toBe(200);
      const { zones } = (await response.json()) as { zones: { id: string; active?: boolean }[] };
      expect(zones).toContainEqual(
        expect.objectContaining({ id: fx.zoneId, departmentId: department.id }),
      );
      for (const zone of zones) expect(zone, path).toMatchObject({ active: true });
    }
  });

  it("configures a department and its menus", async () => {
    const fx = await fixture();
    const created = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      {
        name: "Restaurant",
        tradingName: "Dining room",
      },
    );
    expect(created.status).toBe(201);
    const department = (await created.json()) as { id: string };
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/zones/${fx.zoneId}`,
          fx.managerCookie,
          { departmentId: department.id },
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await send(
          fx.app,
          "PATCH",
          `/management-api/venue-service/zones/${fx.zoneId}/sale-policy/orderStart`,
          fx.managerCookie,
          { value: "counter" },
        )
      ).status,
    ).toBe(204);

    expect(
      (
        await send(
          fx.app,
          "POST",
          `/management-api/venue-service/departments/${department.id}/menu-periods`,
          fx.managerCookie,
          { name: "Open", menuId: fx.menuId, staffMenuIds: [] },
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/departments/${department.id}/all-day-menu`,
          fx.managerCookie,
          { menuId: fx.menuId },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/zones/${fx.zoneId}/menus/${fx.menuId}`,
          fx.managerCookie,
          { makeDefault: true },
        )
      ).status,
    ).toBe(404);

    const listed = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
    expect(listed.status).toBe(200);
    const body = await listed.json();
    expect(body).not.toHaveProperty("zoneMenus");
    expect(body).toMatchObject({
      departments: [
        {
          id: department.id,
          name: "Restaurant",
          tradingName: "Dining room",
        },
      ],
      zones: [
        {
          id: fx.zoneId,
          departmentId: department.id,
          serviceMode: "prepay",
        },
      ],
      readiness: [
        {
          code: "department.no_periods",
          departmentId: department.id,
          departmentName: "Restaurant",
        },
        { code: "zone.menu_unpublished", zoneId: fx.zoneId, zoneName: "Terrace" },
      ],
    });
    const blocked = await send(
      fx.app,
      "DELETE",
      `/management-api/venue-service/departments/${department.id}`,
      fx.managerCookie,
    );
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      error: { code: "department.last_active", params: { departmentId: department.id } },
    });

    const spare = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      { name: "Events" },
    );
    const spareDepartment = (await spare.json()) as { id: string };
    expect(
      (
        await send(
          fx.app,
          "DELETE",
          `/management-api/venue-service/departments/${spareDepartment.id}`,
          fx.managerCookie,
        )
      ).status,
    ).toBe(200);
  });

  it("accepts inherited service mode", async () => {
    const fx = await fixture();
    const created = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      { name: "Deli" },
    );
    const department = (await created.json()) as { id: string };
    expect(
      (
        await send(
          fx.app,
          "PUT",
          `/management-api/venue-service/zones/${fx.zoneId}`,
          fx.managerCookie,
          { departmentId: department.id },
        )
      ).status,
    ).toBe(204);
  });

  it("requires a manager and screens malformed resource ids", async () => {
    const fx = await fixture();
    expect((await send(fx.app, "GET", "/management-api/venue-service")).status).toBe(401);
    expect(
      (await send(fx.app, "GET", "/management-api/venue-service", fx.staffCookie)).status,
    ).toBe(403);
    expect(
      (
        await send(
          fx.app,
          "PUT",
          "/management-api/venue-service/zones/not-a-uuid",
          fx.managerCookie,
          { departmentId: crypto.randomUUID() },
        )
      ).status,
    ).toBe(400);
  });
});

describe("the venue's service settings", () => {
  it("no longer serves the venue's switch for changes after sending", async () => {
    const fx = await fixture();
    const SETTINGS = "/management-api/venue-service/settings";
    expect((await send(fx.app, "GET", SETTINGS, fx.managerCookie)).status).toBe(404);
    expect(
      (await send(fx.app, "PUT", SETTINGS, fx.managerCookie, { editSentLines: false })).status,
    ).toBe(404);
    expect(
      await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
    ).not.toHaveProperty("settings");
  });
});

describe("the venue's printing settings", () => {
  it("no longer serves the venue's printing settings", async () => {
    const fx = await fixture();
    for (const [path, body] of [
      ["kitchen-ticket-grouping", { kitchenTicketGrouping: "separate" }],
      ["print-held-work", { printHeldWork: true }],
      ["print-moved-slips", { printMovedSlips: false }],
    ] as const) {
      expect(
        (
          await send(
            fx.app,
            "PUT",
            `/management-api/venue-service/settings/${path}`,
            fx.managerCookie,
            body,
          )
        ).status,
      ).toBe(404);
    }
    const model = await (
      await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
    ).json();
    const routing = await (
      await send(fx.app, "GET", "/management-api/venue-service/routing", fx.managerCookie)
    ).json();
    for (const key of ["kitchenTicketGrouping", "printHeldWork", "printMovedSlips"]) {
      expect(model).not.toHaveProperty(key);
    }
    expect(routing).not.toHaveProperty("printMovedSlips");
  });
});

describe("the venue-wide clearing switch", () => {
  it("is no longer served", async () => {
    const fx = await fixture();
    expect(
      await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
    ).not.toHaveProperty("clearingWorkflow");
    expect(
      (
        await send(
          fx.app,
          "PUT",
          "/management-api/venue-service/settings/clearing-workflow",
          fx.managerCookie,
          { clearingWorkflow: true },
        )
      ).status,
    ).toBe(404);
  });
});

describe("the venue-wide reminder", () => {
  it("is gone from the model, and its save route answers 404", async () => {
    const fx = await fixture();
    expect(
      await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
    ).not.toHaveProperty("releaseReminderMinutes");
    expect(
      (
        await send(
          fx.app,
          "PUT",
          "/management-api/venue-service/settings/release-reminder-minutes",
          fx.managerCookie,
          { releaseReminderMinutes: 15 },
        )
      ).status,
    ).toBe(404);
  });
});

describe("routing cell route", () => {
  const base = "/management-api/venue-service/routing";
  const noPrep = { kind: "no_preparation" } as const;
  const categoryCell = (categoryId: string, zoneId: string | null = null) => ({
    row: { kind: "category", categoryId },
    zoneId,
  });

  async function cellsOf(fx: Fixture): Promise<unknown[]> {
    const response = await send(fx.app, "GET", base, fx.managerCookie);
    expect(response.status).toBe(200);
    return ((await response.json()) as { cells: unknown[] }).cells;
  }

  async function servedZone(fx: Fixture): Promise<void> {
    await withTransaction(db, async (tx) => {
      const department = await createDepartment(tx, { name: "Dining" });
      await configureZone(tx, { zoneId: fx.zoneId, departmentId: department.id });
    });
  }

  async function lager(fx: Fixture): Promise<string> {
    return (
      await withTransaction(db, (tx) =>
        createProduct(tx, {
          name: "Lager",
          categoryId: fx.categoryId,
          pricingUnit: "each",
          unitPrice: "3.00",
        }),
      )
    ).id;
  }

  it("sets a category Every zone cell to No preparation and the model GET shows it", async () => {
    const fx = await fixture();
    const response = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
      address: { row: { kind: "category", categoryId: fx.categoryId }, zoneId: null },
      target: { kind: "no_preparation" },
    });
    expect(response.status).toBe(204);
    expect(await cellsOf(fx)).toEqual([
      { row: { kind: "category", categoryId: fx.categoryId }, zoneId: null, target: noPrep },
    ]);
  });

  it("clears on explicit target:null; refuses a missing target with field target", async () => {
    const fx = await fixture();
    const address = categoryCell(fx.categoryId);
    expect(
      (await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, { address, target: noPrep }))
        .status,
    ).toBe(204);
    const missing = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, { address });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "target" } },
    });
    expect(await cellsOf(fx)).toEqual([{ ...address, target: noPrep }]);
    expect(
      (await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, { address, target: null }))
        .status,
    ).toBe(204);
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("refuses All × Every zone for set and clear", async () => {
    const fx = await fixture();
    await servedZone(fx);
    const allEvery = { row: { kind: "all" }, zoneId: null };
    for (const [path, body] of [
      [`${base}/cell`, { address: allEvery, target: noPrep }],
      [`${base}/cell`, { address: allEvery, target: null }],
      [`${base}/preview`, { kind: "cell", address: allEvery, target: noPrep }],
      [`${base}/preview`, { kind: "cell", address: allEvery, target: null }],
    ] as const) {
      const response = await send(
        fx.app,
        path.endsWith("cell") ? "PUT" : "POST",
        path,
        fx.managerCookie,
        body,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "address" } },
      });
    }
    expect(await cellsOf(fx)).toEqual([]);
    const allTerrace = { row: { kind: "all" }, zoneId: fx.zoneId };
    expect(
      (
        await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
          address: allTerrace,
          target: noPrep,
        })
      ).status,
    ).toBe(204);
    expect(await cellsOf(fx)).toEqual([{ ...allTerrace, target: noPrep }]);
  });

  it("refuses a malformed address, an unknown subject (route.subject_not_found) and an inactive zone/station (route.station_inactive, the zone code)", async () => {
    const fx = await fixture();
    await servedZone(fx);
    const category = { kind: "category", categoryId: fx.categoryId };
    for (const address of [
      undefined,
      null,
      [],
      "category",
      { row: category },
      { zoneId: null },
      { row: category, zoneId: null, extra: true },
      { row: null, zoneId: null },
      { row: { kind: "zone", zoneId: fx.zoneId }, zoneId: null },
      { row: { kind: "category" }, zoneId: null },
      { row: { kind: "category", categoryId: "bad-id" }, zoneId: null },
      { row: { kind: "category", categoryId: fx.categoryId, productId: null }, zoneId: null },
      { row: { kind: "product", categoryId: fx.categoryId }, zoneId: null },
      { row: { kind: "all", categoryId: fx.categoryId }, zoneId: fx.zoneId },
      { row: category, zoneId: "terrace" },
      { row: category, zoneId: [] },
    ]) {
      const response = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
        address,
        target: noPrep,
      });
      expect(response.status, JSON.stringify(address)).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "address" } },
      });
    }
    const extra = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
      address: categoryCell(fx.categoryId),
      target: noPrep,
      position: 0,
    });
    expect(extra.status).toBe(400);
    expect(await extra.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "position" } },
    });
    const [offStation] = await db
      .insert(kitchenStations)
      .values({ name: "Off", active: false })
      .returning({ id: kitchenStations.id });
    for (const [address, target, status, error] of [
      [
        { row: { kind: "category", categoryId: crypto.randomUUID() }, zoneId: null },
        noPrep,
        400,
        { code: "route.subject_not_found", params: { subject: "category" } },
      ],
      [
        { row: { kind: "product", productId: crypto.randomUUID() }, zoneId: null },
        noPrep,
        400,
        { code: "route.subject_not_found", params: { subject: "product" } },
      ],
      [
        categoryCell(fx.categoryId),
        { kind: "station", stationId: offStation!.id },
        400,
        { code: "route.station_inactive" },
      ],
    ] as const) {
      const response = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
        address,
        target,
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error });
    }
    await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, fx.zoneId));
    const inactiveZone = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
      address: categoryCell(fx.categoryId, fx.zoneId),
      target: noPrep,
    });
    expect(inactiveZone.status).toBe(400);
    expect(await inactiveZone.json()).toMatchObject({ error: { code: "service_zone.not_found" } });
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("refuses a preview with a key it does not read, or a malformed address", async () => {
    const fx = await fixture();
    await servedZone(fx);
    const extra = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
      kind: "cell",
      address: categoryCell(fx.categoryId),
      target: noPrep,
      position: 0,
    });
    expect(extra.status).toBe(400);
    expect(await extra.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "position" } },
    });
    for (const address of [
      { row: { kind: "category", categoryId: "bad-id" }, zoneId: null },
      { row: { kind: "all" }, zoneId: null },
      { row: { kind: "category", categoryId: fx.categoryId }, zoneId: "terrace" },
    ]) {
      const response = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
        kind: "cell",
        address,
        target: noPrep,
      });
      expect(response.status, JSON.stringify(address)).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "address" } },
      });
    }
  });

  it("answers 400 for a preview naming a zone, subject or station the venue does not hold or has switched off", async () => {
    const fx = await fixture();
    await servedZone(fx);
    const unknown = crypto.randomUUID();
    const [offStation] = await db
      .insert(kitchenStations)
      .values({ name: "Off", active: false })
      .returning({ id: kitchenStations.id });
    for (const [address, target, error] of [
      [
        { row: { kind: "category", categoryId: fx.categoryId }, zoneId: unknown },
        noPrep,
        { code: "service_zone.not_found", params: { zoneId: unknown } },
      ],
      [
        { row: { kind: "category", categoryId: unknown }, zoneId: null },
        noPrep,
        { code: "route.subject_not_found", params: { subject: "category", id: unknown } },
      ],
      [
        { row: { kind: "product", productId: unknown }, zoneId: null },
        noPrep,
        { code: "route.subject_not_found", params: { subject: "product", id: unknown } },
      ],
      [
        categoryCell(fx.categoryId),
        { kind: "station", stationId: offStation!.id },
        { code: "route.station_inactive", params: { stationId: offStation!.id } },
      ],
    ] as const) {
      const response = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
        kind: "cell",
        address,
        target,
      });
      expect(response.status, JSON.stringify(error)).toBe(400);
      expect(await response.json()).toEqual({ error });
    }
  });

  it("refuses a malformed target: an array, a string, a station without its id, an unknown kind", async () => {
    const fx = await fixture();
    for (const target of [
      [],
      "no_preparation",
      { kind: "station" },
      { kind: "station", stationId: "bar" },
      { kind: "station", stationId: fx.stationId, noPreparation: true },
      { kind: "no_preparation", stationId: fx.stationId },
      { kind: "zone" },
      {},
      true,
    ]) {
      for (const [method, path, body] of [
        ["PUT", `${base}/cell`, { address: categoryCell(fx.categoryId), target }],
        ["POST", `${base}/preview`, { kind: "cell", address: categoryCell(fx.categoryId), target }],
      ] as const) {
        const response = await send(fx.app, method, path, fx.managerCookie, body);
        expect(response.status, JSON.stringify(target)).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "target" } },
        });
      }
    }
    const missing = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
      kind: "cell",
      address: categoryCell(fx.categoryId),
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "target" } },
    });
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("revalidates on save: a station disabled after the preview is refused on the write with route.station_inactive", async () => {
    const fx = await fixture();
    await lager(fx);
    const [upstairs] = await db
      .insert(kitchenStations)
      .values({ name: "Upstairs" })
      .returning({ id: kitchenStations.id });
    const change = {
      address: categoryCell(fx.categoryId),
      target: { kind: "station", stationId: upstairs!.id },
    };
    const preview = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
      kind: "cell",
      ...change,
    });
    expect(preview.status).toBe(200);
    expect(await preview.json()).not.toEqual([]);
    await db
      .update(kitchenStations)
      .set({ active: false })
      .where(eq(kitchenStations.id, upstairs!.id));
    const write = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, change);
    expect(write.status).toBe(400);
    expect(await write.json()).toMatchObject({
      error: { code: "route.station_inactive", params: { stationId: upstairs!.id } },
    });
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("previews a cell change without writing", async () => {
    const fx = await fixture();
    const productId = await lager(fx);
    const path = `${base}/preview`;
    const result = await send(fx.app, "POST", path, fx.managerCookie, {
      kind: "cell",
      address: categoryCell(fx.categoryId),
      target: noPrep,
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual([
      expect.objectContaining({
        productId,
        productName: "Lager",
        zoneId: fx.zoneId,
        from: { kind: "station", stationId: fx.stationId },
        to: { kind: "no_preparation" },
      }),
    ]);
    const clear = await send(fx.app, "POST", path, fx.managerCookie, {
      kind: "cell",
      address: categoryCell(fx.categoryId),
      target: null,
    });
    expect(clear.status).toBe(200);
    expect(await clear.json()).toEqual([]);
    for (const kind of ["claim", "assignment", "exception", "exception_order", undefined]) {
      const response = await send(fx.app, "POST", path, fx.managerCookie, {
        kind,
        address: categoryCell(fx.categoryId),
        target: noPrep,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "kind" } },
      });
    }
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("sets and clears a No category cell, Every zone included, and the model GET shows it", async () => {
    const fx = await fixture();
    await servedZone(fx);
    const every = { row: { kind: "no_category" }, zoneId: null };
    const terrace = { row: { kind: "no_category" }, zoneId: fx.zoneId };
    const allTerrace = { row: { kind: "all" }, zoneId: fx.zoneId };
    const station = { kind: "station", stationId: fx.stationId };
    for (const [address, target] of [
      [every, noPrep],
      [terrace, station],
      [allTerrace, noPrep],
    ] as const)
      expect(
        (await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, { address, target })).status,
        JSON.stringify(address),
      ).toBe(204);
    const shown = await cellsOf(fx);
    expect(shown).toHaveLength(3);
    expect(shown).toEqual(
      expect.arrayContaining([
        { ...every, target: noPrep },
        { ...terrace, target: station },
        { ...allTerrace, target: noPrep },
      ]),
    );
    for (const address of [every, terrace])
      expect(
        (await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, { address, target: null }))
          .status,
      ).toBe(204);
    expect(await cellsOf(fx)).toEqual([{ ...allTerrace, target: noPrep }]);
  });

  it("refuses a No category address with an extra key", async () => {
    const fx = await fixture();
    await servedZone(fx);
    for (const row of [
      { kind: "no_category", categoryId: fx.categoryId },
      { kind: "no_category", productId: null },
      { kind: "no_category", zoneId: fx.zoneId },
    ])
      for (const [method, path, body] of [
        ["PUT", `${base}/cell`, { address: { row, zoneId: fx.zoneId }, target: noPrep }],
        [
          "POST",
          `${base}/preview`,
          { kind: "cell", address: { row, zoneId: null }, target: noPrep },
        ],
      ] as const) {
        const response = await send(fx.app, method, path, fx.managerCookie, body);
        expect(response.status, `${method} ${JSON.stringify(row)}`).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "address" } },
        });
      }
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("previews a No category cell change without writing", async () => {
    const fx = await fixture();
    await servedZone(fx);
    await lager(fx);
    const bread = await withTransaction(db, (tx) =>
      createProduct(tx, {
        name: "Bread",
        categoryId: null,
        pricingUnit: "each",
        unitPrice: "1.00",
      }),
    );
    const response = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
      kind: "cell",
      address: { row: { kind: "no_category" }, zoneId: null },
      target: noPrep,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      expect.objectContaining({
        productId: bread.id,
        productName: "Bread",
        zoneId: fx.zoneId,
        from: { kind: "station", stationId: fx.stationId },
        to: { kind: "no_preparation" },
      }),
    ]);
    expect(await cellsOf(fx)).toEqual([]);
  });

  it("refuses a supervisor and staff (403) and an unauthenticated request (401); a manager is allowed", async () => {
    const fx = await fixture();
    const set = { address: categoryCell(fx.categoryId), target: noPrep };
    for (const [method, path, body, allowed] of [
      ["GET", base, undefined, 200],
      ["PUT", `${base}/cell`, set, 204],
      ["POST", `${base}/preview`, { kind: "cell", ...set }, 200],
    ] as const) {
      for (const [cookie, status] of [
        [undefined, 401],
        [fx.staffCookie, 403],
        [fx.supervisorCookie, 403],
      ] as const)
        expect((await send(fx.app, method, path, cookie, body)).status).toBe(status);
      if (method === "PUT") expect(await cellsOf(fx)).toEqual([]);
      expect((await send(fx.app, method, path, fx.managerCookie, body)).status).toBe(allowed);
    }
    expect(await cellsOf(fx)).toEqual([{ ...set.address, target: noPrep }]);
  });

  it("the routing GET reports canMakeDefault for a manager", async () => {
    const fx = await fixture();
    const response = await send(fx.app, "GET", base, fx.managerCookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      canMakeDefault: true,
      defaultStationId: fx.stationId,
      cells: [],
    });
  });

  it("no legacy routing endpoint remains mounted", async () => {
    const fx = await fixture();
    const id = crypto.randomUUID();
    for (const [method, path, body] of [
      ["PUT", `${base}/claims/${fx.categoryId}`, { noPreparation: true }],
      ["DELETE", `${base}/claims/${fx.categoryId}`, undefined],
      ["PUT", `${base}/products/${id}/assignment`, { noPreparation: true }],
      ["POST", `${base}/exceptions`, { categoryId: fx.categoryId, noPreparation: true }],
      [
        "PUT",
        `${base}/exceptions/${id}`,
        { zoneId: null, categoryId: fx.categoryId, productId: null, noPreparation: true },
      ],
      ["DELETE", `${base}/exceptions/${id}`, undefined],
      ["PUT", `${base}/exception-order`, { ids: [] }],
    ] as const) {
      const response = await send(fx.app, method, path, fx.managerCookie, body);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(await response.text()).toBe("404 Not Found");
    }
  });

  it("no longer serves the routing explanation", async () => {
    const fx = await fixture();
    const product = await withTransaction(db, (tx) =>
      createProduct(tx, {
        name: "Lager",
        categoryId: fx.categoryId,
        pricingUnit: "each",
        unitPrice: "3.00",
      }),
    );
    const path = `${base}/explain?productId=${product.id}`;
    for (const query of ["", "&weekday=5&time=22:00", "&date=2026-10-09&time=20:00"]) {
      const response = await send(fx.app, "GET", `${path}${query}`, fx.managerCookie);
      expect(response.status, query).toBe(404);
      expect(await response.text()).toBe("404 Not Found");
    }
  });
});

describe("a routing cell's period choices on the routes", () => {
  const base = "/management-api/venue-service/routing";
  const lunchFixture = async () => {
    const fx = await fixture();
    const { lunch, lager, downstairs, department } = await withTransaction(db, async (tx) => {
      const dining = await createDepartment(tx, {
        name: "Dining",
      });
      await configureZone(tx, { zoneId: fx.zoneId, departmentId: dining.id });
      const product = await createProduct(tx, {
        name: "Lager",
        categoryId: fx.categoryId,
        pricingUnit: "each",
        unitPrice: "3.00",
      });
      await addProductToMenu(tx, { menuId: fx.menuId, productId: product.id });
      const period = await saveMenuPeriod(tx, dining.id, {
        name: "Lunch",
        menuId: fx.menuId,
        staffMenuIds: [],
        colour: "green",
      });
      const [station] = await tx
        .insert(kitchenStations)
        .values({ name: "Downstairs bar" })
        .returning({ id: kitchenStations.id });
      return {
        lunch: period.id,
        lager: product.id,
        downstairs: station!.id,
        department: dining.id,
      };
    });
    return { ...fx, lunch, lager, downstairs, department };
  };
  const address = (fx: { categoryId: string }) => ({
    row: { kind: "category", categoryId: fx.categoryId },
    zoneId: null,
  });
  const at = (stationId: string) => ({ kind: "station", stationId });

  it("saves a cell's Lunch line and the model shows it, with Lunch's department and products", async () => {
    const fx = await lunchFixture();
    const periods = [{ periodId: fx.lunch, target: at(fx.downstairs) }];
    const saved = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
      address: address(fx),
      target: at(fx.stationId),
      periods,
    });
    expect(saved.status).toBe(204);
    const model = (await (await send(fx.app, "GET", base, fx.managerCookie)).json()) as {
      cells: unknown[];
      periods: unknown[];
    };
    expect(model.cells).toEqual([{ ...address(fx), target: at(fx.stationId), periods }]);
    expect(model.periods).toEqual([
      {
        id: fx.lunch,
        departmentId: fx.department,
        departmentName: "Dining",
        name: "Lunch",
        colour: "green",
        productIds: [fx.lager],
      },
    ]);
  });

  it.each(["false", "true", "other"])(
    "routing periods=%s selects only the explicit plain read",
    async (periods) => {
      const fx = await lunchFixture();
      await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
        address: address(fx),
        target: at(fx.stationId),
        periods: [{ periodId: fx.lunch, target: at(fx.downstairs) }],
      });
      const response = await send(fx.app, "GET", `${base}?periods=${periods}`, fx.managerCookie);
      expect(response.status).toBe(200);
      const model = await response.json();
      expect(model.periods).toHaveLength(periods === "false" ? 0 : 1);
      expect(model.cells).toEqual([
        {
          ...address(fx),
          target: at(fx.stationId),
          ...(periods === "false"
            ? {}
            : { periods: [{ periodId: fx.lunch, target: at(fx.downstairs) }] }),
        },
      ]);
    },
  );

  it("answers a refused line with its status: 409 route.period_invalid, 400 for an unknown period", async () => {
    const fx = await lunchFixture();
    const unknown = crypto.randomUUID();
    for (const [periods, status, error] of [
      [
        [
          { periodId: fx.lunch, target: at(fx.downstairs) },
          { periodId: fx.lunch, target: { kind: "no_preparation" } },
        ],
        409,
        { code: "route.period_invalid", params: { periodId: fx.lunch, reason: "repeated" } },
      ],
      [
        [{ periodId: unknown, target: at(fx.downstairs) }],
        400,
        { code: "route.subject_not_found", params: { subject: "period", id: unknown } },
      ],
    ] as const) {
      const response = await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
        address: address(fx),
        target: at(fx.stationId),
        periods,
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
  });

  it("refuses periods on the default cell by its address, on a cleared cell and in a malformed list by field periods", async () => {
    const fx = await lunchFixture();
    const lunchLine = { periodId: fx.lunch, target: at(fx.downstairs) };
    const refusals: [Record<string, unknown>, string][] = [
      [
        {
          address: { row: { kind: "all" }, zoneId: null },
          target: at(fx.stationId),
          periods: [lunchLine],
        },
        "address",
      ],
      [{ address: address(fx), target: null, periods: [lunchLine] }, "periods"],
      [{ address: address(fx), target: null, periods: [] }, "periods"],
      [{ address: address(fx), target: at(fx.stationId), periods: lunchLine }, "periods"],
      [{ address: address(fx), target: at(fx.stationId), periods: [null] }, "periods"],
      [
        { address: address(fx), target: at(fx.stationId), periods: [{ periodId: fx.lunch }] },
        "periods",
      ],
      [
        {
          address: address(fx),
          target: at(fx.stationId),
          periods: [{ periodId: fx.lunch, target: null }],
        },
        "periods",
      ],
      [
        { address: address(fx), target: at(fx.stationId), periods: [{ ...lunchLine, extra: 1 }] },
        "periods",
      ],
      [
        {
          address: address(fx),
          target: at(fx.stationId),
          periods: [{ ...lunchLine, periodId: "lunch" }],
        },
        "periods",
      ],
      [
        {
          address: address(fx),
          target: at(fx.stationId),
          periods: [{ periodId: fx.lunch, target: { kind: "station" } }],
        },
        "periods",
      ],
    ];
    for (const [body, field] of refusals) {
      for (const [method, path, sent] of [
        ["PUT", `${base}/cell`, body],
        ["POST", `${base}/preview`, { kind: "cell", ...body }],
      ] as const) {
        const response = await send(fx.app, method, path, fx.managerCookie, sent);
        expect(response.status, `${method} ${JSON.stringify(body)}`).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "management.request_invalid", params: { field } },
        });
      }
    }
    const model = (await (await send(fx.app, "GET", base, fx.managerCookie)).json()) as {
      cells: unknown[];
    };
    expect(model.cells).toEqual([]);
  });

  it("previews adding a Lunch line as the cell's products moving during Lunch alone", async () => {
    const fx = await lunchFixture();
    await send(fx.app, "PUT", `${base}/cell`, fx.managerCookie, {
      address: address(fx),
      target: at(fx.stationId),
    });
    const response = await send(fx.app, "POST", `${base}/preview`, fx.managerCookie, {
      kind: "cell",
      address: address(fx),
      target: at(fx.stationId),
      periods: [{ periodId: fx.lunch, target: at(fx.downstairs) }],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      {
        productId: fx.lager,
        productName: "Lager",
        zoneId: fx.zoneId,
        zoneName: "Terrace",
        from: at(fx.stationId),
        to: at(fx.downstairs),
        toNoReplacement: false,
        periodIds: [fx.lunch],
      },
    ]);
  });
});

describe("what a supervisor reaches of prep stations", () => {
  it("answers 404 for the removed read-only overview route, to a manager and a supervisor", async () => {
    const f = await fixture();
    for (const cookie of [f.managerCookie, f.supervisorCookie])
      expect(
        (await send(f.app, "GET", "/management-api/venue-service/stations/overview", cookie))
          .status,
      ).toBe(404);
  });
  it("refuses a supervisor's routing read", async () => {
    const f = await fixture();
    expect(
      (await send(f.app, "GET", "/management-api/venue-service/routing", f.supervisorCookie))
        .status,
    ).toBe(403);
  });
  it("has no management route for a supervisor to change a station's state today", async () => {
    const f = await fixture();
    expect(
      (
        await send(
          f.app,
          "PUT",
          `/management-api/venue-service/stations/${f.stationId}/today`,
          f.supervisorCookie,
          { state: "closed" },
        )
      ).status,
    ).toBe(404);
  });
});

it("answers live department name clashes with 409", async () => {
  const fx = await fixture();
  const path = "/management-api/venue-service/departments";
  const original = await send(fx.app, "POST", path, fx.managerCookie, {
    name: "Deli",
  });
  expect(original.status).toBe(201);
  const expected = { code: "department.name_taken", params: { name: "Deli" } };
  const duplicate = await send(fx.app, "POST", path, fx.managerCookie, {
    name: "Deli",
  });
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toEqual({ error: expected });
  const source = (await (
    await send(fx.app, "POST", path, fx.managerCookie, {
      name: "Bar",
    })
  ).json()) as { id: string };
  const rename = await send(fx.app, "PATCH", `${path}/${source.id}`, fx.managerCookie, {
    name: "Deli",
    tradingName: "Bar",
  });
  expect(rename.status).toBe(409);
  expect(await rename.json()).toEqual({ error: expected });
});

describe("name-only department creation", () => {
  it("accepts a name alone and defaults trading name without department service", async () => {
    const fx = await fixture();
    const response = await send(
      fx.app,
      "POST",
      "/management-api/venue-service/departments",
      fx.managerCookie,
      { name: "Brunch" },
    );
    expect(response.status).toBe(201);
    const made = await response.json();
    expect(made).toMatchObject({
      name: "Brunch",
      tradingName: "Brunch",

      active: true,
    });
    const model = await (
      await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
    ).json();
    expect(
      model.salePolicies.departments.find(
        (row: { departmentId: string }) => row.departmentId === made.id,
      ),
    ).not.toHaveProperty("orderStart");
  });
  it.each([null, "invalid", [], 1])(
    "refuses explicitly invalid style %j without creating a department",
    async (defaultServiceMode) => {
      const fx = await fixture();
      const before = await (
        await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
      ).json();
      const response = await send(
        fx.app,
        "POST",
        "/management-api/venue-service/departments",
        fx.managerCookie,
        { name: "Invalid", defaultServiceMode },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "defaultServiceMode" } },
      });
      expect(
        await (await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)).json(),
      ).toEqual(before);
    },
  );
  it("refuses to rename a deleted department through its existing full-body route", async () => {
    const fx = await fixture();
    const row = await withTransaction(db, (tx) =>
      createDepartment(tx, {
        name: "Closed",
        tradingName: "Shop",
      }),
    );
    await db.update(departments).set({ active: false }).where(eq(departments.id, row.id));
    const response = await send(
      fx.app,
      "PATCH",
      `/management-api/venue-service/departments/${row.id}`,
      fx.managerCookie,
      { name: "Renamed", tradingName: "Shop" },
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "department.not_found", params: { departmentId: row.id } },
    });
    expect(
      (await db.select().from(departments).where(eq(departments.id, row.id)))[0],
    ).toMatchObject({ name: "Closed", active: false });
  });
});

describe.each(["individual", "batch"])("%s station service-times planning route", (mode) => {
  const path = (id: string, range = "from=2026-10-12&to=2026-10-12") =>
    `/management-api/venue-service/stations/${mode === "batch" ? "" : `${id}/`}service-times?${range}`;
  it("serves the same read-only default-station answer to managers and supervisors", async () => {
    const f = await fixture();
    for (const cookie of [f.managerCookie, f.supervisorCookie]) {
      const response = await send(f.app, "GET", path(f.stationId), cookie);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(
        mode === "batch"
          ? { [f.stationId]: { days: [{ date: "2026-10-12", departments: [] }] } }
          : { days: [{ date: "2026-10-12", departments: [] }] },
      );
    }
  });
  it("answers the box's unreadable stored time zone as a server fault", async () => {
    const f = await fixture();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Not/AZone"}) where module = 'business_day'`,
    );
    const response = await send(f.app, "GET", path(f.stationId), f.managerCookie);
    expect(await response.json()).toEqual({
      error: { code: "business_day.clock_invalid", params: { reason: "invalid_time_zone" } },
    });
    expect(response.status).toBe(500);
  });
  it.each([
    ["staff", 403, "authorization.not_permitted"],
    ["anonymous", 401, "management_session.required"],
  ] as const)("refuses %s reads", async (kind, status, code) => {
    const f = await fixture();
    const response = await send(
      f.app,
      "GET",
      path(f.stationId),
      kind === "staff" ? f.staffCookie : undefined,
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
  });
  it.each([
    ["", "from"],
    ["from=2026-10-12", "to"],
    ["from=2026-10-12&to=2026-11-23", "to"],
    ["from=2026-10-12&to=2026-10-18&week=unknown", "week"],
    ["from=2026-10-12&to=2026-10-18&week=normal", "week"],
  ])("refuses incomplete or overlong date range %s", async (query, field) => {
    const f = await fixture();
    const response = await send(f.app, "GET", path(f.stationId, query!), f.managerCookie);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
  });
  if (mode === "individual")
    it("refuses an unknown station as not found", async () => {
      const f = await fixture();
      const id = randomUUID();
      const response = await send(f.app, "GET", path(id), f.managerCookie);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        error: { code: "station.not_found", params: { stationId: id } },
      });
    });
});
it("the station planning route returns the configured period ranges for a non-default station", async () => {
  const f = await fixture();
  const expected = await withTransaction(db, async (tx) => {
    const cfg = {};
    const departmentId = (await createDepartment(tx, { name: "Dining" })).id;
    await configureZone(tx, { zoneId: f.zoneId, departmentId });
    const product = await createProduct(tx, {
      name: randomUUID(),
      categoryId: f.categoryId,
      pricingUnit: "each",
      unitPrice: "3",
    });
    await addProductToMenu(tx, { menuId: f.menuId, productId: product.id });
    const periodId = (
      await saveMenuPeriod(tx, departmentId, {
        name: "Lunch",
        menuId: f.menuId,
        staffMenuIds: [],
        colour: "blue",
      })
    ).id;
    const ranges = [{ periodId, startsAt: "12:00", endsAt: "16:00" }];
    await replaceMenuWeek(
      tx,
      departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({ weekday, slots: weekday === 1 ? ranges : [] })),
      new Date("2026-10-10T10:00:00Z"),
      1,
    );
    const [station] = await tx
      .insert(kitchenStations)
      .values({ ...cfg, name: "Cocktails" })
      .returning();
    await setRoutingCell(
      tx,
      { row: { kind: "category", categoryId: f.categoryId }, zoneId: f.zoneId },
      { kind: "station", stationId: station!.id },
    );
    return { stationId: station!.id, departmentId, ranges };
  });
  const response = await send(
    f.app,
    "GET",
    `/management-api/venue-service/stations/${expected.stationId}/service-times?from=2026-10-12&to=2026-10-12`,
    f.supervisorCookie,
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    days: [
      {
        date: "2026-10-12",
        departments: [{ departmentId: expected.departmentId, ranges: expected.ranges }],
      },
    ],
  });
});

it.each(["create", "rename"])("allows department route %s onto a deleted name", async (action) => {
  const fx = await fixture();
  const path = "/management-api/venue-service/departments";
  const original = await send(fx.app, "POST", path, fx.managerCookie, { name: "Deli" });
  expect(original.status).toBe(201);
  const old = (await original.json()) as { id: string };
  await db.update(departments).set({ active: false }).where(eq(departments.id, old.id));
  const made = await send(fx.app, "POST", path, fx.managerCookie, {
    name: action === "create" ? "Deli" : "Bar",
  });
  expect(made.status).toBe(201);
  const replacement = (await made.json()) as { id: string };
  if (action === "rename")
    expect(
      (
        await send(fx.app, "PATCH", `${path}/${replacement.id}`, fx.managerCookie, {
          name: "Deli",
          tradingName: "Bar",
        })
      ).status,
    ).toBe(204);
  expect(replacement.id).not.toBe(old.id);
  expect(await db.select().from(departments)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: old.id, name: "Deli", active: false }),
      expect.objectContaining({ id: replacement.id, name: "Deli", active: true }),
    ]),
  );
});

it("saves combined department settings onto a deleted name", async () => {
  const fx = await settingsFixture();
  const old = await withTransaction(db, (tx) => createDepartment(tx, { name: "Taken" }));
  await db.update(departments).set({ active: false }).where(eq(departments.id, old.id));
  const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
    ...departmentSettings,
    name: "Taken",
  });
  expect(response.status).toBe(200);
  expect(await db.select().from(departments)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: old.id, name: "Taken", active: false }),
      expect.objectContaining({ id: fx.departmentId, name: "Taken", active: true }),
    ]),
  );
});

describe("permanent department delete contracts", () => {
  it("delete returns a full recomputed impact and retires the old preview path", async () => {
    const fx = await fixture();
    await withTransaction(db, (tx) => createDepartment(tx, { name: "Dining" }));
    const department = await withTransaction(db, (tx) => createDepartment(tx, { name: "Events" }));
    const path = `/management-api/venue-service/departments/${department.id}`;
    const expected = {
      target: { id: department.id, name: "Events" },
      refusals: [],
      ends: [],
      removes: [],
    };
    const preview = await send(fx.app, "GET", `${path}/delete-impact`, fx.managerCookie);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual(expected);
    expect((await send(fx.app, "GET", `${path}/removal-impact`, fx.managerCookie)).status).toBe(
      404,
    );
    const removed = await send(fx.app, "DELETE", path, fx.managerCookie);
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual(expected);
    for (const method of ["DELETE", "GET"] as const) {
      const response = await send(
        fx.app,
        method,
        `${path}${method === "GET" ? "/delete-impact" : ""}`,
        fx.managerCookie,
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        error: { code: "department.not_found", params: { departmentId: department.id } },
      });
    }
  });
  it("active presence refuses mixed renames without changing departments or zones", async () => {
    const fx = await fixture();
    const department = await withTransaction(db, (tx) => createDepartment(tx, { name: "Dining" }));
    const before = {
      departments: await db.select().from(departments),
      zones: await db.select().from(floorZones),
    };
    for (const active of [true, false, null, "false", []]) {
      const response = await send(
        fx.app,
        "PATCH",
        `/management-api/venue-service/departments/${department.id}`,
        fx.managerCookie,
        { active, name: "Changed" },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "active" } },
      });
      expect({
        departments: await db.select().from(departments),
        zones: await db.select().from(floorZones),
      }).toEqual(before);
    }
  });
});

describe("atomic zone editor save", () => {
  const edited = { name: "Garden", ...zoneSettings };
  const path = (id: string) => `/management-api/venue-service/zones/${id}/settings`;

  const secondCounter = (departmentId: string) =>
    withTransaction(db, (tx) =>
      createServiceZone(tx, {
        departmentId,
        name: "Second",
        orderStart: "counter",
      }),
    );
  it("changing the second counter to Table in the zone window clears the remaining overrides", async () => {
    const fx = await settingsFixture();
    const other = await secondCounter(fx.departmentId);
    expect((await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, edited)).status).toBe(204);
    expect(
      (
        await send(fx.app, "PUT", path(other.id), fx.managerCookie, {
          name: "Second",
          orderStart: "table",
          paidWhen: null,
          collectionNumber: null,
        })
      ).status,
    ).toBe(204);
    expect(
      (await db.select().from(floorZones).where(eq(floorZones.id, fx.zoneId)))[0],
    ).toMatchObject({ paidWhen: null, collectionNumber: null });
  });

  it("saves the name and every override together, preserving raw inheritance", async () => {
    const fx = await settingsFixture();
    await secondCounter(fx.departmentId);
    for (const input of [
      edited,
      {
        name: "Garden",
        orderStart: "table",
        paidWhen: null,
        collectionNumber: null,
      },
    ]) {
      expect((await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, input)).status).toBe(
        204,
      );
      expect(
        (
          await db
            .select({ name: floorZones.name })
            .from(floorZones)
            .where(eq(floorZones.id, fx.zoneId))
        )[0],
      ).toEqual({ name: "Garden" });
      expect(
        (
          await db
            .select({
              zoneId: floorZones.id,
              orderStart: floorZones.orderStart,
              paidWhen: floorZones.paidWhen,
              collectionNumber: floorZones.collectionNumber,
            })
            .from(floorZones)
            .where(eq(floorZones.id, fx.zoneId))
        )[0],
      ).toEqual({
        zoneId: fx.zoneId,
        orderStart: input.orderStart,
        paidWhen: input.paidWhen,
        collectionNumber: input.collectionNumber,
      });
    }
  });

  it("a duplicate name refuses without changing name or policy", async () => {
    const fx = await settingsFixture();
    await seedZone(db, { name: "Garden" });
    const before = await rawSettingsSnapshot();
    const response = await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, edited);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "zone.name_taken", params: { name: "Garden" } },
    });
    expect(await rawSettingsSnapshot()).toEqual(before);
  });

  it.each([
    ["name", null],
    ["name", " "],
    ["orderStart", "table_tab"],
    ["orderStart", null],
    ["paidWhen", ["prepay"]],
    ["collectionNumber", false],
    ["receiptPrintMode", "never"],
    ["unexpected", true],
  ])("invalid %s refuses without changing name or policy (%j)", async (field, value) => {
    const fx = await settingsFixture();
    const before = await rawSettingsSnapshot();
    const response = await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, {
      ...edited,
      [field]: value,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
    expect(await rawSettingsSnapshot()).toEqual(before);
  });

  it.each(["deleted", "inactive", "unknown"])("refuses a %s zone without writes", async (kind) => {
    const fx = await settingsFixture();
    let id = fx.zoneId;
    if (kind === "deleted")
      await db.update(floorZones).set({ active: false }).where(eq(floorZones.id, id));
    if (kind === "inactive") {
      const zone = await seedZone(db, { name: "Inactive", active: false });
      id = zone!.id;
    }
    if (kind === "unknown") id = randomUUID();
    const before = await rawSettingsSnapshot();
    const response = await send(fx.app, "PUT", path(id), fx.managerCookie, edited);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "service_zone.not_found" } });
    expect(await rawSettingsSnapshot()).toEqual(before);
  });

  it("requires the shared venue permission for service settings and renaming", async () => {
    const fx = await settingsFixture();
    await secondCounter(fx.departmentId);
    const before = await rawSettingsSnapshot();
    for (const [cookie, status, code] of [
      [undefined, 401, "management_session.required"],
      [fx.staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const response = await send(fx.app, "PUT", path(fx.zoneId), cookie, edited);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    expect(await rawSettingsSnapshot()).toEqual(before);
    const refused = await send(fx.app, "PUT", path(fx.zoneId), fx.supervisorCookie, edited);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
    });
    expect(await rawSettingsSnapshot()).toEqual(before);
    const renamed = await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, edited);
    expect(renamed.status).toBe(204);
    expect(
      (
        await db
          .select({ name: floorZones.name })
          .from(floorZones)
          .where(eq(floorZones.id, fx.zoneId))
      )[0],
    ).toEqual({ name: edited.name });
    expect(
      (
        await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, {
          ...edited,
          name: "Terrace",
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await db
          .select({
            zoneId: floorZones.id,
            orderStart: floorZones.orderStart,
            paidWhen: floorZones.paidWhen,
            collectionNumber: floorZones.collectionNumber,
          })
          .from(floorZones)
          .where(eq(floorZones.id, fx.zoneId))
      )[0],
    ).toEqual({ zoneId: fx.zoneId, ...zoneSettings });
    expect(
      (
        await db
          .select({ name: floorZones.name })
          .from(floorZones)
          .where(eq(floorZones.id, fx.zoneId))
      )[0],
    ).toEqual({ name: "Terrace" });
  });
  it("a refused policy write rolls back the earlier name write", async () => {
    const fx = await settingsFixture();
    const before = await rawSettingsSnapshot();
    await db.execute(sql`
      create trigger refuse_editor_policy before update of order_start, paid_when, collection_number on floor_zones
      when new.id in (select id from floor_zones where name = 'Garden')
      begin select raise(abort, 'policy refused'); end
    `);
    try {
      const response = await send(fx.app, "PUT", path(fx.zoneId), fx.managerCookie, edited);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { code: "server.internal" } });
      expect(await rawSettingsSnapshot()).toEqual(before);
    } finally {
      await db.execute(sql`drop trigger refuse_editor_policy`);
    }
  });
});

describe("department editor owns service settings separately from receipt policy", () => {
  it("accepts only department fields and keeps the current receipt policy", async () => {
    const fx = await settingsFixture();
    await db
      .update(departments)
      .set({ printTradingName: false })
      .where(eq(departments.id, fx.departmentId));
    const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
      name: "Service edit",
      tradingName: "Shop",
      paidWhen: "ticket_then_pay",
      collectionNumber: "numbered",
    });
    expect(response.status).toBe(200);
    const after = await settingsSnapshot(fx);
    expect(
      after.model.salePolicies.departments.find(
        (row: { departmentId: string }) => row.departmentId === fx.departmentId,
      ),
    ).toEqual({
      departmentId: fx.departmentId,
      paidWhen: "ticket_then_pay",
      collectionNumber: "numbered",
      printTradingName: false,
      dining: "eat_in",
      diningStartsAs: "eat_in",
    });
    expect(
      after.model.departments.find((row: { id: string }) => row.id === fx.departmentId),
    ).toMatchObject({ name: "Service edit", tradingName: "Shop" });
  });
  it.each(["receiptPrintMode", "printTradingName"])(
    "refuses receipt field %s without writes",
    async (field) => {
      const fx = await settingsFixture();
      const before = await settingsSnapshot(fx);
      const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        name: "Service edit",
        tradingName: "Shop",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        [field]: field === "receiptPrintMode" ? "auto" : true,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
      expect(await settingsSnapshot(fx)).toEqual(before);
    },
  );
});

it("editing a department preserves its previously read receipt defaults", async () => {
  const fx = await settingsFixture();
  const before = await settingsSnapshot(fx);
  expect(
    before.model.salePolicies.zones.find((row: { zoneId: string }) => row.zoneId === fx.zoneId)
      .effective,
  ).toMatchObject({ printTradingName: true });
  const response = await send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
    name: "Repaired",
    tradingName: "Repair",
    paidWhen: "ticket_then_pay",
    collectionNumber: "numbered",
  });
  expect(response.status).toBe(200);
  const after = await settingsSnapshot(fx);
  expect(
    after.model.salePolicies.departments.find(
      (row: { departmentId: string }) => row.departmentId === fx.departmentId,
    ),
  ).toEqual({
    departmentId: fx.departmentId,
    paidWhen: "ticket_then_pay",
    collectionNumber: "numbered",
    printTradingName: true,
    dining: "eat_in",
    diningStartsAs: "eat_in",
  });
});

it("answers a live menu stored in an earlier document format as a server fault with the venue-reset code", async () => {
  const fx = await fixture();
  await withTransaction(db, async (tx) => {
    const department = await createDepartment(tx, { name: "Dining" });
    await tx
      .update(floorZones)
      .set({ departmentId: department.id })
      .where(eq(floorZones.id, fx.zoneId));
    await offerMenuThroughZone(tx, fx.zoneId, fx.menuId);
    const { document } = await buildMenuDocument(tx, fx.menuId);
    const [person] = (await tx.execute<{ id: string }>(sql`select id from persons limit 1`)).rows;
    const hash = menuDocumentHash(document);
    const { versionId } = await publishMenu(tx, fx.menuId, hash, person!.id);
    const earlier = randomUUID();
    await tx.execute(sql`
      insert into menu_versions (id, menu_id, number, document, content_hash, created_at, created_by)
      select ${earlier}, menu_id, number + 1, json_set(document, '$.format', 1), 'earlier',
        created_at, created_by
      from menu_versions where id = ${versionId}`);
    await tx.execute(
      sql`update menu_releases set version_id = ${earlier} where menu_id = ${fx.menuId} and state = 'live'`,
    );
  });
  const read = await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie);
  expect(await read.json()).toEqual({
    error: { code: "menu.reset_required", params: { menuId: fx.menuId } },
  });
  expect(read.status).toBe(500);
});

describe("department description setup in the live model", () => {
  it.each([null, "", "  \t ", "x".repeat(501), "bad\u0001text"])(
    "reports missing or unreadable department description %j only when the installed field requires it and offers no default",
    async (description) => {
      const fx = await fixture(true);
      const department = await withTransaction(db, (tx) =>
        createDepartment(tx, { name: "Dining" }),
      );
      await db.execute(
        sql`update departments set operation_description = ${description}, receipt_updated_at = ${"2026-10-12T12:00:00Z"} where id = ${department.id}`,
      );
      const read = async () =>
        (
          await (
            await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
          ).json()
        ).readiness;
      expect(await read()).toContainEqual({
        code: "department.operation_description_required",
        departmentId: department.id,
        departmentName: "Dining",
      });
      await db.execute(
        sql`update departments set operation_description = ${"Deli meals"}, receipt_updated_at = ${"2026-10-12T12:00:00Z"} where id = ${department.id}`,
      );
      expect(await read()).not.toContainEqual(
        expect.objectContaining({ code: "department.operation_description_required" }),
      );
    },
  );
  it.each([null, "", "  \t ", "x".repeat(501), "bad\u0001text"])(
    "a required description with a default offered reports no department for description %j",
    async (description) => {
      const fx = await fixture(true, "Seat default");
      const department = await withTransaction(db, (tx) =>
        createDepartment(tx, { name: "Dining" }),
      );
      await db.execute(
        sql`update departments set operation_description = ${description}, receipt_updated_at = ${"2026-10-12T12:00:00Z"} where id = ${department.id}`,
      );
      expect(
        (
          await (
            await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
          ).json()
        ).readiness,
      ).not.toContainEqual(
        expect.objectContaining({ code: "department.operation_description_required" }),
      );
    },
  );
  it.each([false, undefined])(
    "a no-field or standalone route (%j) does not require a department description",
    async (required) => {
      const fx = await fixture(required);
      await withTransaction(db, (tx) => createDepartment(tx, { name: "No description" }));
      expect(
        (
          await (
            await send(fx.app, "GET", "/management-api/venue-service", fx.managerCookie)
          ).json()
        ).readiness,
      ).not.toContainEqual(
        expect.objectContaining({ code: "department.operation_description_required" }),
      );
    },
  );
});

it("A724: the station planning route returns last orders at its period's own end", async () => {
  const f = await fixture();
  const expected = await withTransaction(db, async (tx) => {
    const cfg = {};
    const departmentId = (await createDepartment(tx, { name: "Dining" })).id;
    await configureZone(tx, { zoneId: f.zoneId, departmentId });
    const product = await createProduct(tx, {
      name: randomUUID(),
      categoryId: f.categoryId,
      pricingUnit: "each",
      unitPrice: "3",
    });
    await addProductToMenu(tx, { menuId: f.menuId, productId: product.id });
    const periodId = (
      await saveMenuPeriod(tx, departmentId, {
        name: "Lunch",
        menuId: f.menuId,
        staffMenuIds: [],
        colour: "blue",
      })
    ).id;
    const ranges = [{ periodId, startsAt: "12:00", endsAt: "16:00" }];
    await replaceMenuWeek(
      tx,
      departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({ weekday, slots: weekday === 1 ? ranges : [] })),
      new Date("2026-10-10T10:00:00Z"),
      1,
    );
    const [station] = await tx
      .insert(kitchenStations)
      .values({ ...cfg, name: "Cocktails" })
      .returning();
    await setRoutingCell(
      tx,
      { row: { kind: "category", categoryId: f.categoryId }, zoneId: f.zoneId },
      { kind: "station", stationId: station!.id },
    );
    return {
      stationId: station!.id,
      departmentId,
      ranges: [{ periodId, startsAt: "12:00", endsAt: "16:00" }],
    };
  });
  const response = await send(
    f.app,
    "GET",
    `/management-api/venue-service/stations/${expected.stationId}/service-times?from=2026-10-12&to=2026-10-12`,
    f.supervisorCookie,
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    days: [
      {
        date: "2026-10-12",
        departments: [{ departmentId: expected.departmentId, ranges: expected.ranges }],
      },
    ],
  });
});

it("accepts a default-station preview for an active station only", async () => {
  const f = await fixture();
  const path = "/management-api/venue-service/routing/preview";
  const target = { kind: "station", stationId: f.stationId };
  const result = await send(f.app, "POST", path, f.managerCookie, { kind: "default", target });
  expect(result.status).toBe(200);

  const noStation = await send(f.app, "POST", path, f.managerCookie, {
    kind: "default",
    target: { kind: "no_preparation" },
  });
  expect(noStation.status).toBe(400);
  expect(await noStation.json()).toMatchObject({ error: { code: "management.request_invalid" } });

  const gone = await send(f.app, "POST", path, f.managerCookie, {
    kind: "default",
    target: { ...target, stationId: randomUUID() },
  });
  expect(await gone.json()).toMatchObject({ error: { code: "route.station_inactive" } });
});

describe("folder routing preview route", () => {
  const path = "/management-api/venue-service/routing/product-items-preview";
  it("lets a menu-only manager read a preview but cannot change routing", async () => {
    const f = await fixture();
    await db.run(
      sql`update roles set permissions = ${JSON.stringify(["menu.manage"])} where built_in_key = 'manager'`,
    );
    const change = {
      kind: "move",
      selection: { productIds: [], categoryIds: [f.categoryId] },
      to: null,
    };
    const before = await db.select().from(routingCells);
    const lastSeen = new Date(Date.now() - 60_000).toISOString();
    await db.run(sql`update dashboard_sessions set last_seen_at = ${lastSeen}`);
    const response = await send(f.app, "POST", path, f.managerCookie, change);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      moves: [],
      stations: [{ id: f.stationId, name: "Terrace bar" }],
      periods: [],
    });
    expect(await db.all(sql`select distinct last_seen_at from dashboard_sessions`)).toEqual([
      { last_seen_at: lastSeen },
    ]);
    const mutation = await send(f.app, "POST", path, f.managerCookie, {
      ...change,
      target: { kind: "no_preparation" },
    });
    expect(mutation.status).toBe(400);
    expect(await mutation.json()).toMatchObject({ error: { code: "management.request_invalid" } });
    const write = await send(
      f.app,
      "PUT",
      "/management-api/venue-service/routing/cell",
      f.managerCookie,
      {
        address: { row: { kind: "category", categoryId: f.categoryId }, zoneId: null },
        target: { kind: "no_preparation" },
      },
    );
    expect(write.status).toBe(403);
    expect(await write.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect(await db.select().from(routingCells)).toEqual(before);
  });
  it("refuses missing authority and invalid folder-change bodies", async () => {
    const f = await fixture();
    const change = {
      kind: "move",
      selection: { productIds: [], categoryIds: [f.categoryId] },
      to: null,
    };
    for (const [cookie, status, code] of [
      [undefined, 401, "management_session.required"],
      [f.staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const response = await send(f.app, "POST", path, cookie, change);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    for (const invalid of [
      { kind: "delete", selection: change.selection, contents: "move_up" },
      { ...change, selection: { productIds: [], categoryIds: ["invalid"] } },
      { ...change, kind: "cell" },
    ]) {
      const response = await send(f.app, "POST", path, f.managerCookie, invalid);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid" },
      });
    }
  });
});

describe("table ordering", () => {
  const url = "/management-api/venue-service/table-ordering";

  it("leaves a pay-first room off when its new department cannot take phone payments", async () => {
    const fx = await settingsFixture(async () => false);
    const target = await withTransaction(db, (tx) => createDepartment(tx, { name: "Outside" }));
    await db.update(departments).set({ phoneOrders: true }).where(eq(departments.id, target.id));
    await db.update(floorZones).set({ tablePayFirst: true }).where(eq(floorZones.id, fx.zoneId));
    const move = await send(
      fx.app,
      "PUT",
      "/management-api/venue-service/zones/" + fx.zoneId,
      fx.managerCookie,
      { departmentId: target.id },
    );
    expect(move.status).toBe(204);
    expect(await (await send(fx.app, "GET", url, fx.managerCookie)).json()).toMatchObject([
      { id: fx.zoneId, mode: "off" },
    ]);
  });

  it("inherits ordering except in a pay-first room without phone payment until explicitly reset", async () => {
    let available = false;
    const fx = await settingsFixture(async () => available);
    const save = (phoneOrders: boolean, zones?: unknown[]) =>
      send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        phoneOrders,
        phonePayment: true,
        zones,
      });
    const read = async () => (await send(fx.app, "GET", url, fx.managerCookie)).json();
    const zone = {
      id: fx.zoneId,
      name: "Terrace",
      ...zoneSettings,
      orderStart: "table",
      tablePayFirst: true,
    };
    expect((await save(true)).status).toBe(200);
    expect(await read()).toMatchObject([{ mode: "on", phonePayment: true }]);
    expect((await save(true, [zone])).status).toBe(400);
    expect((await save(false, [zone])).status).toBe(200);
    expect((await save(true, [{ ...zone, tableOrdering: null }])).status).toBe(200);
    expect(await read()).toMatchObject([{ mode: "off" }]);
    expect((await save(true, [{ ...zone, tableOrdering: "on" }])).status).toBe(400);
    available = true;
    expect((await save(false)).status).toBe(200);
    expect((await save(true)).status).toBe(200);
    expect(await read()).toMatchObject([{ mode: "off" }]);
    expect((await save(true, [{ ...zone, tableOrdering: null }])).status).toBe(200);
    expect(await read()).toMatchObject([{ mode: "on", phonePayment: true }]);
  });

  it("checks each room's payment choice when enabling phone orders", async () => {
    const fx = await settingsFixture(async () => true);
    const zone = {
      id: fx.zoneId,
      name: "Terrace",
      ...zoneSettings,
      orderStart: "table",
      tablePayFirst: true,
    };
    const save = (phoneOrders: boolean, phonePayment: boolean, override: boolean | null) =>
      send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        phoneOrders,
        phonePayment,
        zones: [{ ...zone, phonePayment: override, tableOrdering: null }],
      });
    expect((await save(false, true, false)).status).toBe(200);
    expect(await (await send(fx.app, "GET", url, fx.managerCookie)).json()).toMatchObject([
      { phonePayment: false },
    ]);
    const enabled = await save(true, true, false);
    expect(enabled.status).toBe(200);
    expect((await enabled.json()).zones).toContainEqual(
      expect.objectContaining({ id: fx.zoneId, tableOrdering: "off" }),
    );
    expect((await save(true, true, false)).status).toBe(400);
    expect((await save(true, false, true)).status).toBe(200);
    expect(await (await send(fx.app, "GET", url, fx.managerCookie)).json()).toMatchObject([
      { phonePayment: true },
    ]);
    expect((await save(true, false, null)).status).toBe(400);
  });

  it("refuses to leave a pay-first room taking orders when a partial save disables payment", async () => {
    let available = true;
    const fx = await settingsFixture(async () => available);
    const zone = { id: fx.zoneId, name: "Terrace", ...zoneSettings, orderStart: "table" };
    const save = (phonePayment: boolean, zones?: unknown[]) =>
      send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        phoneOrders: true,
        phonePayment,
        zones,
      });
    expect((await save(true, [{ ...zone, tablePayFirst: true }])).status).toBe(200);
    available = false;
    expect((await save(true)).status).toBe(200);
    const edited = { ...zone, name: "Patio", tablePayFirst: true, approveEveryOrder: true };
    const saved = await save(true, [edited]);
    expect(saved.status).toBe(200);
    expect((await saved.json()).zones).toContainEqual(
      expect.objectContaining({ name: "Patio", approveEveryOrder: true }),
    );
    available = true;
    const conflict = await save(false);
    expect(conflict.status).toBe(400);
    expect(await conflict.json()).toMatchObject({ error: { params: { zoneId: fx.zoneId } } });
    expect((await save(false, [zone])).status).toBe(400);
    expect((await settingsSnapshot(fx)).model.phoneByDepartment[fx.departmentId]).toMatchObject({
      phonePayment: true,
    });
    expect((await save(true, [{ ...zone, orderStart: "counter" }])).status).toBe(200);
    const back = await save(true, [{ ...zone, tablePayFirst: false }]);
    expect((await back.json()).salePolicies.zones).toContainEqual(
      expect.objectContaining({ zoneId: fx.zoneId, tablePayFirst: false }),
    );
  });

  function order(
    fx: Awaited<ReturnType<typeof settingsFixture>>,
    tableOrdering: string,
    extra: object = {},
    cookie = fx.managerCookie,
  ) {
    const room = { ...zoneSettings, id: fx.zoneId, name: "Terrace", orderStart: "table" };
    const zone = { ...room, tableOrdering, ...extra };
    return send(fx.app, "PUT", fx.departmentPath, cookie, { ...departmentSettings, zones: [zone] });
  }
  it("excludes counter zones and refuses to enable table ordering there", async () => {
    const fx = await settingsFixture();
    const { app, managerCookie, zoneId } = fx;
    await db.update(floorZones).set({ orderStart: "counter" }).where(eq(floorZones.id, zoneId));
    expect(await (await send(app, "GET", url, managerCookie)).json()).toEqual([]);
    expect((await order(fx, "on", { orderStart: "counter" })).status).toBe(400);
  });

  it("limits reading and changing the area to venue configuration and saves only available ways", async () => {
    const fx = await settingsFixture();
    const { app, managerCookie, staffCookie, zoneId } = fx;
    const save = (mode: string, cookie = managerCookie) => order(fx, mode, {}, cookie);
    for (const cookie of [managerCookie, staffCookie])
      expect((await send(app, "PUT", url + "/" + zoneId, cookie, { mode: "on" })).status).toBe(404);
    const read = async () => (await send(app, "GET", url, managerCookie)).json();
    expect((await send(app, "GET", url, staffCookie)).status).toBe(403);
    expect((await save("on", staffCookie)).status).toBe(403);
    for (const invalid of ["unknown", "once_seated", "on_their_own"])
      expect((await save(invalid)).status).toBe(400);
    const area = {
      id: zoneId,
      name: "Terrace",
      tablePayFirst: false,
      phonePayment: false,
      deviceId: null,
      devices: [],
    };
    expect(await read()).toEqual([{ ...area, mode: "off" }]);
    expect((await save("on")).status).toBe(200);
    expect(await read()).toEqual([{ ...area, mode: "on" }]);
    expect((await save("off")).status).toBe(200);
    expect(await read()).toEqual([{ ...area, mode: "off" }]);
  });

  async function diningTills() {
    const fx = await settingsFixture();
    const [profile] = await seedDeviceProfiles(db, {
      name: "Dining",
      formFactor: "pos",
      capabilities: ["take-orders"],
    });
    const tills = await Promise.all(
      ["Bar", "Door"].map(
        async (label) => (await seedDevice(db, { label, profileId: profile!.id })).deviceId,
      ),
    );
    const zone = { id: fx.zoneId, name: "Garden", ...zoneSettings, orderStart: "table" };
    const save = (orderDeviceIds: unknown, override: unknown) =>
      send(fx.app, "PUT", fx.departmentPath, fx.managerCookie, {
        ...departmentSettings,
        orderDeviceIds,
        zones: [{ ...zone, orderDeviceIds: override }],
      });
    return { fx, profile, tills, zone, save };
  }

  it("drops former till choices when the last table room becomes a counter", async () => {
    const { fx, tills, zone, save } = await diningTills();
    expect((await save(tills, tills)).status).toBe(200);
    zone.orderStart = "counter";
    expect((await save(tills, tills)).status).toBe(200);
    const model = (await settingsSnapshot(fx)).model;
    expect(model.phoneByDepartment[fx.departmentId].orderDeviceIds).toEqual([]);
  });

  it("saves eligible tills by department and distinguishes Any till from inheritance", async () => {
    const { fx, profile, tills, zone, save } = await diningTills();
    expect((await save(tills, [])).status).toBe(200);
    const { model } = await settingsSnapshot(fx);
    expect(model.phoneByDepartment[fx.departmentId].orderDeviceIds).toEqual(tills);
    expect(model.zones).toContainEqual(
      expect.objectContaining({ id: fx.zoneId, orderDeviceIds: [] }),
    );
    expect((await save(undefined, [tills[0]])).status).toBe(200);
    expect((await save(undefined, null)).status).toBe(200);
    const reset = (await settingsSnapshot(fx)).model;
    expect(reset.phoneByDepartment[fx.departmentId].orderDeviceIds).toEqual(tills);
    expect(reset.zones).toContainEqual(
      expect.objectContaining({ id: fx.zoneId, orderDeviceIds: null }),
    );
    expect((await save(["missing"], null)).status).toBe(400);
    expect((await save(tills, ["missing"])).status).toBe(400);
    expect((await save(tills, "any")).status).toBe(400);
    zone.orderStart = "counter";
    expect((await save([], tills)).status).toBe(400);
    zone.orderStart = "table";
    expect((await save(tills, tills)).status).toBe(200);
    await withTransaction(db, async (tx) => {
      const other = await createDepartment(tx, { name: "Outside" });
      const room = await createServiceZone(tx, {
        name: "Patio",
        departmentId: other.id,
        orderStart: "table",
      });
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId: other.id,
        allowedZoneIds: [room.id],
        startingZoneId: room.id,
      });
    });
    const updated = (await settingsSnapshot(fx)).model;
    expect(updated.phoneByDepartment[fx.departmentId].orderDeviceIds).toEqual([]);
    expect(updated.zones).toContainEqual(
      expect.objectContaining({ id: fx.zoneId, orderDeviceIds: [] }),
    );
  });

  it("keeps an optional order till across mode edits and checks its room on every read and save", async () => {
    const fx = await settingsFixture();
    const { app, managerCookie, staffCookie, zoneId, departmentId } = fx;
    const [profile] = await seedDeviceProfiles(db, {
      name: "Counter tills",
      formFactor: "pos",
      capabilities: ["take-orders"],
    });
    const { deviceId } = await seedDevice(db, { label: "Bar", profileId: profile!.id });
    const other = await seedDevice(db, { label: "Clock" });
    const read = async () => (await send(app, "GET", url, managerCookie)).json();
    const save = (id: string | null, cookie = managerCookie) =>
      order(fx, "on", { orderDeviceIds: id ? [id] : [] }, cookie);
    expect((await save(deviceId, staffCookie)).status).toBe(403);
    expect((await save(deviceId)).status).toBe(200);
    const invalid = await save(other.deviceId);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "orderDeviceIds" } },
    });
    expect((await order(fx, "off")).status).toBe(200);
    const devices = [{ id: deviceId, name: "Bar", profile: "Counter tills" }];
    expect(await read()).toMatchObject([{ mode: "off", deviceId, devices }]);
    expect((await save(null)).status).toBe(200);
    expect(await read()).toMatchObject([{ mode: "on", deviceId: null, devices }]);
    expect((await save(deviceId)).status).toBe(200);
    await withTransaction(db, async (tx) => {
      const room = await createServiceZone(tx, { name: "Dining room", departmentId });
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId,
        allowedZoneIds: [room.id],
        startingZoneId: room.id,
      });
    });
    expect(await read()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: zoneId, deviceId: null, devices: [] }),
        expect.objectContaining({ name: "Dining room", deviceId: null, devices }),
      ]),
    );
    expect((await save(deviceId)).status).toBe(400);
  });

  it("clears ordering only when the zone switches to counter service", async () => {
    const fx = await settingsFixture();
    const change = async (target: string, value: string, expected = 204) => {
      const path = "/management-api/venue-service/" + target + "/sale-policy/orderStart";
      expect((await send(fx.app, "PATCH", path, fx.managerCookie, { value })).status).toBe(
        expected,
      );
    };
    const zone = "zones/" + fx.zoneId;
    const mode = async () => (await send(fx.app, "GET", url, fx.managerCookie)).json();
    expect((await order(fx, "on")).status).toBe(200);
    await change("departments/" + fx.departmentId, "counter", 400);
    expect(await mode()).toMatchObject([{ mode: "on" }]);
    await change(zone, "counter");
    expect(await mode()).toEqual([]);
    await change(zone, "table");
    expect(await mode()).toMatchObject([{ mode: "off" }]);
  });

  it.each(["settings", "service-settings"])(
    "phone orders and pay before sending enable in either order via %s",
    async (route) => {
      const fx = await settingsFixture(async () => true);
      await db
        .update(departments)
        .set({ phonePayment: true })
        .where(eq(departments.id, fx.departmentId));
      const enable = () => order(fx, "on");
      const payment = () =>
        send(
          fx.app,
          "PUT",
          `/management-api/venue-service/zones/${fx.zoneId}/${route}`,
          fx.managerCookie,
          {
            ...(route === "settings" ? { name: "Terrace" } : {}),
            orderStart: "table",
            paidWhen: null,
            collectionNumber: null,
            tablePayFirst: true,
          },
        );
      for (const change of route === "settings" ? [enable, payment] : [payment, enable])
        expect((await change()).status).toBe(change === payment ? 204 : 200);
      expect(await (await send(fx.app, "GET", url, fx.managerCookie)).json()).toMatchObject([
        { id: fx.zoneId, mode: "on", tablePayFirst: true },
      ]);
    },
  );

  it("refuses ordering in a pay-before-sending area without phone payment and omits counter areas", async () => {
    const fx = await settingsFixture();
    const policy = (orderStart: string, tablePayFirst: boolean) =>
      send(fx.app, "PUT", fx.zonePath, fx.managerCookie, {
        orderStart,
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst,
      });
    const enable = () => order(fx, "on");
    const read = async () => (await send(fx.app, "GET", url, fx.managerCookie)).json();
    expect((await enable()).status).toBe(200);
    const conflict = await policy("table", true);
    expect(conflict.status).toBe(400);
    expect(await conflict.json()).toMatchObject({
      error: { params: { field: "tablePayFirst", reason: "tableOrdering" } },
    });
    expect((await order(fx, "off")).status).toBe(200);
    expect((await policy("table", true)).status).toBe(204);
    expect((await enable()).status).toBe(400);
    expect(await read()).toEqual([expect.objectContaining({ mode: "off", tablePayFirst: true })]);
    expect((await policy("counter", false)).status).toBe(204);
    expect(await read()).toEqual([]);
    expect((await order(fx, "on", { orderStart: "counter" })).status).toBe(400);
  });
});

it("keeps the full department settings unavailable to supervisors", async () => {
  const fx = await fixture();
  const response = await send(fx.app, "GET", "/management-api/venue-service", fx.supervisorCookie);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
  });
});
