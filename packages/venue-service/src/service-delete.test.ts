import { collectionSchedule } from "@waitron/db";
import { setZoneSalePolicyOverride } from "./operations.js";
import { collectionChoice } from "./collection-settings.js";
import { saveCollectionSettings } from "./collection-management.js";
import { staffRoles } from "@waitron/db";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  departments,
  departmentTransferRequests,
  deviceProfiles,
  diningTables,
  devices,
  floorZones,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedDevice,
  seedDeviceProfiles,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import type { FloorDeletion } from "@waitron/module";
import { AppError, type DeleteImpactRefusal } from "@waitron/shared";
import * as serviceDelete from "./index.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const NOW = new Date("2026-10-11T12:00:00Z");
const noFloor: FloorDeletion = {
  removeSets: async () => {},
  readImpact: async () => ({ refusals: [], removes: [] }),
  clear: async () => {},
};

it("deleting a second counter makes the remaining counter inherit both rules", async () => {
  await run(async (tx) => {
    await seedVenue(tx);
    const { id: departmentId } = await serviceDelete.createDepartment(tx, { name: "Cafe" });
    const kept = await serviceDelete.createServiceZone(tx, {
      name: "Inside",
      departmentId,
      orderStart: "counter",
    });
    const gone = await serviceDelete.createServiceZone(tx, {
      name: "Outside",
      departmentId,
      orderStart: "counter",
    });
    await tx
      .update(floorZones)
      .set({ paidWhen: "prepay", collectionNumber: "numbered" })
      .where(eq(floorZones.id, kept.id));
    await serviceDelete.deleteZone(tx, noFloor, gone.id, NOW);
    expect(await tx.select().from(floorZones).where(eq(floorZones.id, kept.id))).toMatchObject([
      { active: true, paidWhen: null, collectionNumber: null },
    ]);
  });
});

it("deleting the counter zone keeps its service, clears its overrides and passes the mark to its replacement", async () => {
  await run(async (tx) => {
    await seedVenue(tx);
    const department = await serviceDelete.createDepartment(tx, { name: "Dining" });
    const gone = await serviceDelete.createServiceZone(tx, {
      name: "Counter",
      departmentId: department.id,
      orderStart: "counter",
    });
    const kept = await serviceDelete.createServiceZone(tx, {
      name: "Terrace",
      departmentId: department.id,
    });
    await tx
      .update(floorZones)
      .set({
        isCounterDefault: true,
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
      })
      .where(eq(floorZones.id, gone.id));
    const doc = {
      enabled: true,
      zoneId: gone.id,
      preparationMinutes: 25,
      intervalMinutes: 10,
      limit: 8,
    };
    await saveCollectionSettings(tx, { doc, expectedRevision: 0, personId: null });
    const preview = await serviceDelete.readZoneDeleteImpact(tx, noFloor, gone.id, NOW);
    expect.soft(preview.removes).toContainEqual({ key: "collection_off", count: 1, targets: [] });
    expect(await collectionChoice(tx)).toEqual({
      doc,
      revision: 1,
      departmentId: department.id,
      ambiguous: false,
    });
    await serviceDelete.deleteZone(tx, noFloor, gone.id, NOW);
    expect(await collectionChoice(tx)).toEqual({
      departmentId: department.id,
      ambiguous: false,
      doc: { ...doc, enabled: false, zoneId: null },
      revision: 2,
    });
    const rows = await tx.select().from(floorZones);
    expect(rows.find((row) => row.id === gone.id)).toMatchObject({
      active: false,
      departmentId: department.id,
      isCounterDefault: false,
      orderStart: "counter",
      paidWhen: null,
      collectionNumber: null,
    });
    expect(rows.find((row) => row.id === kept.id)).toMatchObject({
      active: true,
      departmentId: department.id,
      isCounterDefault: true,
    });
  });
});

async function fixture() {
  return run(async (tx) => {
    await seedVenue(tx, {
      name: randomUUID(),
      invoiceLocales: ["en-GB"],
    });
    const cfg = {};
    const ds = await tx
      .insert(departments)
      .values([
        { ...cfg, name: "Dining", tradingName: "Dining", isDefault: true },
        { ...cfg, name: "Bar", tradingName: "Bar" },
        { ...cfg, name: "Garden", tradingName: "Garden" },
      ])
      .returning();
    const zs = await tx
      .insert(floorZones)
      .values([
        { orderStart: "table", ...cfg, name: "Alpha", departmentId: ds[0]!.id },
        { orderStart: "table", ...cfg, name: "Beta", departmentId: ds[0]!.id },
        { orderStart: "table", ...cfg, name: "Gamma", departmentId: ds[1]!.id },
      ])
      .returning();
    return {
      cfg,
      dining: ds[0]!.id,
      bar: ds[1]!.id,
      garden: ds[2]!.id,
      alpha: zs[0]!.id,
      beta: zs[1]!.id,
      gamma: zs[2]!.id,
    };
  });
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return (error as AppError).code;
}

describe("service deletion", () => {
  it("lists every descendant refusal once and refuses before changing rows", async () => {
    const f = await fixture();
    const first: DeleteImpactRefusal = {
      code: "zone.table_in_use",
      params: { zoneId: f.beta, tableId: "table-b", tableName: "B" },
      targets: [],
    };
    const second: DeleteImpactRefusal = {
      code: "zone.table_in_use",
      params: { zoneId: f.alpha, tableId: "table-a", tableName: "A" },
      targets: [],
    };
    const floor: FloorDeletion = {
      removeSets: async () => {},
      readImpact: async () => ({ refusals: [first, second, first], removes: [] }),
      clear: async () => {
        throw Error("must not clear");
      },
    };
    const impact = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, floor, f.dining, NOW),
    );
    expect(impact.refusals).toEqual([second, first]);
    expect(impact.removes).toContainEqual({
      key: "zones",
      count: 2,
      targets: [
        { id: f.alpha, name: "Alpha" },
        { id: f.beta, name: "Beta" },
      ],
    });
    expect(
      await refusal(run((tx) => serviceDelete.deleteDepartment(tx, floor, f.dining, NOW))),
    ).toBe("zone.table_in_use");
    expect(
      await run((tx) =>
        tx
          .select({ active: departments.active })
          .from(departments)
          .where(eq(departments.id, f.dining)),
      ),
    ).toEqual([{ active: true }]);
  });

  it("keeps every named holder when floor reports one table refusal twice", async () => {
    const f = await fixture();
    const params = { zoneId: f.alpha, tableId: "shared-table", tableName: "Shared" };
    const floor: FloorDeletion = {
      removeSets: async () => {},
      readImpact: async () => ({
        refusals: [
          { code: "zone.table_in_use", params, targets: [{ id: "party-2", name: "B" }] },
          { code: "zone.table_in_use", params, targets: [{ id: "party-1", name: "A" }] },
        ],
        removes: [],
      }),
      clear: async () => {},
    };
    const impact = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, floor, f.alpha, NOW));
    expect(impact.refusals).toEqual([
      {
        code: "zone.table_in_use",
        params,
        targets: [
          { id: "party-1", name: "A" },
          { id: "party-2", name: "B" },
        ],
      },
    ]);
  });

  it("only the remaining active department refuses deletion", async () => {
    const f = await fixture();
    await run((tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, f.garden)),
    );
    const first = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    expect(first.refusals).toEqual([]);
    await run((tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, f.bar)),
    );
    const last = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    expect(last.refusals).toContainEqual({
      code: "department.last_active",
      params: { departmentId: f.dining },
      targets: [],
    });
    expect(
      await refusal(run((tx) => serviceDelete.deleteDepartment(tx, noFloor, f.dining, NOW))),
    ).toBe("department.last_active");
  });

  it("pending transfers in both directions refuse departments and a destination zone", async () => {
    const f = await fixture();
    const ids = await run(async (tx) => {
      const orders = [
        await seedWorkingOrder(tx, { source: "operator_script", orderNumber: 1 }),
        await seedWorkingOrder(tx, { source: "operator_script", orderNumber: 2 }),
      ];
      const requests = await tx
        .insert(departmentTransferRequests)
        .values([
          {
            tabId: orders[0]!.id,
            sourceDepartmentId: f.dining,
            destinationDepartmentId: f.bar,
            senderId: await seedPerson(tx, { displayName: "Dining sender" }),
            destinationZoneId: f.gamma,
          },
          {
            tabId: orders[1]!.id,
            sourceDepartmentId: f.bar,
            destinationDepartmentId: f.dining,
            senderId: await seedPerson(tx, { displayName: "Bar sender" }),
            destinationZoneId: f.alpha,
          },
        ])
        .returning({ id: departmentTransferRequests.id });
      return requests.map((row) => row.id);
    });
    const department = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    expect(
      department.refusals
        .filter((r) => r.code === "department.transfer_pending")
        .map((r) => r.params.requestId)
        .sort(),
    ).toEqual([...ids].sort());
    const zone = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW));
    expect(zone.refusals).toContainEqual({
      code: "zone.transfer_pending",
      params: { zoneId: f.alpha, requestId: ids[1] },
      targets: [],
    });
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.transfer_pending",
    );
  });

  it("open and placed counter orders refuse a zone and its department without tables", async () => {
    const f = await fixture();
    const orderIds = await run(async (tx) => {
      const orders = [
        await seedWorkingOrder(tx, { source: "operator_script", orderNumber: 3 }),
        await seedWorkingOrder(tx, { source: "operator_script", orderNumber: 4, status: "placed" }),
      ];
      await tx
        .update(workingOrders)
        .set({ zoneId: f.alpha, departmentId: f.dining, serviceMode: "prepay" })
        .where(
          inArray(
            workingOrders.id,
            orders.map((order) => order.id),
          ),
        );
      return orders.map((order) => order.id);
    });
    const zone = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW));
    for (const orderId of orderIds)
      expect(zone.refusals).toContainEqual({
        code: "zone.order_in_progress",
        params: { zoneId: f.alpha, workingOrderId: orderId },
        targets: [],
      });
    const department = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    for (const orderId of orderIds)
      expect(department.refusals).toContainEqual({
        code: "department.order_in_progress",
        params: { departmentId: f.dining, workingOrderId: orderId },
        targets: [],
      });
  });

  it("Every and explicit profiles refuse removal of their last permitted zone", async () => {
    const f = await fixture();
    const profiles = await run(async (tx) => {
      const rows = await seedDeviceProfiles(tx, [
        { name: randomUUID(), formFactor: "pos" },
        { name: randomUUID(), formFactor: "pos" },
        { name: randomUUID(), formFactor: "kds" },
        { name: randomUUID(), formFactor: "pos", retiredAt: NOW.toISOString() },
      ]);
      for (const [index, profile] of rows.entries())
        await tx
          .update(deviceProfiles)
          .set({
            orderDepartmentId: f.dining,
            orderStartingZoneId: f.alpha,
            orderZoneIds: index === 0 ? null : [f.alpha],
          })
          .where(eq(deviceProfiles.id, profile.id));
      const { deviceId } = await seedDevice(tx, { profileId: rows[1]!.id, label: "Off till" });
      await tx.update(devices).set({ active: false }).where(eq(devices.id, deviceId));
      return rows;
    });
    const one = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW));
    expect(one.refusals.filter((r) => r.code === "zone.profile_in_use")).toEqual([
      {
        code: "zone.profile_in_use",
        params: { zoneId: f.alpha, profileId: profiles[1]!.id },
        targets: [{ id: profiles[1]!.id, name: profiles[1]!.name }],
      },
    ]);
    const all = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    expect(
      all.refusals
        .filter((r) => r.code === "department.profile_in_use")
        .map((r) => r.params.profileId)
        .sort(),
    ).toEqual([profiles[0]!.id, profiles[1]!.id].sort());
  });

  it("a selected zone protects an explicit profile even when its starting zone is elsewhere", async () => {
    const f = await fixture();
    const profile = await run(async (tx) => {
      const [row] = await seedDeviceProfiles(tx, { name: "Selected Alpha", formFactor: "pos" });
      await tx
        .update(deviceProfiles)
        .set({
          orderDepartmentId: f.dining,
          orderStartingZoneId: f.beta,
          orderZoneIds: [f.alpha],
        })
        .where(eq(deviceProfiles.id, row!.id));
      return row!;
    });
    const impact = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW));
    expect(impact.refusals.filter((row) => row.code === "zone.profile_in_use")).toEqual([
      {
        code: "zone.profile_in_use",
        params: { zoneId: f.alpha, profileId: profile.id },
        targets: [{ id: profile.id, name: "Selected Alpha" }],
      },
    ]);
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.profile_in_use",
    );
    expect(
      await run((tx) =>
        tx.select({ active: floorZones.active }).from(floorZones).where(eq(floorZones.id, f.alpha)),
      ),
    ).toEqual([{ active: true }]);
    const unrelated = await run((tx) =>
      serviceDelete.readZoneDeleteImpact(tx, noFloor, f.gamma, NOW),
    );
    expect(unrelated.refusals.filter((row) => row.code === "zone.profile_in_use")).toEqual([]);
    const otherDepartment = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.bar, NOW),
    );
    expect(
      otherDepartment.refusals.filter((row) => row.code === "department.profile_in_use"),
    ).toEqual([]);
  });

  it("an Every profile refuses deletion of its last live zone", async () => {
    const f = await fixture();
    const profileId = await run(async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" });
      await tx
        .update(deviceProfiles)
        .set({
          orderDepartmentId: f.dining,
          orderStartingZoneId: f.alpha,
          orderZoneIds: null,
        })
        .where(eq(deviceProfiles.id, profile!.id));
      await tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, f.beta));
      return profile!.id;
    });
    const impact = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW));
    expect(impact.refusals).toContainEqual({
      code: "zone.profile_in_use",
      params: { zoneId: f.alpha, profileId },
      targets: [{ id: profileId, name: expect.any(String) }],
    });
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.profile_in_use",
    );
  });

  it("an already-empty explicit bound refuses its department deletion", async () => {
    const f = await fixture();
    const profileId = await run(async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" });
      await tx
        .update(deviceProfiles)
        .set({
          orderDepartmentId: f.dining,
          orderStartingZoneId: f.alpha,
          orderZoneIds: [],
        })
        .where(eq(deviceProfiles.id, profile!.id));
      return profile!.id;
    });
    const impact = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    expect(impact.refusals.filter((row) => row.code === "department.profile_in_use")).toEqual([
      {
        code: "department.profile_in_use",
        params: { departmentId: f.dining, profileId },
        targets: [{ id: profileId, name: expect.any(String) }],
      },
    ]);
    expect(
      await refusal(run((tx) => serviceDelete.deleteDepartment(tx, noFloor, f.dining, NOW))),
    ).toBe("department.profile_in_use");
    expect(
      await run((tx) =>
        tx
          .select({ active: departments.active })
          .from(departments)
          .where(eq(departments.id, f.dining)),
      ),
    ).toEqual([{ active: true }]);
    expect(
      await run((tx) =>
        tx
          .select({ deviceProfileId: deviceProfiles.id })
          .from(deviceProfiles)
          .where(
            and(eq(deviceProfiles.id, profileId), isNotNull(deviceProfiles.orderDepartmentId)),
          ),
      ),
    ).toEqual([{ deviceProfileId: profileId }]);
  });

  it("an already-empty explicit bound refuses deletion of its starting zone", async () => {
    const f = await fixture();
    const profileId = await run(async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" });
      await tx
        .update(deviceProfiles)
        .set({
          orderDepartmentId: f.dining,
          orderStartingZoneId: f.alpha,
          orderZoneIds: [],
        })
        .where(eq(deviceProfiles.id, profile!.id));
      return profile!.id;
    });
    const impact = await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW));
    expect(impact.refusals).toContainEqual({
      code: "zone.profile_in_use",
      params: { zoneId: f.alpha, profileId },
      targets: [{ id: profileId, name: expect.any(String) }],
    });
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.profile_in_use",
    );
    expect(
      await run((tx) =>
        tx.select({ active: floorZones.active }).from(floorZones).where(eq(floorZones.id, f.alpha)),
      ),
    ).toEqual([{ active: true }]);
  });

  it("rolls back floor and service cleanup when a later step throws", async () => {
    const f = await fixture();
    const floor: FloorDeletion = {
      removeSets: async () => {},
      readImpact: async () => ({ refusals: [], removes: [] }),
      clear: async (tx) => {
        await tx
          .update(floorZones)
          .set({ name: "Floor changed" })
          .where(eq(floorZones.id, f.alpha));
      },
    };
    await expect(
      run(async (tx) => {
        await serviceDelete.deleteZone(tx, floor, f.alpha, NOW);
        throw Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(
      await run((tx) =>
        tx
          .select({ name: floorZones.name, active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, f.alpha)),
      ),
    ).toEqual([{ name: "Alpha", active: true }]);
  });

  it("calls floor cleanup before marking a zone inactive", async () => {
    const f = await fixture();
    const tableId = await run(async (tx) => {
      const [table] = await tx
        .insert(diningTables)
        .values({ zoneId: f.alpha, label: randomUUID() })
        .returning({ id: diningTables.id });
      return table!.id;
    });
    const floor: FloorDeletion = {
      removeSets: async () => {},
      readImpact: async () => ({ refusals: [], removes: [] }),
      clear: async (tx) => {
        const [zone] = await tx
          .select({ active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, f.alpha));
        expect(zone!.active).toBe(true);
        await tx.delete(diningTables).where(eq(diningTables.id, tableId));
      },
    };
    await run((tx) => serviceDelete.deleteZone(tx, floor, f.alpha, NOW));
    expect(
      await run((tx) => tx.select().from(diningTables).where(eq(diningTables.id, tableId))),
    ).toEqual([]);
  });

  it("rolls back a floor write when floor cleanup throws", async () => {
    const f = await fixture();
    const floor: FloorDeletion = {
      removeSets: async () => {},
      readImpact: async () => ({ refusals: [], removes: [] }),
      clear: async (tx) => {
        await tx.update(floorZones).set({ name: "Temporary" }).where(eq(floorZones.id, f.alpha));
        throw Error("floor failed");
      },
    };
    await expect(run((tx) => serviceDelete.deleteZone(tx, floor, f.alpha, NOW))).rejects.toThrow(
      "floor failed",
    );
    expect(
      await run((tx) =>
        tx
          .select({ name: floorZones.name, active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, f.alpha)),
      ),
    ).toEqual([{ name: "Alpha", active: true }]);
  });

  it("rechecks a new order, transfer and profile after the preview", async () => {
    const f = await fixture();
    expect(
      (await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW))).refusals,
    ).toEqual([]);
    const orderId = await run(async (tx) => {
      const order = await seedWorkingOrder(tx, { source: "operator_script", orderNumber: 4 });
      await tx
        .update(workingOrders)
        .set({
          zoneId: f.alpha,
          departmentId: f.dining,
          serviceMode: "prepay",
        })
        .where(eq(workingOrders.id, order.id));
      return order.id;
    });
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.order_in_progress",
    );
    await run((tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, orderId)),
    );
    const transferId = await run(async (tx) => {
      const order = await seedWorkingOrder(tx, { source: "operator_script", orderNumber: 5 });
      const [request] = await tx
        .insert(departmentTransferRequests)
        .values({
          tabId: order.id,
          sourceDepartmentId: f.bar,
          destinationDepartmentId: f.dining,
          destinationZoneId: f.alpha,
          senderId: await seedPerson(tx),
        })
        .returning({ id: departmentTransferRequests.id });
      return request!.id;
    });
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.transfer_pending",
    );
    await run((tx) =>
      tx
        .update(departmentTransferRequests)
        .set({ status: "accepted", resolvedAt: NOW.toISOString() })
        .where(eq(departmentTransferRequests.id, transferId)),
    );
    expect(
      (await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW))).refusals,
    ).toEqual([]);
    const profileId = await run(async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" });
      await tx
        .update(deviceProfiles)
        .set({
          orderDepartmentId: f.dining,
          orderStartingZoneId: f.alpha,
          orderZoneIds: [f.alpha],
        })
        .where(eq(deviceProfiles.id, profile!.id));
      return profile!.id;
    });
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "zone.profile_in_use",
    );
    expect(
      (
        await run((tx) =>
          tx
            .select({ active: floorZones.active })
            .from(floorZones)
            .where(eq(floorZones.id, f.alpha)),
        )
      )[0]!.active,
    ).toBe(true);
    expect(
      (
        await run((tx) =>
          tx
            .select({ deviceProfileId: deviceProfiles.id })
            .from(deviceProfiles)
            .where(
              and(eq(deviceProfiles.id, profileId), isNotNull(deviceProfiles.orderDepartmentId)),
            ),
        )
      ).length,
    ).toBe(1);
  });

  it("deletes an unused zone, frees its name, and rejects repeated reads and writes", async () => {
    const f = await fixture();
    const impact = await run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW));
    expect(impact.target).toEqual({ id: f.alpha, name: "Alpha" });
    expect(impact.refusals).toEqual([]);
    expect(impact.ends).toEqual([]);
    expect(
      await run((tx) =>
        tx
          .select({ name: floorZones.name, active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, f.alpha)),
      ),
    ).toEqual([{ name: "Alpha", active: false }]);
    await run((tx) =>
      tx.insert(floorZones).values({ orderStart: "table", name: "Alpha", departmentId: f.dining }),
    );
    expect(
      await refusal(run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, NOW))),
    ).toBe("service_zone.not_found");
    expect(await refusal(run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, NOW)))).toBe(
      "service_zone.not_found",
    );
  });

  it("deletes a department and linked inactive zone while preserving their names", async () => {
    const f = await fixture();
    await run((tx) =>
      tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, f.beta)),
    );
    const [role] = await run((tx) =>
      tx
        .insert(staffRoles)
        .values({
          name: "Dining role",
          worksInDepartmentIds: [f.dining],
          worksInStationIds: [],
        })
        .returning({ id: staffRoles.id }),
    );
    await run((tx) =>
      tx.insert(staffRoles).values({
        name: "Dining role",
        hiddenAt: NOW.toISOString(),
        worksInDepartmentIds: [f.dining],
        worksInStationIds: [],
      }),
    );
    const before = await run((tx) =>
      serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, NOW),
    );
    expect(before.removes).toContainEqual({
      key: "staff_roles",
      count: 1,
      targets: [{ id: role!.id, name: "Dining role" }],
    });
    const done = await run((tx) => serviceDelete.deleteDepartment(tx, noFloor, f.dining, NOW));
    expect(done).toEqual(before);
    expect(
      await run((tx) =>
        tx
          .select({
            departments: staffRoles.worksInDepartmentIds,
            stations: staffRoles.worksInStationIds,
          })
          .from(staffRoles)
          .where(eq(staffRoles.id, role!.id)),
      ),
    ).toEqual([{ departments: [], stations: [] }]);
    expect(
      await run((tx) =>
        tx
          .select({ name: floorZones.name, active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, f.beta)),
      ),
    ).toEqual([{ name: "Beta", active: false }]);
    expect(
      await run((tx) =>
        tx
          .select({ name: departments.name, active: departments.active })
          .from(departments)
          .where(eq(departments.id, f.dining)),
      ),
    ).toEqual([{ name: "Dining", active: false }]);
    await run((tx) => tx.insert(departments).values({ name: "Dining", tradingName: "Dining" }));
    expect(
      await refusal(run((tx) => serviceDelete.deleteDepartment(tx, noFloor, f.dining, NOW))),
    ).toBe("department.not_found");
  });
});

it("exposes only permanent hierarchy removal operations", () => {
  for (const name of [
    "activateDepartment",
    "deactivateDepartment",
    "deactivateServiceZone",
    "departmentRemovalImpact",
    "zoneRemovalImpact",
  ])
    expect(serviceDelete).not.toHaveProperty(name);
});

describe("online orders awaiting collection", () => {
  async function counter() {
    const f = await fixture();
    await suite.db
      .update(floorZones)
      .set({ orderStart: "counter" })
      .where(eq(floorZones.id, f.alpha));
    return f;
  }

  async function schedule(
    f: Awaited<ReturnType<typeof fixture>>,
    wantedAt: string,
    status: "settled" | "open" = "settled",
  ) {
    const order = await seedWorkingOrder(suite.db, {
      source: "customer",
      status,
      zoneId: f.alpha,
      departmentId: f.dining,
      serviceMode: "prepay",
      settledAt: status === "settled" ? NOW.toISOString() : null,
    });
    await suite.db.insert(collectionSchedule).values({
      orderId: order.id,
      wantedAt,
      countedAt: wantedAt,
      prepareAt: wantedAt,
      name: "Sam",
      email: "sam@example.org",
      language: "en",
    });
    return order;
  }

  it("protects the order's zone and department until exactly 24 hours after collection was due", async () => {
    const f = await counter();
    const order = await schedule(f, NOW.toISOString());
    const last = new Date(NOW.getTime() + 86_399_999);
    const expired = new Date(last.getTime() + 1);
    const expected = [
      {
        code: "zone.collection_waiting",
        params: { zoneId: f.alpha, zoneName: "Alpha" },
        targets: [{ id: order.id, name: "#1 · Sam" }],
      },
    ];
    expect(
      (await run((tx) => serviceDelete.readZoneDeleteImpact(tx, noFloor, f.alpha, last))).refusals,
    ).toEqual(expected);
    expect(
      (await run((tx) => serviceDelete.readDepartmentDeleteImpact(tx, noFloor, f.dining, last)))
        .refusals,
    ).toEqual(expected);
    await expect(
      run((tx) => serviceDelete.deleteDepartment(tx, noFloor, f.dining, last)),
    ).rejects.toMatchObject({ code: "zone.collection_waiting" });
    await expect(
      run((tx) => serviceDelete.deleteZone(tx, noFloor, f.alpha, last)),
    ).rejects.toMatchObject({ code: "zone.collection_waiting" });
    expect(
      (await run((tx) => serviceDelete.deleteZone(tx, noFloor, f.beta, last))).refusals,
    ).toEqual([]);
    expect(
      (await run((tx) => serviceDelete.deleteDepartment(tx, noFloor, f.dining, expired))).refusals,
    ).toEqual([]);
  });

  it("shows paid and unpaid orders on a switch to Table and releases collected or cancelled orders", async () => {
    const f = await counter();
    const wantedAt = new Date(Date.now() + 3600000).toISOString();
    const paid = await schedule(f, wantedAt);
    const unpaid = await schedule(f, wantedAt, "open");
    const change = () => run((tx) => setZoneSalePolicyOverride(tx, f.alpha, "orderStart", "table"));
    await expect(change()).rejects.toMatchObject({
      code: "zone.collection_waiting",
      params: { zoneName: "Alpha", displayName: "#1 · Sam, #2 · Sam", count: 2 },
    });
    await suite.db
      .update(workingOrders)
      .set({ collectedAt: wantedAt })
      .where(eq(workingOrders.id, paid.id));
    await expect(change()).rejects.toMatchObject({ params: { displayName: "#2 · Sam", count: 1 } });
    await suite.db
      .update(collectionSchedule)
      .set({ cancelledAt: wantedAt })
      .where(eq(collectionSchedule.orderId, unpaid.id));
    await change();
    expect(
      (await suite.db.select().from(floorZones).where(eq(floorZones.id, f.alpha)))[0]?.orderStart,
    ).toBe("table");
  });
});
