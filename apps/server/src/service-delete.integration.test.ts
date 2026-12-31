import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { unusedBookingAdvances } from "@waitron/module/src/testing/booking-advances.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { seedDeviceProfiles, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { startManagementSession, persons, registerModulePermissions } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountManagementApi } from "./management-api.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";
import { eq, inArray, sql, and } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bookings, BOOKINGS_ROUTES, BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import {
  menus,
  diningTables,
  floorPlanPlacements,
  floorPlanSets,
  floorPlanTables,
  tableTypes,
  floorResetTables,
  tableInService,
  floorPlans,
  floorZones,
  parties,
  partyTables,
  readSettings,
  withTransaction,
  workingOrders,
  type Transaction,
  todayColumns,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  VENUE_SERVICE_ROUTES,
  VENUE_SERVICE_PERMISSIONS,
  createDepartment,
  createServiceZone,
  departments,
  addFloorPlanSet,
  menuPeriods,
  departmentTransferRequests,
  requestDepartmentTransfer,
  readDepartmentDeleteImpact,
  deleteDepartment,
  deleteZone,
  setProfileServiceScope,
  setDepartmentTransferSettings,
} from "@waitron/venue-service";
import { ALL_MODULES, enabledFloorAnnotators, enabledTableRemovals } from "./modules.js";
import { finishTable, leaveTables, moduleCoreServices } from "./testing/party-close-fixture.js";
import {
  cashContribution,
  commandFor,
  counterOrder,
  pricedInZone,
  orderForParty,
  join,
  seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { createTable } from "./testing/live-table.js";
import { readLayout, saveLayout } from "./floor-plan.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { handOverOrder } from "./working-order-counter.js";
import { parkOrder } from "./working-order-open.js";
import { catchUpZone, ensureToday, resetZone } from "./floor-today-store.js";
import { paySavedBillInCash } from "./testing/bill-payment-fixture.js";
import { WorkforceBackend } from "@waitron/workforce";
import { seedFinishedDrawer } from "./testing/drawer-history-fixture.js";
import { jobOrigin } from "@waitron/shared";
import { DEPARTMENT_PRINTERS, saveDepartmentReceiptPrinter } from "./department-printers.js";
import { receiptPrinter } from "./testing/venue-printing.js";

const NOW = new Date("2026-10-11T12:00:00Z");
const BOOKABLE_PLACEMENT = { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 } as const;
let venue: PartyVenue;
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
beforeEach(async () => {
  venue = await setupPartyVenue(suite.db);
  await run((tx) => ensureOperator(tx, venue.operator.personId));
});

const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(venue.db, body);
async function snapshot(tx: Transaction) {
  return {
    departments: await tx.select().from(departments),
    zones: await tx.select().from(floorZones),
    tables: await tx.select().from(diningTables),
    plans: await tx.select().from(floorPlans),
    planTables: await tx.select().from(floorPlanTables),
    bookings: await tx.select().from(bookings),
    parties: await tx.select().from(parties),
    partyTables: await tx.select().from(partyTables),
    orders: await tx.select().from(workingOrders),
  };
}
const core = () => moduleCoreServices(venue.cfg, enabledTableRemovals(ALL_MODULES), () => NOW);

async function target() {
  return run(async (tx) => {
    const department = await createDepartment(tx, {
      name: randomUUID(),
    });
    await seedDepartmentReceipt(tx, department.id, { operationDescription: "Restaurante" });
    const zone = await createServiceZone(tx, {
      name: randomUUID(),
      departmentId: department.id,
    });
    const table = await createTable(tx, { label: randomUUID(), zoneId: zone.id });
    return { departmentId: department.id, zoneId: zone.id, tableId: table.id };
  });
}

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

describe("real module floor deletion", () => {
  it.each([true, false])(
    "protects a department with a Waitron booking, assigned %s",
    async (assigned) => {
      const { departmentId, tableId } = assigned
        ? await target()
        : {
            departmentId: (await run((tx) => createDepartment(tx, { name: randomUUID() }))).id,
            tableId: null,
          };
      const bookingId = await run(async (tx) =>
        seedBooking(tx, {
          ...(await bookingSlot(tx, "2026-10-12", "20:00")),
          departmentId,
          chosenBy: "waitron",
          tableId,
          partySize: 2,
          contactName: "Guest",
          createdBy: venue.operator.personId,
        }),
      );
      const service = core().floorDeletion;
      const impact = await run((tx) => readDepartmentDeleteImpact(tx, service, departmentId, NOW));
      expect(impact.refusals).toContainEqual({
        code: "department.booked",
        params: { departmentId },
        targets: [{ id: bookingId, name: "Guest", booking: { date: "2026-10-12", time: "20:00" } }],
      });
      const remove = () => run((tx) => deleteDepartment(tx, service, departmentId, NOW));
      await expect(remove()).rejects.toMatchObject({ code: "department.booked" });
      await run((tx) =>
        tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, bookingId)),
      );
      expect((await remove()).refusals).toEqual([]);
    },
  );

  it.each(["booked", "requested"] as const)("refuses a table with a %s party", async (status) => {
    const f = await target();
    const bookingId = await run(async (tx) =>
      seedBooking(tx, {
        ...(await bookingSlot(tx, "2026-10-12", "20:00:00")),
        partySize: 2,
        contactName: "Guest",
        status,
        tableId: f.tableId,
        createdBy: venue.operator.personId,
      }),
    );
    const service = core().floorDeletion;
    const impact = await run((tx) => readDepartmentDeleteImpact(tx, service, f.departmentId, NOW));
    expect(impact.refusals).toContainEqual(expect.objectContaining({ code: "table.booked" }));
    await expect(
      run((tx) => deleteDepartment(tx, service, f.departmentId, NOW)),
    ).rejects.toMatchObject({ code: "table.booked" });
    expect(
      (await run((tx) => tx.select().from(bookings).where(eq(bookings.id, bookingId)))).length,
    ).toBe(1);
    expect(
      (
        await run((tx) => tx.select().from(departments).where(eq(departments.id, f.departmentId)))
      )[0]?.active,
    ).toBe(true);
  });

  it("removes a deleted department's types and keeps its neighbour's", async () => {
    const gone = await target();
    const kept = await target();
    const types = (id: string) =>
      run((tx) => tx.select().from(tableTypes).where(eq(tableTypes.departmentId, id)));
    const originals = await types(gone.departmentId);
    expect(originals).toHaveLength(3);
    await run((tx) =>
      tx.insert(floorPlanTables).values({
        zoneId: gone.zoneId,
        label: "Bench",
        typeId: originals[0]!.id,
        seats: originals[0]!.seats,
      }),
    );
    await run((tx) => deleteDepartment(tx, core().floorDeletion, gone.departmentId, NOW));
    expect(await types(gone.departmentId)).toEqual([]);
    expect(await types(kept.departmentId)).toHaveLength(3);
  });

  it("deleting a department removes its sets", async () => {
    const f = await target();
    const service = core().floorDeletion;
    const { standard, dinner } = await run(async (tx) => {
      const standard = (await defaultLayout(tx, f.zoneId)).setId;

      const dinner = await addFloorPlanSet(tx, { departmentId: f.departmentId, name: "Dinner" });
      const [menu] = await tx.insert(menus).values({ name: "Menu" }).returning();
      await tx.insert(menuPeriods).values([
        { departmentId: f.departmentId, name: "Lunch", menuId: menu!.id, floorPlanSetId: standard },
        { departmentId: f.departmentId, name: "Dinner", menuId: menu!.id, floorPlanSetId: dinner },
      ]);
      return { standard, dinner };
    });
    await run((tx) =>
      saveLayout(
        tx,
        enabledTableRemovals(ALL_MODULES),
        { setId: dinner, zoneId: f.zoneId },
        { revision: 0, tables: [] },
        NOW,
      ),
    );
    const setIds = [standard, dinner];
    expect(
      await run((tx) => tx.select().from(floorPlans).where(inArray(floorPlans.setId, setIds))),
    ).not.toEqual([]);

    const impact = await run((tx) => readDepartmentDeleteImpact(tx, service, f.departmentId, NOW));
    expect(impact.removes).toContainEqual(
      expect.objectContaining({ key: "floor_plan_sets", count: 2 }),
    );

    await run((tx) => deleteDepartment(tx, service, f.departmentId, NOW));

    const after = await run(async (tx) => ({
      periods: await tx
        .select()
        .from(menuPeriods)
        .where(inArray(menuPeriods.floorPlanSetId, setIds)),
      links: await tx
        .select()
        .from(floorPlanSets)
        .where(eq(floorPlanSets.departmentId, f.departmentId)),
      sets: await tx.select().from(floorPlanSets).where(inArray(floorPlanSets.id, setIds)),
      plans: await tx.select().from(floorPlans).where(inArray(floorPlans.setId, setIds)),
    }));
    expect(after).toEqual({ periods: [], links: [], sets: [], plans: [] });
  });

  it("deleting a department removes its receipt printer choice, and deleting a zone does not", async () => {
    const gone = await target();
    const kept = await target();
    const { id } = await receiptPrinter(venue);
    await run(async (tx) => {
      for (const { departmentId } of [gone, kept])
        await saveDepartmentReceiptPrinter(tx, departmentId, id, null);
    });
    await run((tx) => deleteDepartment(tx, core().floorDeletion, gone.departmentId, NOW));
    await run((tx) => deleteZone(tx, core().floorDeletion, kept.zoneId, NOW));
    expect((await run((tx) => readSettings(tx, DEPARTMENT_PRINTERS))).doc).toEqual({
      receiptPrinterIds: { [kept.departmentId]: id },
    });
  });

  it("rechecks a booking committed after preview when deletion reaches the write queue", async () => {
    const f = await target();
    const service = core().floorDeletion;
    expect(
      (await run((tx) => readDepartmentDeleteImpact(tx, service, f.departmentId, NOW))).refusals,
    ).toEqual([]);
    const held = gate();
    const release = gate();
    const booking = run(async (tx) => {
      const id = await seedBooking(tx, {
        ...(await bookingSlot(tx, "2026-10-12", "20:00:00")),
        partySize: 2,
        contactName: "Queued guest",
        tableId: f.tableId,
        createdBy: venue.operator.personId,
      });
      held.open();
      await release.wait;
      return { id, snapshot: await snapshot(tx) };
    });
    await held.wait;
    const queued = vi.spyOn(venue.db, "withWriteLock");
    let entered = false;
    const deletion = run(async (tx) => {
      entered = true;
      return deleteDepartment(tx, service, f.departmentId, NOW);
    });
    expect(queued).toHaveBeenCalledTimes(1);
    queued.mockRestore();
    expect(entered).toBe(false);
    release.open();
    const booked = await booking;
    await expect(deletion).rejects.toMatchObject({ code: "table.booked" });
    expect(entered).toBe(true);
    expect(
      (await run((tx) => tx.select().from(bookings).where(eq(bookings.id, booked.id)))).length,
    ).toBe(1);
    expect(await run(snapshot)).toEqual(booked.snapshot);
    expect(
      (await run((tx) => tx.select().from(diningTables).where(eq(diningTables.id, f.tableId))))
        .length,
    ).toBe(1);
    expect(
      (await run((tx) => tx.select().from(floorZones).where(eq(floorZones.id, f.zoneId))))[0]
        ?.active,
    ).toBe(true);
    expect(
      (
        await run((tx) => tx.select().from(departments).where(eq(departments.id, f.departmentId)))
      )[0]?.active,
    ).toBe(true);
  });

  it("queues deletion after seating and preserves the whole target on refusal", async () => {
    const f = await target();
    const service = core().floorDeletion;
    expect(
      (await run((tx) => readDepartmentDeleteImpact(tx, service, f.departmentId, NOW))).refusals,
    ).toEqual([]);
    const held = gate();
    const release = gate();
    const writer = run(async (tx) => {
      const seated = await core().seatTable(tx, {
        tableIds: [f.tableId],
        guestCount: 2,
        operatorId: venue.operator.personId,
      });
      held.open();
      await release.wait;
      return { ...seated, snapshot: await snapshot(tx) };
    });
    await held.wait;
    const queued = vi.spyOn(venue.db, "withWriteLock");
    let entered = false;
    const deletion = run(async (tx) => {
      entered = true;
      return deleteDepartment(tx, service, f.departmentId, NOW);
    });
    expect(queued).toHaveBeenCalledTimes(1);
    queued.mockRestore();
    expect(entered).toBe(false);
    release.open();
    const seated = await writer;
    await expect(deletion).rejects.toMatchObject({ code: "zone.table_in_use" });
    expect(entered).toBe(true);
    expect(await run(snapshot)).toEqual(seated.snapshot);
    expect(
      (await run((tx) => tx.select().from(diningTables).where(eq(diningTables.id, f.tableId))))
        .length,
    ).toBe(1);
    expect(
      (await run((tx) => tx.select().from(floorZones).where(eq(floorZones.id, f.zoneId))))[0]
        ?.active,
    ).toBe(true);
    expect(
      (
        await run((tx) => tx.select().from(departments).where(eq(departments.id, f.departmentId)))
      )[0]?.active,
    ).toBe(true);
    expect(seated.partyId).toBeTruthy();
  });

  it("queues seating and a master-plan save behind deletion, then refuses both", async () => {
    const f = await target();
    const profileId = await run(
      async (tx) =>
        (await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" }))[0]!.id,
    );
    const layout = await run((tx) => defaultLayout(tx, f.zoneId));
    const service = core().floorDeletion;
    const held = gate();
    const release = gate();
    const deletion = run(async (tx) => {
      let impact;
      try {
        impact = await deleteDepartment(tx, service, f.departmentId, NOW);
      } finally {
        held.open();
      }
      await release.wait;
      return impact;
    });
    await held.wait;
    const queued = vi.spyOn(venue.db, "withWriteLock");
    let enteredSeat = false;
    let enteredSave = false;
    let enteredProfile = false;
    const seat = run(async (tx) => {
      enteredSeat = true;
      return core().seatTable(tx, {
        tableIds: [f.tableId],
        guestCount: 1,
        operatorId: venue.operator.personId,
      });
    });
    const save = run(async (tx) => {
      enteredSave = true;
      return saveLayout(
        tx,
        enabledTableRemovals(ALL_MODULES),
        layout,
        { revision: 0, tables: [] },
        NOW,
      );
    });
    const profile = run(async (tx) => {
      enteredProfile = true;
      return setProfileServiceScope(tx, profileId, {
        departmentId: f.departmentId,
        allowedZoneIds: [f.zoneId],
        startingZoneId: f.zoneId,
      });
    });
    expect(queued).toHaveBeenCalledTimes(3);
    queued.mockRestore();
    expect(enteredSeat).toBe(false);
    expect(enteredSave).toBe(false);
    expect(enteredProfile).toBe(false);
    release.open();
    await deletion;
    await expect(seat).rejects.toMatchObject({ code: "table.not_found" });
    await expect(save).rejects.toMatchObject({ code: "zone.not_found" });
    await expect(profile).rejects.toMatchObject({ code: "device_profile.access_invalid" });
    expect(enteredSeat).toBe(true);
    expect(enteredSave).toBe(true);
    expect(enteredProfile).toBe(true);
  });

  it("queues a counter order behind zone deletion and leaves no orphan order", async () => {
    const zoneId = venue.counter.zoneId;
    const before = await run((tx) => tx.select().from(workingOrders));
    const held = gate();
    const release = gate();
    const service = core().floorDeletion;
    const deletion = run(async (tx) => {
      let impact;
      try {
        impact = await deleteZone(tx, service, zoneId, NOW);
      } finally {
        held.open();
      }
      await release.wait;
      return impact;
    });
    await held.wait;
    const queued = vi.spyOn(venue.db, "withWriteLock");
    const order = counterOrder(venue, "Paella");
    expect(queued).toHaveBeenCalledTimes(1);
    queued.mockRestore();
    release.open();
    await deletion;
    await expect(order).rejects.toMatchObject({ code: "service_zone.not_found" });
    expect(await run((tx) => tx.select().from(workingOrders))).toEqual(before);
  });

  it("queues transfer creation behind department deletion and leaves no request", async () => {
    const f = await target();
    const tabId = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id: tabId,
      zoneId: venue.tables.zoneId,
      lines: [{ menuItemId: venue.item("Paella"), quantity: "1" }],
      operatorId: venue.operator.personId,
    });
    const [source] = await run((tx) =>
      tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, venue.tables.zoneId)),
    );
    const before = await run((tx) => tx.select().from(departmentTransferRequests));
    const held = gate();
    const release = gate();
    const deletion = run(async (tx) => {
      let impact;
      try {
        impact = await deleteDepartment(tx, core().floorDeletion, f.departmentId, NOW);
      } finally {
        held.open();
      }
      await release.wait;
      return impact;
    });
    await held.wait;
    const queued = vi.spyOn(venue.db, "withWriteLock");
    let entered = false;
    const transfer = run(async (tx) => {
      entered = true;
      return requestDepartmentTransfer(tx, tabId, f.departmentId, {
        departmentId: source!.departmentId,
        personId: venue.operator.personId,
      });
    });
    expect(queued).toHaveBeenCalledTimes(1);
    queued.mockRestore();
    expect(entered).toBe(false);
    release.open();
    await deletion;
    await expect(transfer).rejects.toMatchObject({ code: "department.not_found" });
    expect(entered).toBe(true);
    expect(await run((tx) => tx.select().from(departmentTransferRequests))).toEqual(before);
  });
});

registerModulePermissions(VENUE_SERVICE_PERMISSIONS);
registerModulePermissions(BOOKINGS_PERMISSIONS);
async function mounted() {
  const app = new Hono();
  const cookie = await run(async (tx) => {
    const [admin] = await tx.select().from(persons).where(eq(persons.email, "owner@example.test"));
    const session = await startManagementSession(tx, { method: "password", personId: admin!.id });
    return `${MANAGEMENT_COOKIE}=${session.token}`;
  });
  const removals = enabledTableRemovals(ALL_MODULES);
  mountManagementApi(
    app,
    {
      db: venue.db,
      cfg: venue.cfg,
      venueCfg: venue.cfg,
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
      tableRemovals: removals,
    },
    () => {},
  );
  const routeCore = () => ({
    ...core(),
    bookingAdvances: { ...unusedBookingAdvances(), withIssuance: withTransaction },
  });
  VENUE_SERVICE_ROUTES.mount(app, { db: venue.db, cfg: venue.cfg, core: routeCore() }, () => {});
  BOOKINGS_ROUTES.mount(app, { db: venue.db, cfg: venue.cfg, core: routeCore() }, () => {});
  const request = async (method: string, id: string, kind: "zone" | "department" = "department") =>
    app.request(
      `${kind === "zone" ? "/management-api/zones" : "/management-api/venue-service/departments"}/${id}${method === "GET" ? "/delete-impact" : ""}`,
      { method, headers: { cookie } },
    );
  const book = async (tableId: string, bookingDate = "2099-01-01") =>
    app.request("/management-api/bookings", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        bookingDate,
        bookingTime: "20:00",
        partySize: 2,
        contactName: "Queued guest",
        tableId,
      }),
    });
  const cancel = (id: string) =>
    app.request(`/management-api/bookings/${id}/cancel`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ payments: [] }),
    });
  const diary = (date: string) =>
    app.request(`/management-api/bookings?date=${date}`, { headers: { cookie } });
  const tables = () => app.request("/management-api/tables", { headers: { cookie } });
  return { request, book, cancel, diary, tables };
}
async function completeSnapshot(tx: Transaction) {
  const tables = await tx.execute<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != 'dashboard_sessions' order by name`,
  );
  const result: Record<string, unknown[]> = {};
  for (const { name } of tables.rows)
    result[name] = (
      await tx.execute(sql`select * from ${sql.identifier(name)} order by rowid`)
    ).rows;
  return result;
}
function queueSignal() {
  const queued = gate();
  const original = venue.db.withWriteLock.bind(venue.db);
  const spy = vi.spyOn(venue.db, "withWriteLock").mockImplementation((body) => {
    queued.open();
    return original(body);
  });
  return { queued: queued.wait, restore: () => spy.mockRestore() };
}

describe("mounted authenticated service deletion races", () => {
  it.each(["booking", "seating", "counter", "profile", "transfer", "master"] as const)(
    "HTTP deletion rechecks a queued %s writer after preview",
    async (kind) => {
      const f = await target();
      const { request, book } = await mounted();
      const zoneId = kind === "counter" ? venue.counter.zoneId : f.zoneId;
      const id = kind === "counter" ? zoneId : f.departmentId;
      const targetKind = kind === "counter" ? "zone" : "department";
      const profileId =
        kind === "profile"
          ? await run(
              async (tx) =>
                (await seedDeviceProfiles(tx, { name: "Queued profile", formFactor: "pos" }))[0]!
                  .id,
            )
          : "";
      let tabId = "";
      let sourceDepartmentId = "";
      if (kind === "transfer") {
        tabId = randomUUID();
        await parkOrder({ db: venue.db }, venue.cfg, {
          id: tabId,
          zoneId: venue.tables.zoneId,
          lines: [{ menuItemId: venue.item("Paella"), quantity: "1" }],
          operatorId: venue.operator.personId,
        });
        const [source] = await run((tx) =>
          tx.select().from(floorZones).where(eq(floorZones.id, venue.tables.zoneId)),
        );
        sourceDepartmentId = source!.departmentId;
      }
      const layout = kind === "master" ? await run((tx) => defaultLayout(tx, zoneId)) : undefined;
      const preview = await request("GET", id, targetKind);
      expect(preview.status).toBe(200);
      expect((await preview.json()).refusals).toEqual([]);
      const held = gate();
      const release = gate();
      const beforeWriter = await run(completeSnapshot);
      let committed!: Awaited<ReturnType<typeof completeSnapshot>>;
      const original = venue.db.withWriteLock.bind(venue.db);
      const writerLock = vi.spyOn(venue.db, "withWriteLock").mockImplementationOnce((body) =>
        original(async () => {
          const result = await body();
          committed = await completeSnapshot(venue.db);
          held.open();
          await release.wait;
          return result;
        }),
      );
      const writer =
        kind === "counter"
          ? counterOrder(venue, "Paella")
          : kind === "booking"
            ? book(f.tableId).then((response) => {
                expect(response.status).toBe(201);
              })
            : run(async (tx) => {
                if (kind === "seating")
                  await core().seatTable(tx, {
                    tableIds: [f.tableId],
                    guestCount: 2,
                    operatorId: venue.operator.personId,
                  });
                if (kind === "profile")
                  await setProfileServiceScope(tx, profileId, {
                    departmentId: f.departmentId,
                    allowedZoneIds: [zoneId],
                    startingZoneId: zoneId,
                  });
                if (kind === "transfer") {
                  const [receiving] = await seedDeviceProfiles(tx, {
                    name: "Receiving desk",
                    formFactor: "pos",
                  });
                  await setProfileServiceScope(tx, receiving!.id, {
                    departmentId: f.departmentId,
                    allowedZoneIds: [zoneId],
                    startingZoneId: zoneId,
                  });
                  await setDepartmentTransferSettings(tx, sourceDepartmentId, {
                    receivingProfileId: null,
                    destinationDepartmentIds: [f.departmentId],
                  });
                  await setDepartmentTransferSettings(tx, f.departmentId, {
                    receivingProfileId: receiving!.id,
                    destinationDepartmentIds: [],
                  });
                  await requestDepartmentTransfer(tx, tabId, f.departmentId, {
                    departmentId: sourceDepartmentId,
                    personId: venue.operator.personId,
                  });
                }
                if (kind === "master")
                  await saveLayout(
                    tx,
                    enabledTableRemovals(ALL_MODULES),
                    layout!,
                    {
                      revision: 0,
                      tables: [
                        {
                          key: "saved",
                          label: "Queued saved",
                          seats: 2,
                          fixed: false,
                          placement: null,
                          partKeys: [],
                        },
                      ],
                    },
                    NOW,
                  );
              });
      try {
        await Promise.race([held.wait, writer]);
        writerLock.mockRestore();
        expect(await completeSnapshot(venue.db)).toEqual(beforeWriter);
        const signal = queueSignal();
        const deletion = request("DELETE", id, targetKind);
        try {
          await Promise.race([
            signal.queued,
            deletion.then(() => {
              throw new Error("HTTP deletion answered before requesting the write queue");
            }),
          ]);
        } finally {
          release.open();
          signal.restore();
        }
        await writer;
        const response = await deletion;
        if (kind === "master") {
          expect(response.status).toBe(200);
          expect((await response.json()).removes).toContainEqual({
            key: "saved_tables",
            count: 1,
            targets: [expect.objectContaining({ name: "Queued saved" })],
          });
          expect(
            await run((tx) => tx.select().from(floorPlans).where(eq(floorPlans.zoneId, zoneId))),
          ).toEqual([]);
          expect(
            await run((tx) =>
              tx.select().from(diningTables).where(eq(diningTables.zoneId, zoneId)),
            ),
          ).toEqual([]);
        } else {
          expect(response.status).toBe(409);
          const codes = {
            booking: "table.booked",
            seating: "zone.table_in_use",
            counter: "zone.order_in_progress",
            profile: "department.profile_in_use",
            transfer: "department.transfer_pending",
          };
          expect(await response.json()).toMatchObject({ error: { code: codes[kind] } });
          expect(await run(completeSnapshot)).toEqual(committed);
        }
        if (kind === "booking") {
          const booking = committed.bookings!.find(
            (row) => (row as { contact_name: string }).contact_name === "Queued guest",
          ) as { id: string };
          expect(booking).toMatchObject({
            booking_date: "2099-01-01",
            booking_time: "20:00:00",
            contact_name: "Queued guest",
            status: "booked",
          });
          expect(committed.booking_tables).toContainEqual(
            expect.objectContaining({ booking_id: booking.id, table_id: f.tableId }),
          );
        }
        if (kind === "counter") {
          expect(committed.working_orders).toHaveLength(beforeWriter.working_orders!.length + 1);
          expect(committed.working_order_lines).toHaveLength(
            beforeWriter.working_order_lines!.length + 1,
          );
          expect(committed.working_orders).toContainEqual(
            expect.objectContaining({ zone_id: zoneId }),
          );
        }
      } finally {
        release.open();
        writerLock.mockRestore();
        await writer;
      }
    },
  );

  it("HTTP deletion commits before queued seating, profile, transfer and master saves and each refuses without orphan rows", async () => {
    const f = await target();
    const { request } = await mounted();
    const profileId = await run(
      async (tx) =>
        (await seedDeviceProfiles(tx, { name: "Stale profile", formFactor: "pos" }))[0]!.id,
    );
    const tabId = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id: tabId,
      zoneId: venue.tables.zoneId,
      lines: [{ menuItemId: venue.item("Paella"), quantity: "1" }],
      operatorId: venue.operator.personId,
    });
    const [source] = await run((tx) =>
      tx.select().from(floorZones).where(eq(floorZones.id, venue.tables.zoneId)),
    );
    const layout = await run((tx) => defaultLayout(tx, f.zoneId));
    const held = gate();
    const release = gate();
    const first = run(async () => {
      held.open();
      await release.wait;
    });
    await held.wait;
    const signal = queueSignal();
    const deletion = request("DELETE", f.departmentId);
    try {
      await Promise.race([
        signal.queued,
        deletion.then(() => {
          throw new Error("HTTP deletion answered before requesting the write queue");
        }),
      ]);
    } catch (error) {
      release.open();
      throw error;
    } finally {
      signal.restore();
    }
    const afterDelete = run(completeSnapshot);
    const writers = [
      run((tx) =>
        core().seatTable(tx, {
          tableIds: [f.tableId],
          guestCount: 1,
          operatorId: venue.operator.personId,
        }),
      ),
      run((tx) =>
        setProfileServiceScope(tx, profileId, {
          departmentId: f.departmentId,
          allowedZoneIds: [f.zoneId],
          startingZoneId: f.zoneId,
        }),
      ),
      run((tx) =>
        requestDepartmentTransfer(tx, tabId, f.departmentId, {
          departmentId: source!.departmentId,
          personId: venue.operator.personId,
        }),
      ),
      run((tx) =>
        saveLayout(tx, enabledTableRemovals(ALL_MODULES), layout, { revision: 0, tables: [] }, NOW),
      ),
    ].map((promise) =>
      promise.then(
        () => undefined,
        (caught: unknown) => caught,
      ),
    );
    release.open();
    await first;
    const response = await deletion;
    expect(response.status).toBe(200);
    expect((await response.json()).target).toEqual({
      id: f.departmentId,
      name: expect.any(String),
    });
    const committed = await afterDelete;
    const codes = [
      "table.not_found",
      "device_profile.access_invalid",
      "department.not_found",
      "zone.not_found",
    ];
    for (const [index, error] of (await Promise.all(writers)).entries())
      expect(error).toMatchObject({ code: codes[index] });
    expect(await run(completeSnapshot)).toEqual(committed);
  });

  it("HTTP zone deletion precedes a queued counter order and leaves the complete committed state unchanged", async () => {
    const { request } = await mounted();
    const held = gate();
    const release = gate();
    const first = run(async () => {
      held.open();
      await release.wait;
    });
    await held.wait;
    const signal = queueSignal();
    const deletion = request("DELETE", venue.counter.zoneId, "zone");
    try {
      await Promise.race([
        signal.queued,
        deletion.then(() => {
          throw new Error("HTTP deletion answered before requesting the write queue");
        }),
      ]);
    } catch (error) {
      release.open();
      throw error;
    } finally {
      signal.restore();
    }
    const afterDelete = run(completeSnapshot);
    const order = counterOrder(venue, "Paella").then(
      () => undefined,
      (caught: unknown) => caught,
    );
    release.open();
    await first;
    expect((await deletion).status).toBe(200);
    expect(await order).toMatchObject({ code: "service_zone.not_found" });
    expect(await run(completeSnapshot)).toEqual(await afterDelete);
  });
});

const FLOOR_ROWS = [
  "dining_tables",
  "floor_plans",
  "floor_plan_tables",
  "floor_plan_placements",
  "floor_reset_tables",
  "table_merges",
] as const;
const HISTORY_ROWS = [
  "sales",
  "sale_lines",
  "tenders",
  "sale_settlements",
  "bill_payments",
  "verifactu_records",
  "order_amendments",
  "working_order_lines",
  "department_transfer_requests",
  "time_entries",
  "drawer_entries",
] as const;

async function retainedHistory(tx: Transaction): Promise<Record<string, unknown[]>> {
  const all = await completeSnapshot(tx);
  const orderContexts = await tx.execute(sql`
    select id as working_order_id, zone_id, department_id, service_mode
    from working_orders where zone_id is not null order by rowid
  `);
  return {
    ...Object.fromEntries(HISTORY_ROWS.map((name) => [name, all[name]!])),
    orderContexts: orderContexts.rows,
  };
}

it.each(["zone", "department"] as const)(
  "master deletion waits for live work; %s deletion removes all floor state immediately and retains complete history",
  async (kind) => {
    const f = await target();
    const removals = enabledTableRemovals(ALL_MODULES);
    const label = (
      await run((tx) => tx.select().from(diningTables).where(eq(diningTables.id, f.tableId)))
    )[0]!.label;
    const second = await venue.table(`Other ${randomUUID()}`, f.zoneId);
    const master = await run(async (tx) => {
      const [plan] = await tx
        .insert(floorPlans)
        .values({
          zoneId: f.zoneId,
          setId: (await defaultLayout(tx, f.zoneId)).setId,
          revision: 1,
          savedAt: NOW.toISOString(),
        })
        .returning();
      const masters = await tx
        .insert(floorPlanTables)
        .values([
          { zoneId: f.zoneId, label, seats: 4 },
          { zoneId: f.zoneId, label: `Saved ${randomUUID()}`, seats: 4 },
        ])
        .returning();
      for (const [i, tableId] of [f.tableId, second].entries())
        await tx
          .update(diningTables)
          .set({ planTableId: masters[i]!.id })
          .where(eq(diningTables.id, tableId));
      await resetZone(tx, removals, f.zoneId, NOW, "due");
      return { plan: plan!, masters };
    });
    const seated = await seat(venue, f.tableId);
    const oldReset = (
      await run((tx) =>
        tx.select().from(floorResetTables).where(eq(floorResetTables.tableId, f.tableId)),
      )
    )[0]!;
    const kept = {
      id: master.masters[1]!.id,
      key: "kept",
      label: master.masters[1]!.label,
      seats: 4,
      fixed: false,
      placement: BOOKABLE_PLACEMENT,
      partKeys: [],
    };
    const save = (revision: number) =>
      run(async (tx) =>
        saveLayout(
          tx,
          removals,
          await defaultLayout(tx, f.zoneId),
          { revision, tables: [kept] },
          NOW,
        ),
      );
    await expect(save(1)).resolves.toEqual({ revision: 2, ids: { kept: kept.id } });
    expect(
      (await run(async (tx) => readLayout(tx, await defaultLayout(tx, f.zoneId)))).tables.map(
        (table) => table.id,
      ),
    ).toEqual([kept.id]);
    expect(
      (
        await run((tx) =>
          tx.select().from(floorResetTables).where(eq(floorResetTables.tableId, f.tableId)),
        )
      )[0],
    ).toEqual({ ...oldReset, planTableId: null });
    expect(
      (await run((tx) => tx.select().from(diningTables).where(eq(diningTables.id, f.tableId))))[0],
    ).toMatchObject({ id: f.tableId, planTableId: null });
    await expect(save(1)).rejects.toMatchObject({ code: "floor_plan.out_of_date" });
    const remove = () =>
      run((tx) =>
        kind === "zone"
          ? deleteZone(tx, core().floorDeletion, f.zoneId, NOW)
          : deleteDepartment(tx, core().floorDeletion, f.departmentId, NOW),
      );
    const unchanged = await run(completeSnapshot);
    await expect(remove()).rejects.toMatchObject({ code: "zone.table_in_use" });
    expect(await run(completeSnapshot)).toEqual(unchanged);
    await join(venue, seated.partyId, second);
    await run((tx) => leaveTables(tx, [f.tableId]));
    await run((tx) => resetZone(tx, removals, f.zoneId, NOW, "due"));
    expect(
      await run((tx) =>
        tx
          .select(todayColumns)
          .from(diningTables)
          .where(and(eq(diningTables.onFloor, true), eq(diningTables.id, f.tableId))),
      ),
    ).toEqual([]);
    expect(
      (
        await run((tx) =>
          tx.select().from(floorResetTables).where(eq(floorResetTables.tableId, f.tableId)),
        )
      )[0],
    ).toMatchObject({ remove: true, pending: true });
    const earlier = await run(completeSnapshot);
    await expect(remove()).rejects.toMatchObject({ code: "zone.table_in_use" });
    expect(await run(completeSnapshot)).toEqual(earlier);
    const tableOffer = await pricedInZone(venue, f.zoneId, "Water", "2.00");
    await orderForParty(
      { ...venue, item: () => tableOffer },
      seated.partyId,
      ["Water"],
      seated.tabId,
    );
    await cashContribution(venue, seated.tabId, "2.00");
    const finishCommand = await commandFor(venue, seated.partyId);
    await run((tx) => finishTable(tx, { partyId: seated.partyId, ...finishCommand }));
    const pickup = await run((tx) =>
      createServiceZone(tx, {
        name: `Pickup ${randomUUID()}`,
        departmentId: f.departmentId,
        orderStart: "counter",
      }),
    );
    const targetItem = await pricedInZone(venue, pickup.id, "Water", "2.00");
    const targetOrder = async () => {
      const id = randomUUID();
      await parkOrder({ db: venue.db }, venue.cfg, {
        id,
        zoneId: pickup.id,
        lines: [{ menuItemId: targetItem, quantity: "1" }],
        operatorId: venue.operator.personId,
      });
      return id;
    };
    const delivery = await targetOrder();
    await run((tx) =>
      tx
        .update(workingOrders)
        .set({ deliveryTableId: f.tableId })
        .where(eq(workingOrders.id, delivery)),
    );
    const unpaid = await run(completeSnapshot);
    await expect(remove()).rejects.toMatchObject({ code: "table.delivery_in_progress" });
    expect(await run(completeSnapshot)).toEqual(unpaid);
    await placeOrder(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      delivery,
      venue.operator.personId,
    );
    await paySavedBillInCash(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      venue.operator,
      delivery,
      "2.00",
    );
    const uncollected = await run(completeSnapshot);
    await expect(remove()).rejects.toMatchObject({ code: "table.delivery_in_progress" });
    expect(await run(completeSnapshot)).toEqual(uncollected);
    await run((tx) => handOverOrder(tx, venue.cfg, delivery));
    const http = await mounted();
    expect(await (await http.tables()).json()).toContainEqual(
      expect.objectContaining({
        id: second,
        department: { id: f.departmentId, name: expect.any(String) },
      }),
    );
    const booked = await http.book(second);
    expect(booked.status).toBe(201);
    const bookingId = (await booked.json()).id as string;
    const withBooking = await run(completeSnapshot);
    await expect(remove()).rejects.toMatchObject({ code: "table.booked" });
    expect(await run(completeSnapshot)).toEqual(withBooking);
    expect((await http.cancel(bookingId)).status).toBe(200);
    await run(async (tx) => {
      const [counterPolicy] = await tx
        .select()
        .from(floorZones)
        .where(eq(floorZones.id, venue.counter.zoneId));
      await tx.insert(departmentTransferRequests).values({
        tabId: delivery,
        sourceDepartmentId: f.departmentId,
        destinationDepartmentId: counterPolicy!.departmentId,
        destinationZoneId: venue.counter.zoneId,
        senderId: venue.operator.personId,
        status: "declined",
        reason: "Retained lifecycle",
        resolvedAt: NOW.toISOString(),
      });
      await tx
        .update(departments)
        .set({
          operationDescription: "Restaurante",
          receiptText: {
            headerSubtitle: { "es-ES": "Retained table service" },
          },
        })
        .where(eq(departments.id, f.departmentId));
      const [timekeeper] = await tx
        .select()
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      const workforce = new WorkforceBackend();
      const event = {
        nodeId: venue.cfg.nodeId,
        personId: timekeeper!.id,
        offsetMinutes: 120,
        origin: jobOrigin("dashboard"),
      };
      await workforce.clockIn(tx, { ...event, at: "2026-10-01T10:00:00Z" });
      await workforce.clockOut(tx, { ...event, at: "2026-10-01T11:00:00Z" });
      await seedFinishedDrawer(tx, {
        nodeId: venue.cfg.nodeId,
        personId: venue.operator.personId,
        recordedAt: NOW.toISOString(),
      });
    });
    const replacementZone = await run(async (tx) => {
      const [counterPolicy] = await tx
        .select()
        .from(floorZones)
        .where(eq(floorZones.id, venue.counter.zoneId));
      return createServiceZone(tx, {
        name: `Replacement ${randomUUID()}`,
        departmentId: counterPolicy!.departmentId,
        orderStart: "table",
      });
    });
    const replacementSave = () =>
      run(async (tx) =>
        saveLayout(
          tx,
          removals,
          await defaultLayout(tx, replacementZone.id),
          {
            revision: 0,
            tables: [{ key: "new", label, seats: 4, fixed: false, placement: null, partKeys: [] }],
          },
          NOW,
        ),
      );
    await expect(replacementSave()).rejects.toMatchObject({
      code: "table.label_taken",
      params: { label },
    });
    const contributed = await targetOrder();
    await cashContribution(venue, contributed, "2.00");
    const unaffected = await counterOrder(venue, "Water");
    await cashContribution(venue, unaffected, "2.00");
    const history = await run(retainedHistory);
    const rows = (name: string) => history[name] as Record<string, unknown>[];
    for (const [orderId, zoneId] of [
      [seated.tabId, f.zoneId],
      [delivery, pickup.id],
      [contributed, pickup.id],
    ]) {
      expect(rows("orderContexts").find((row) => row.working_order_id === orderId)).toMatchObject({
        zone_id: zoneId,
        department_id: f.departmentId,
      });
      const sale = rows("sales").find((row) => row.working_order_id === orderId)!;
      expect(sale).toMatchObject({ receipt_department_id: f.departmentId });
      expect(rows("verifactu_records").filter((row) => row.sale_id === sale.id)).not.toEqual([]);
      const lines = rows("working_order_lines").filter((row) => row.working_order_id === orderId);
      expect(lines).not.toEqual([]);
      for (const line of lines) expect(line).toMatchObject({ offer_department_id: f.departmentId });
    }
    const unaffectedContext = rows("orderContexts").find(
      (row) => row.working_order_id === unaffected,
    )!;
    expect(unaffectedContext).toMatchObject({ zone_id: venue.counter.zoneId });
    expect(unaffectedContext.department_id).not.toBe(f.departmentId);
    const unaffectedSale = rows("sales").find((row) => row.working_order_id === unaffected)!;
    expect(unaffectedSale).toMatchObject({
      receipt_department_id: unaffectedContext.department_id,
    });
    const unaffectedLines = rows("working_order_lines").filter(
      (row) => row.working_order_id === unaffected,
    );
    expect(unaffectedLines).not.toEqual([]);
    for (const line of unaffectedLines)
      expect(line).toMatchObject({ offer_department_id: unaffectedContext.department_id });
    for (const name of [
      "bill_payments",
      "tenders",
      "sale_settlements",
      "sales",
      "sale_lines",
      "verifactu_records",
      "order_amendments",
      "working_order_lines",
      "orderContexts",
      "department_transfer_requests",
      "time_entries",
      "drawer_entries",
    ])
      expect(history[name], name).not.toEqual([]);
    const before = await run(completeSnapshot);
    await remove();
    const retained = await run(retainedHistory);
    expect(retained.orderContexts).toContainEqual(unaffectedContext);
    expect(retained.sales).toContainEqual(unaffectedSale);
    for (const line of unaffectedLines) expect(retained.working_order_lines).toContainEqual(line);
    expect(retained).toEqual(history);
    const after = await run(completeSnapshot);
    for (const name of FLOOR_ROWS) expect(after[name], name).toEqual([]);
    expect(after.working_orders).toEqual(
      before.working_orders!.map((row) => {
        const order = row as Record<string, unknown>;
        return order.delivery_table_id === f.tableId
          ? { ...order, delivery_table_id: null, delivery_table_label: label }
          : order;
      }),
    );
    expect(after.bookings).toEqual(before.bookings);
    expect(after.booking_tables).toEqual(
      before.booking_tables!.map((row) => {
        const booking = row as Record<string, unknown>;
        return booking.table_id === second
          ? { ...booking, table_id: null, table_label: kept.label }
          : booking;
      }),
    );
    if (kind === "zone") {
      const diary = await http.diary("2099-01-01");
      expect(diary.status).toBe(200);
      expect(await diary.json()).toContainEqual(
        expect.objectContaining({
          id: bookingId,
          departmentId: f.departmentId,
          tables: [{ id: null, name: kept.label }],
          status: "cancelled",
        }),
      );
    }
    expect(after.parties).toEqual(before.parties);
    expect(after.party_tables).toEqual(before.party_tables);
    expect(
      await run(async (tx) => {
        const nextDay = new Date("2026-10-12T12:00:00Z");
        await ensureToday(tx, removals, nextDay);
        return listTablesWithState(tx, enabledFloorAnnotators(ALL_MODULES), nextDay);
      }),
    ).toEqual([]);
    expect(await run(completeSnapshot)).toEqual(after);
    await expect(
      run((tx) => readLayout(tx, { setId: master.plan.setId!, zoneId: f.zoneId })),
    ).rejects.toMatchObject({
      code: "zone.not_found",
    });
    await expect(run((tx) => catchUpZone(tx, removals, f.zoneId, NOW))).rejects.toMatchObject({
      code: "zone.not_found",
    });
    await replacementSave();
    const replacementPlan = await run(async (tx) =>
      readLayout(tx, await defaultLayout(tx, replacementZone.id)),
    );
    const replacementId = replacementPlan.tables[0]!.liveTableId!;
    expect(replacementId).not.toBe(f.tableId);
    expect(replacementPlan.tables[0]!.label).toBe(label);
    const [live] = await run((tx) =>
      tx
        .select({ inService: tableInService(diningTables.id).mapWith(Boolean) })
        .from(diningTables)
        .where(eq(diningTables.id, replacementId)),
    );
    expect(live!.inService).toBe(true);
  },
);

it("rechecks an upcoming booking added after the master editor opened, but allows the cancelled booking's table to leave the master", async () => {
  const f = await target();
  const removals = enabledTableRemovals(ALL_MODULES);
  const masterId = await run(async (tx) => {
    const [table] = await tx.select().from(diningTables).where(eq(diningTables.id, f.tableId));
    const [plan] = await tx
      .insert(floorPlans)
      .values({
        zoneId: f.zoneId,
        setId: (await defaultLayout(tx, f.zoneId)).setId,
        revision: 1,
        savedAt: NOW.toISOString(),
      })
      .returning({ id: floorPlans.id });
    const [master] = await tx
      .insert(floorPlanTables)
      .values({ zoneId: f.zoneId, label: table!.label, seats: 4 })
      .returning();
    await tx.insert(floorPlanPlacements).values({
      planId: plan!.id,
      planTableId: master!.id,
      ...BOOKABLE_PLACEMENT,
    });
    await tx
      .update(diningTables)
      .set({ planTableId: master!.id })
      .where(eq(diningTables.id, f.tableId));
    await resetZone(tx, removals, f.zoneId, NOW, "due");
    return master!.id;
  });
  const opened = await run(async (tx) => readLayout(tx, await defaultLayout(tx, f.zoneId)));
  expect(opened.tables[0]!.id).toBe(masterId);
  const http = await mounted();
  const response = await http.book(f.tableId, "2026-10-12");
  expect(response.status).toBe(201);
  const bookingId = (await response.json()).id as string;
  const save = () =>
    run(async (tx) =>
      saveLayout(
        tx,
        removals,
        await defaultLayout(tx, f.zoneId),
        { revision: opened.revision, tables: [] },
        NOW,
      ),
    );
  const before = await run(completeSnapshot);
  expect(before.booking_tables).toContainEqual(
    expect.objectContaining({ booking_id: bookingId, table_id: f.tableId }),
  );
  expect(before.bookings).toContainEqual(
    expect.objectContaining({ id: bookingId, chosen_by: "person" }),
  );
  await expect(save()).rejects.toMatchObject({
    code: "table.booked",
    params: { tableId: f.tableId },
  });
  expect(await run(completeSnapshot)).toEqual(before);
  await expect(
    run((tx) => deleteZone(tx, core().floorDeletion, f.zoneId, NOW)),
  ).rejects.toMatchObject({ code: "table.booked" });
  expect(await run(completeSnapshot)).toEqual(before);
  expect((await http.cancel(bookingId)).status).toBe(200);
  const terminal = (await run((tx) => tx.select().from(bookings)))[0]!;
  await expect(save()).resolves.toEqual({ revision: 2, ids: {} });
  expect(await run((tx) => tx.select().from(floorPlanTables))).toEqual([]);
  expect((await run((tx) => tx.select().from(diningTables)))[0]!.id).toBe(f.tableId);
  expect(await run((tx) => tx.select().from(bookings))).toEqual([terminal]);
});
