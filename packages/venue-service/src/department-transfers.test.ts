import { readSettings, VENUE_SETTINGS } from "@waitron/db";
import { seedNode, seedPerson } from "@waitron/db/testing/seed.js";
import { seedBusinessDay, seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addProductToMenu, createMenu, createProduct, units } from "@waitron/menu";
import type { Dining, DiningPolicy } from "@waitron/shared";
import {
  departments,
  departmentTransferRequests,
  CORE_MIGRATIONS,
  billPayments,
  refunds,
  diningTables,
  parties,
  kitchenStations,
  workingOrderLines,
  deviceProfiles,
  floorZones,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  createDepartment,
  createServiceZone,
  getOrderServiceContext,
  recordOrderServiceContext,
  retargetOrderServiceContext,
  setDepartmentSalePolicyField,
} from "./operations.js";
import { setProfileServiceScope } from "./profile-access.js";
import * as service from "./index.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});

function pendingRows(tx: Transaction, departmentId: string) {
  const rows = departmentTransferRequests;
  return tx
    .select()
    .from(rows)
    .where(and(eq(rows.destinationDepartmentId, departmentId), eq(rows.status, "pending")));
}

/** A second call in one case reuses the venue's row and names its departments and zones apart. */
async function venue() {
  return withTransaction(suite.db, async (tx) => {
    const existing = await readSettings(tx, VENUE_SETTINGS);
    if (existing.revision === 0) {
      await seedVenue(tx, {
        name: randomUUID(),
        invoiceLocales: ["en-GB"],
      });
      await seedPerson(tx, { id: "sender", displayName: "Sender" });
      await seedPerson(tx, { id: "receiver", displayName: "Receiver" });
    }
    const suffix = existing.revision === 0 ? "" : ` ${randomUUID()}`;
    const cfg = {};
    const a = await createDepartment(tx, { name: `Deli${suffix}` });
    const b = await createDepartment(tx, {
      name: `Restaurant${suffix}`,
    });
    const az = await createServiceZone(tx, {
      name: `Deli counter${suffix}`,
      departmentId: a.id,
    });
    const bz = await createServiceZone(tx, {
      name: `Restaurant counter${suffix}`,
      departmentId: b.id,
    });
    const [profile] = await seedDeviceProfiles(tx, {
      name: randomUUID(),
      formFactor: "pos",
      capabilities: ["take-orders"],
    });
    await setProfileServiceScope(tx, profile!.id, {
      departmentId: b.id,
      allowedZoneIds: null,
      startingZoneId: bz.id,
    });
    const tab = await seedWorkingOrder(tx, { source: "operator_script" });
    await recordOrderServiceContext(tx, tab.id, az.id);
    return { cfg, a: a.id, b: b.id, az: az.id, bz: bz.id, profile: profile!.id, tab: tab.id };
  });
}

afterEach(() => vi.useRealTimers());

describe("departmental tab transfers", () => {
  it("A765 omits the table name for a table-free transfer while keeping its bill label", async () => {
    const v = await pending();
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ label: "Former patio", billName: "Alex", deliveryTableLabel: "Former patio" })
        .where(eq(workingOrders.id, v.tab));
      const incoming = await service.listIncomingDepartmentTransfers(tx, receiver(v));
      const detail = await service.readIncomingDepartmentTransfer(tx, v.request.id, receiver(v));
      const sent = await service.listSentDepartmentTransfers(tx, v.tab, {
        departmentId: v.a,
        personId: "sender",
      });
      const history = await service.listDepartmentSentTransfers(tx, {
        departmentId: v.a,
        personId: "sender",
      });
      for (const row of [incoming!.requests[0], detail, sent[0], history[0]]) {
        expect(row?.summary?.tabLabel).toBe("Alex");
        expect(row?.summary?.counter).toBe(true);
        expect(row?.summary).not.toHaveProperty("tableLabel");
      }
    });
  });

  it.each(["Patio today", ""])(
    "A765 names the delivery table %s in incoming and sent transfer summaries",
    async (tableName) => {
      const v = await pending();
      await withTransaction(suite.db, async (tx) => {
        const [table] = await tx
          .insert(diningTables)
          .values({ zoneId: v.az, label: "Saved patio" })
          .returning();
        await tx
          .update(diningTables)
          .set({ todayName: tableName, onFloor: true })
          .where(eq(diningTables.id, table!.id));
        await tx
          .update(workingOrders)
          .set({ deliveryTableId: table!.id, label: "Former patio", billName: "Alex" })
          .where(eq(workingOrders.id, v.tab));
        const incoming = await service.listIncomingDepartmentTransfers(tx, receiver(v));
        const detail = await service.readIncomingDepartmentTransfer(tx, v.request.id, receiver(v));
        const sent = await service.listSentDepartmentTransfers(tx, v.tab, {
          departmentId: v.a,
          personId: "sender",
        });
        const history = await service.listDepartmentSentTransfers(tx, {
          departmentId: v.a,
          personId: "sender",
        });
        for (const row of [incoming!.requests[0], detail, sent[0], history[0]])
          expect(row?.summary).toMatchObject({ tabLabel: "Alex", tableLabel: tableName });
      });
    },
  );

  it("offers only active usable receiving profiles in this department", async () => {
    const v = await venue();
    await withTransaction(suite.db, async (tx) => {
      for (const [name, formFactor, departmentId, retired] of [
        ["Foreign desk", "pos", v.a, false],
        ["Retired desk", "pos", v.b, true],
        ["Kitchen display", "kds", v.b, false],
      ] as const) {
        const [profile] = await seedDeviceProfiles(tx, {
          name: `${name}-${v.tab}`,
          formFactor,
        });
        if (formFactor !== "kds")
          await setProfileServiceScope(tx, profile!.id, {
            departmentId,
            allowedZoneIds: null,
            startingZoneId: departmentId === v.a ? v.az : v.bz,
          });
        if (retired)
          await tx
            .update(deviceProfiles)
            .set({ retiredAt: "2026-10-07T08:00:00.000Z" })
            .where(eq(deviceProfiles.id, profile!.id));
      }
      const [profile] = await tx
        .select()
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, v.profile));
      expect(await service.listDepartmentTransferProfiles(tx, v.b)).toEqual([
        { id: v.profile, name: profile!.name },
      ]);
      await tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, v.bz));
      expect(await service.listDepartmentTransferProfiles(tx, v.b)).toEqual([]);
    });
  });

  it("keeps responsibility at the source while a durable directional request is pending", async () => {
    const v = await venue();
    await withTransaction(suite.db, (tx) =>
      service.setDepartmentTransferSettings(tx, v.b, {
        receivingProfileId: v.profile,
        destinationDepartmentIds: [],
      }),
    );
    await withTransaction(suite.db, (tx) =>
      service.setDepartmentTransferSettings(tx, v.a, {
        receivingProfileId: null,
        destinationDepartmentIds: [v.b],
      }),
    );
    const request = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    expect(request).toMatchObject({
      tabId: v.tab,
      sourceDepartmentId: v.a,
      destinationDepartmentId: v.b,
      senderId: "sender",
      status: "pending",
      revision: 0,
    });
    await withTransaction(suite.db, async (tx) => {
      expect(await getOrderServiceContext(tx, v.tab)).toEqual({
        zoneId: v.az,
        departmentId: v.a,
        serviceMode: "table_tab",
        tablePayFirst: false,
      });
      const [tab] = await tx.select().from(workingOrders).where(eq(workingOrders.id, v.tab));
      expect(tab).toMatchObject({ status: "open", revision: 0 });
      expect(await service.readDepartmentTransferSettings(tx, v.a)).toEqual({
        departmentId: v.a,
        receivingProfileId: null,
        destinationDepartmentIds: [v.b],
      });
      expect(await pendingRows(tx, v.b)).toEqual([request]);
    });
  });
  async function ready() {
    const v = await venue();
    await withTransaction(suite.db, async (tx) => {
      await service.setDepartmentTransferSettings(tx, v.b, {
        receivingProfileId: v.profile,
        destinationDepartmentIds: [],
      });
      await service.setDepartmentTransferSettings(tx, v.a, {
        receivingProfileId: null,
        destinationDepartmentIds: [v.b],
      });
    });
    return v;
  }

  it("lists the incoming queue for the receiving desk and answers null for any other profile", async () => {
    const v = await ready();
    const request = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    await withTransaction(suite.db, async (tx) => {
      const desk = { departmentId: v.b, personId: "receiver", profileId: v.profile };
      expect((await service.listIncomingDepartmentTransfers(tx, desk))?.requests).toMatchObject([
        { id: request.id, status: "pending" },
      ]);
      expect(
        await service.listIncomingDepartmentTransfers(tx, {
          ...desk,
          profileId: randomUUID(),
        }),
      ).toBeNull();
    });
  });

  it("refuses the opposite direction even when both departments have receiving desks", async () => {
    const v = await ready();
    await withTransaction(suite.db, async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" });
      await setProfileServiceScope(tx, profile!.id, {
        departmentId: v.a,
        allowedZoneIds: null,
        startingZoneId: v.az,
      });
      await service.setDepartmentTransferSettings(tx, v.a, {
        receivingProfileId: profile!.id,
        destinationDepartmentIds: [v.b],
      });
    });
    await withTransaction(suite.db, (tx) =>
      tx
        .update(workingOrders)
        .set({ zoneId: v.bz, departmentId: v.b })
        .where(eq(workingOrders.id, v.tab)),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        service.requestDepartmentTransfer(tx, v.tab, v.a, {
          departmentId: v.b,
          personId: "sender",
        }),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.not_allowed" });
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.tabId, v.tab)),
    ).toEqual([]);
  });

  it("refuses an open party tab before reserving its pending transfer slot", async () => {
    const v = await ready();
    const [before] = await withTransaction(suite.db, async (tx) => {
      await seedPerson(tx, { id: "sender" });
      const [party] = await tx.insert(parties).values({ openedBy: "sender" }).returning();
      return tx
        .update(workingOrders)
        .set({ partyId: party!.id })
        .where(eq(workingOrders.id, v.tab))
        .returning();
    });
    await expect(
      withTransaction(suite.db, (tx) =>
        service.requestDepartmentTransfer(tx, v.tab, v.b, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
    ).rejects.toMatchObject({
      code: "department_transfer.structure_unsupported",
      params: { tabId: v.tab },
    });
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.tabId, v.tab)),
    ).toEqual([]);
    expect(await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab))).toEqual([
      before,
    ]);
  });

  it.each(["sender", "missing", "inactive", "desk", "retired", "scope", "closed"] as const)(
    "refuses a request with %s no longer valid",
    async (kind) => {
      const v = await ready();
      await withTransaction(suite.db, async (tx) => {
        if (kind === "inactive")
          await tx.update(departments).set({ active: false }).where(eq(departments.id, v.b));
        if (kind === "desk")
          await service.setDepartmentTransferSettings(tx, v.b, {
            receivingProfileId: null,
            destinationDepartmentIds: [],
          });
        if (kind === "retired")
          await tx
            .update(deviceProfiles)
            .set({ retiredAt: new Date().toISOString() })
            .where(eq(deviceProfiles.id, v.profile));
        if (kind === "scope")
          await setProfileServiceScope(tx, v.profile, {
            departmentId: v.a,
            allowedZoneIds: null,
            startingZoneId: v.az,
          });
        if (kind === "closed")
          await tx
            .update(workingOrders)
            .set({ status: "abandoned" })
            .where(eq(workingOrders.id, v.tab));
      });
      const destination = kind === "missing" ? randomUUID() : v.b;
      const sender = kind === "sender" ? v.b : v.a;
      const code =
        kind === "closed"
          ? "department_transfer.tab_unavailable"
          : kind === "sender"
            ? "department_transfer.not_allowed"
            : kind === "missing" || kind === "inactive"
              ? "department.not_found"
              : "department_transfer.desk_unavailable";
      await expect(
        withTransaction(suite.db, (tx) =>
          service.requestDepartmentTransfer(tx, v.tab, destination, {
            departmentId: sender,
            personId: "sender",
          }),
        ),
      ).rejects.toMatchObject({ code });
      expect(
        await suite.db
          .select()
          .from(departmentTransferRequests)
          .where(eq(departmentTransferRequests.tabId, v.tab)),
      ).toEqual([]);
    },
  );

  it("refuses a second pending destination and allows another request after withdrawal", async () => {
    const v = await ready();
    const request = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        service.requestDepartmentTransfer(tx, v.tab, v.b, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.pending" });
    expect(service).toHaveProperty("withdrawDepartmentTransfer", expect.any(Function));
    await expect(
      withTransaction(suite.db, (tx) =>
        service.withdrawDepartmentTransfer(tx, request.id, {
          departmentId: v.b,
          personId: "other",
        }),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.not_allowed" });
    const withdrawn = await withTransaction(suite.db, (tx) =>
      service.withdrawDepartmentTransfer(tx, request.id, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    expect(withdrawn).toMatchObject({ status: "withdrawn", resolvedBy: "sender", revision: 1 });
    expect(withdrawn.resolvedAt).toEqual(expect.any(String));
    await expect(
      withTransaction(suite.db, (tx) =>
        service.withdrawDepartmentTransfer(tx, request.id, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.not_pending" });
    const next = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    expect(next.id).not.toBe(request.id);
    expect(await withTransaction(suite.db, (tx) => pendingRows(tx, v.b))).toEqual([next]);
  });

  it.each(["wrong_department", "retired", "shared", "self", "missing", "inactive"] as const)(
    "refuses %s settings and retains the previous configuration",
    async (kind) => {
      const v = await ready();
      const before = await withTransaction(suite.db, (tx) =>
        service.readDepartmentTransferSettings(tx, v.b),
      );
      let target = v.a;
      await withTransaction(suite.db, async (tx) => {
        if (kind === "retired")
          await tx
            .update(deviceProfiles)
            .set({ retiredAt: new Date().toISOString() })
            .where(eq(deviceProfiles.id, v.profile));
        if (kind === "shared")
          await tx
            .update(deviceProfiles)
            .set({ formFactor: "kds" })
            .where(eq(deviceProfiles.id, v.profile));
        if (kind === "inactive")
          await tx.update(departments).set({ active: false }).where(eq(departments.id, v.a));
      });
      const profileId =
        kind === "wrong_department"
          ? await withTransaction(suite.db, async (tx) => {
              const [p] = await seedDeviceProfiles(tx, { name: randomUUID(), formFactor: "pos" });
              await setProfileServiceScope(tx, p!.id, {
                departmentId: v.a,
                allowedZoneIds: null,
                startingZoneId: v.az,
              });
              return p!.id;
            })
          : v.profile;
      if (kind === "self") target = v.b;
      if (kind === "missing") target = randomUUID();
      await expect(
        withTransaction(suite.db, (tx) =>
          service.setDepartmentTransferSettings(tx, v.b, {
            receivingProfileId: profileId,
            destinationDepartmentIds: [target],
          }),
        ),
      ).rejects.toMatchObject({ code: "department_transfer.settings_invalid" });
      expect(
        await withTransaction(suite.db, (tx) => service.readDepartmentTransferSettings(tx, v.b)),
      ).toEqual(before);
    },
  );

  it("refuses a desk whose permitted zones have all been deactivated", async () => {
    const v = await ready();
    await withTransaction(suite.db, (tx) =>
      tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, v.bz)),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        service.requestDepartmentTransfer(tx, v.tab, v.b, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.desk_unavailable" });
  });
  it("allows deleting an unused receiving profile and keeps the pending request", async () => {
    const v = await ready();
    const request = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        tx.delete(deviceProfiles).where(eq(deviceProfiles.id, v.profile)),
      ),
    ).resolves.toBeDefined();
    expect(
      await withTransaction(suite.db, (tx) => service.readDepartmentTransferSettings(tx, v.b)),
    ).toEqual({ departmentId: v.b, receivingProfileId: null, destinationDepartmentIds: [] });
    expect(await withTransaction(suite.db, (tx) => pendingRows(tx, v.b))).toEqual([request]);
  });

  async function pending() {
    const v = await ready();
    const request = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    return { ...v, request };
  }
  const receiver = (v: Awaited<ReturnType<typeof pending>>) => ({
    departmentId: v.b,
    personId: "receiver",
    profileId: v.profile,
  });
  const accept = (
    v: Awaited<ReturnType<typeof pending>>,
    revision = 0,
    zoneId = v.bz,
    tableId: string | null = null,
  ) =>
    withTransaction(suite.db, (tx) =>
      service.acceptDepartmentTransfer(tx, v.request.id, receiver(v), {
        tabRevision: revision,
        zoneId,
        tableId,
      }),
    );

  it.each([
    ["after confirmation", true],
    ["after the last period ends", false],
  ] as const)("accepts a transfer %s", async (_, confirmed) => {
    const v = await pending();
    await withTransaction(suite.db, async (tx) => {
      await (async () => {
        await tx.run(
          sql`update settings set doc = json_set(doc, '$.timeZone', ${"Europe/Madrid"}) where module = 'business_day'`,
        );
        await seedBusinessDay(tx, { dayCutover: "06:00" });
      })();
      const menu = await createMenu(tx, { name: "Late service" });
      const period = await service.saveMenuPeriod(tx, v.b, {
        name: "Late service",
        menuId: menu.id,
        staffMenuIds: [],
      });
      await service.replaceMenuWeek(
        tx,
        v.b,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [{ periodId: period.id, startsAt: "21:00", endsAt: "01:00" }],
        })),
        new Date("2026-10-05T12:00:00Z"),
        1,
      );
      await service.replaceZoneClosedWeek(
        tx,
        v.bz,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          ranges: [{ startsAt: "23:30", endsAt: "06:00" }],
        })),
        1,
        new Date("2026-10-05T12:00:00Z"),
      );
    });
    const before = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab));
    vi.setSystemTime(new Date("2026-10-05T23:45:00+02:00"));
    await expect(accept(v)).rejects.toMatchObject({
      code: "service_zone.closed",
      params: { zoneId: v.bz },
    });
    expect(await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab))).toEqual(
      before,
    );
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.id, v.request.id)),
    ).toEqual([v.request]);
    expect(await getOrderServiceContext(suite.db, v.tab)).toEqual({
      zoneId: v.az,
      departmentId: v.a,
      serviceMode: "table_tab",
      tablePayFirst: false,
    });
    if (!confirmed) vi.setSystemTime(new Date("2026-10-06T01:15:00+02:00"));
    expect(
      await withTransaction(suite.db, (tx) =>
        service.acceptDepartmentTransfer(tx, v.request.id, receiver(v), {
          tabRevision: 0,
          zoneId: v.bz,
          tableId: null,
          ...(confirmed ? { zoneConfirmation: { zoneId: v.bz, personId: "receiver" } } : {}),
        }),
      ),
    ).toMatchObject({ status: "accepted", destinationZoneId: v.bz });
  });

  it("keeps overnight pending requests and all answers since the venue day began", async () => {
    const v = await pending();
    vi.setSystemTime(new Date("2026-10-08T01:00:00Z"));
    const ids = Array.from({ length: 102 }, () => randomUUID());
    await withTransaction(suite.db, async (tx) => {
      await seedBusinessDay(tx, { timeZone: "Europe/Madrid", dayCutover: "06:00" });
      await tx
        .update(departmentTransferRequests)
        .set({ createdAt: "2020-01-01T00:00:00.000Z" })
        .where(eq(departmentTransferRequests.id, v.request.id));
      await tx.insert(departmentTransferRequests).values(
        ids.map((id, index) => ({
          id,
          tabId: v.tab,
          sourceDepartmentId: v.a,
          destinationDepartmentId: v.b,
          senderId: "sender",
          status: "withdrawn" as const,
          createdAt: "2026-10-07T03:00:00.000Z",
          resolvedAt: new Date(Date.UTC(2026, 9, 7, 4, 0, index - 1)).toISOString(),
        })),
      );
    });
    const sender = { departmentId: v.a, personId: "sender" };
    const rows = await withTransaction(suite.db, (tx) =>
      service.listDepartmentSentTransfers(tx, sender),
    );
    expect(rows).toHaveLength(102);
    expect(rows.find((row) => row.id === v.request.id)?.status).toBe("pending");
    expect(
      rows
        .filter((row) => row.status !== "pending")
        .map((row) => row.id)
        .sort(),
    ).toEqual(ids.slice(1).sort());
    const history = await withTransaction(suite.db, (tx) =>
      service.listSentDepartmentTransfers(tx, v.tab, sender),
    );
    expect(history).toHaveLength(103);
    const desk = await withTransaction(suite.db, (tx) =>
      service.listIncomingDepartmentTransfers(tx, receiver(v)),
    );
    expect(desk?.requests.map((row) => row.id)).toEqual([v.request.id]);
    expect(desk?.receivedHistory.map((row) => row.id).sort()).toEqual(ids.slice(1).sort());
    expect(history.some((row) => row.id === ids[0])).toBe(true);
  });

  it.each(["request", "tab", "department"] as const)(
    "reads resolved %s transfer history after deleting the source department",
    async (reader) => {
      const v = await pending();
      const accepted = await accept(v);
      const sender = { departmentId: v.a, personId: "sender" };
      await withTransaction(suite.db, (tx) =>
        service.deleteDepartment(
          tx,
          {
            removeSets: async () => {},
            readImpact: async () => ({ refusals: [], removes: [] }),
            clear: async () => {},
          },
          v.a,
          new Date("2026-10-11T12:00:00Z"),
        ),
      );
      const before = await withTransaction(suite.db, async (tx) => ({
        request: await tx
          .select()
          .from(departmentTransferRequests)
          .where(eq(departmentTransferRequests.id, v.request.id)),
        context: await tx.select().from(workingOrders).where(eq(workingOrders.id, v.tab)),
        department: await tx.select().from(departments).where(eq(departments.id, v.a)),
      }));
      expect(before.department).toContainEqual(
        expect.objectContaining({ id: v.a, active: false, name: "Deli" }),
      );
      if (reader === "request") {
        expect(
          await withTransaction(suite.db, (tx) =>
            service.readDepartmentTransfer(tx, v.request.id, sender),
          ),
        ).toEqual(accepted);
      } else {
        const history = await withTransaction(suite.db, (tx) =>
          reader === "tab"
            ? service.listSentDepartmentTransfers(tx, v.tab, sender)
            : service.listDepartmentSentTransfers(tx, sender),
        );
        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({
          ...accepted,
          currentDepartmentId: v.b,
          summary: {
            orderNumber: 1,
            tabLabel: null,
            sourceDepartmentName: "Deli",
            destinationDepartmentName: "Restaurant",
          },
        });
      }
      await expect(
        withTransaction(suite.db, (tx) =>
          service.readDepartmentTransfer(tx, v.request.id, { ...sender, departmentId: v.b }),
        ),
      ).rejects.toMatchObject({ code: "department_transfer.not_allowed" });
      await expect(
        withTransaction(suite.db, (tx) =>
          service.withdrawDepartmentTransfer(tx, v.request.id, sender),
        ),
      ).rejects.toMatchObject({ code: "department.not_found" });
      expect(
        await withTransaction(suite.db, (tx) =>
          service.listSentDepartmentTransfers(tx, v.tab, { ...sender, departmentId: v.b }),
        ),
      ).toEqual([]);
      expect(
        await withTransaction(suite.db, (tx) =>
          service.listDepartmentSentTransfers(tx, { ...sender, departmentId: v.b }),
        ),
      ).toEqual([]);
      expect(
        await withTransaction(suite.db, async (tx) => ({
          request: await tx
            .select()
            .from(departmentTransferRequests)
            .where(eq(departmentTransferRequests.id, v.request.id)),
          context: await tx.select().from(workingOrders).where(eq(workingOrders.id, v.tab)),
          department: await tx.select().from(departments).where(eq(departments.id, v.a)),
        })),
      ).toEqual(before);
    },
  );
  it("still refuses pending reads and actions against a deleted source without writes", async () => {
    const v = await pending();
    await withTransaction(suite.db, (tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, v.a)),
    );
    const sender = { departmentId: v.a, personId: "sender" };
    const snapshot = () =>
      withTransaction(suite.db, async (tx) => {
        const tables = await tx.execute<{ name: string }>(
          sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`,
        );
        const rows: Record<string, unknown[]> = {};
        for (const { name } of tables.rows)
          rows[name] = (
            await tx.execute(sql`select * from ${sql.identifier(name)} order by rowid`)
          ).rows;
        return rows;
      });
    const before = await snapshot();
    for (const action of [
      (tx: Transaction) => service.readDepartmentTransfer(tx, v.request.id, sender),
      (tx: Transaction) => service.listSentDepartmentTransfers(tx, v.tab, sender),
      (tx: Transaction) => service.listDepartmentSentTransfers(tx, sender),
      (tx: Transaction) => service.withdrawDepartmentTransfer(tx, v.request.id, sender),
      (tx: Transaction) => service.requestDepartmentTransfer(tx, v.tab, v.b, sender),
    ]) {
      await expect(withTransaction<unknown>(suite.db, action)).rejects.toMatchObject({
        code: "department.not_found",
      });
      expect(await snapshot()).toEqual(before);
    }
  });

  it("reports current responsibility separately from an old accepted transfer", async () => {
    const v = await pending();
    await accept(v);
    const sender = { departmentId: v.a, personId: "sender" };
    let rows = await withTransaction(suite.db, (tx) =>
      service.listDepartmentSentTransfers(tx, sender),
    );
    expect(rows[0]).toMatchObject({ status: "accepted", currentDepartmentId: v.b });
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, v.tab, v.az));
    rows = await withTransaction(suite.db, (tx) => service.listDepartmentSentTransfers(tx, sender));
    expect(rows[0]).toMatchObject({ status: "accepted", currentDepartmentId: v.a });
  });

  it("keeps an already pending transfer actionable when its sending direction is removed", async () => {
    const v = await pending();
    await withTransaction(suite.db, (tx) =>
      service.setDepartmentTransferSettings(tx, v.a, {
        receivingProfileId: null,
        destinationDepartmentIds: [],
      }),
    );
    expect(
      await withTransaction(suite.db, (tx) =>
        service.listDepartmentTransferDestinations(tx, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
    ).toEqual([]);
    expect((await accept(v)).status).toBe("accepted");
  });

  it("withdraws only pending requests at tab lifecycle changes and keeps resolved history", async () => {
    const v = await pending();
    const other = await pending();
    await withTransaction(suite.db, (tx) => service.withdrawPendingDepartmentTransfers(tx, []));
    await withTransaction(suite.db, (tx) =>
      service.withdrawPendingDepartmentTransfers(tx, [v.tab]),
    );
    expect(
      (
        await service.readDepartmentTransfer(suite.db, other.request.id, {
          departmentId: other.a,
          personId: "sender",
        })
      ).status,
    ).toBe("pending");
    const [withdrawn] = await suite.db
      .select()
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.id, v.request.id));
    expect(withdrawn).toMatchObject({
      status: "withdrawn",
      revision: 1,
      resolvedBy: null,
      resolvedAt: expect.any(String),
    });
    expect(await withTransaction(suite.db, (tx) => pendingRows(tx, v.b))).toEqual([]);
    await expect(accept(v)).rejects.toMatchObject({ code: "department_transfer.not_pending" });
    await withTransaction(suite.db, (tx) =>
      service.withdrawPendingDepartmentTransfers(tx, [v.tab]),
    );
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.id, v.request.id)),
    ).toEqual([withdrawn]);
    const accepted = await pending();
    await accept(accepted);
    const before = await suite.db
      .select()
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.id, accepted.request.id));
    await withTransaction(suite.db, (tx) =>
      service.withdrawPendingDepartmentTransfers(tx, [accepted.tab]),
    );
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.id, accepted.request.id)),
    ).toEqual(before);
  });

  it("keeps a pending request if the lifecycle transaction rolls back", async () => {
    const v = await pending();
    const before = await suite.db
      .select()
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.id, v.request.id));
    await expect(
      withTransaction(suite.db, async (tx) => {
        await service.withdrawPendingDepartmentTransfers(tx, [v.tab]);
        throw new Error("rollback lifecycle");
      }),
    ).rejects.toThrow("rollback lifecycle");
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.id, v.request.id)),
    ).toEqual(before);
    expect((await accept(v)).status).toBe("accepted");
  });

  it("withdraws a pending request when another operation changes the tab department", async () => {
    const v = await pending();
    await withTransaction(suite.db, (tx) => service.retargetOrderServiceContext(tx, v.tab, v.bz));
    const [request] = await suite.db
      .select()
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.id, v.request.id));
    expect(request).toMatchObject({ status: "withdrawn", revision: 1 });
    await expect(accept(v)).rejects.toMatchObject({ code: "department_transfer.not_pending" });
    const unchanged = await pending();
    await withTransaction(suite.db, (tx) =>
      service.retargetOrderServiceContext(tx, unchanged.tab, unchanged.az),
    );
    expect(
      (
        await service.readDepartmentTransfer(suite.db, unchanged.request.id, {
          departmentId: unchanged.a,
          personId: "sender",
        })
      ).status,
    ).toBe("pending");
    expect((await accept(unchanged)).status).toBe("accepted");
  });

  it("accepts once against the latest revision while retaining ordered line values and source kitchen instructions", async () => {
    const v = await pending();
    const before = await withTransaction(suite.db, async (tx) => {
      const [station] = await tx
        .insert(kitchenStations)
        .values({ name: "Source kitchen" })
        .returning();
      const [unit] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { en: "each" },
          abbreviation: { en: "ea" },
          precision: 0,
          seedKey: "each",
        })
        .returning();
      const menu = await createMenu(tx, { name: "Source menu" });
      const product = await createProduct(tx, {
        categoryId: null,
        name: "Soup",
        pricingUnit: "each",
        unitPrice: "2.35",
      });
      const offer = await addProductToMenu(tx, { menuId: menu.id, productId: product.id });
      const [line] = await tx
        .insert(workingOrderLines)
        .values({
          workingOrderId: v.tab,
          lineNo: 1,
          name: "Staff soup",
          kitchenName: "Kitchen broth",
          descriptions: { "en-GB": "Customer soup" },
          quantity: 1000,
          unitPriceGross: 235,
          lineTotal: 235,
          makeAtStationId: station!.id,
          note: "Pickup at deli",
          sentAt: "2026-10-07T08:00:00.000Z",
        })
        .returning();
      await tx.update(workingOrders).set({ revision: 3 }).where(eq(workingOrders.id, v.tab));
      const [beforeLine] = await tx
        .update(workingOrderLines)
        .set({
          menuItemId: offer.id,
          menuId: menu.id,
          menuName: "Source menu",
          offerDepartmentId: v.a,
          departmentName: "Deli",
          offerCategoryName: "Soup course",
          unitId: unit!.id,
          offerUnitName: { en: "ea" },
          offerUnitPrecision: 0,
          soldInEach: true,
        })
        .where(eq(workingOrderLines.id, line!.id))
        .returning();
      return beforeLine!;
    });
    expect(service).toHaveProperty("acceptDepartmentTransfer", expect.any(Function));
    await expect(accept(v, 0)).rejects.toMatchObject({
      code: "working_order.out_of_date",
      params: { workingOrderId: v.tab, revision: 3 },
    });
    const result = await accept(v, 3);
    expect(result).toMatchObject({
      status: "accepted",
      resolvedBy: "receiver",
      destinationZoneId: v.bz,
      revision: 1,
    });
    expect(result.resolvedAt).toEqual(expect.any(String));
    expect(await withTransaction(suite.db, (tx) => getOrderServiceContext(tx, v.tab))).toEqual({
      zoneId: v.bz,
      departmentId: v.b,
      serviceMode: "table_tab",
      tablePayFirst: false,
    });
    const [tab] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab));
    expect(tab).toMatchObject({
      status: "open",
      revision: 4,
      partyId: null,
      deliveryTableId: null,
    });
    expect(
      await suite.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, v.tab)),
    ).toEqual([before]);
    await expect(accept(v, 4)).rejects.toMatchObject({ code: "department_transfer.not_pending" });
    expect(await withTransaction(suite.db, (tx) => pendingRows(tx, v.b))).toEqual([]);
  });

  it("admits a placed outstanding tab without reopening it", async () => {
    const v = await ready();
    await withTransaction(suite.db, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, v.tab)),
    );
    const request = await withTransaction(suite.db, (tx) =>
      service.requestDepartmentTransfer(tx, v.tab, v.b, {
        departmentId: v.a,
        personId: "sender",
      }),
    );
    await accept({ ...v, request });
    const [tab] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab));
    expect(tab).toMatchObject({ status: "placed", revision: 1 });
  });

  it.each([
    "partial_card",
    "closed",
    "sender_changed",
    "wrong_zone",
    "disabled_zone",
    "wrong_profile",
    "retired_profile",
    "desk_changed",
    "party",
  ] as const)(
    "refuses acceptance after %s without changing responsibility or request",
    async (kind) => {
      const v = await pending();
      let zoneId = v.bz;
      let actor = receiver(v);
      await withTransaction(suite.db, async (tx) => {
        if (kind === "partial_card")
          await tx.insert(billPayments).values({
            workingOrderId: v.tab,
            submissionId: randomUUID(),
            fingerprint: "test",
            kind: "contribution",
            method: "card",
            applied: 100,
            state: "pending",
            requestedBy: "sender",
            source: "operator_script",
          });
        if (kind === "closed")
          await tx
            .update(workingOrders)
            .set({ status: "abandoned" })
            .where(eq(workingOrders.id, v.tab));
        if (kind === "sender_changed")
          await tx
            .update(workingOrders)
            .set({ departmentId: v.b, zoneId: v.bz })
            .where(eq(workingOrders.id, v.tab));
        if (kind === "disabled_zone") {
          await createServiceZone(tx, {
            name: "Other active receiving zone",
            departmentId: v.b,
          });
          await tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, v.bz));
        }
        if (kind === "retired_profile")
          await tx
            .update(deviceProfiles)
            .set({ retiredAt: new Date().toISOString() })
            .where(eq(deviceProfiles.id, v.profile));
        if (kind === "desk_changed")
          await service.setDepartmentTransferSettings(tx, v.b, {
            receivingProfileId: null,
            destinationDepartmentIds: [],
          });
        if (kind === "party") {
          await seedPerson(tx, { id: "sender" });
          const [party] = await tx.insert(parties).values({ openedBy: "sender" }).returning();
          await tx
            .update(workingOrders)
            .set({ partyId: party!.id })
            .where(eq(workingOrders.id, v.tab));
        }
      });
      if (kind === "wrong_zone") zoneId = v.az;
      if (kind === "wrong_profile") actor = { ...actor, profileId: randomUUID() };
      const [before] = await suite.db
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, v.tab));
      const code =
        kind === "partial_card"
          ? "order.payment_in_flight"
          : kind === "closed"
            ? "department_transfer.tab_unavailable"
            : kind === "party"
              ? "department_transfer.structure_unsupported"
              : kind === "sender_changed" ||
                  kind === "wrong_profile" ||
                  kind === "retired_profile" ||
                  kind === "desk_changed"
                ? "department_transfer.not_allowed"
                : "department_transfer.destination_invalid";
      await expect(
        withTransaction(suite.db, (tx) =>
          service.acceptDepartmentTransfer(tx, v.request.id, actor, {
            tabRevision: 0,
            zoneId,
            tableId: null,
          }),
        ),
      ).rejects.toMatchObject({ code });
      expect(
        await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab)),
      ).toEqual([before]);
      expect(
        await suite.db
          .select()
          .from(departmentTransferRequests)
          .where(eq(departmentTransferRequests.id, v.request.id)),
      ).toEqual([v.request]);
    },
  );

  it("sends a paid bill with no table to a counter, and refuses when there is none", async () => {
    const v = await pending();
    await withTransaction(suite.db, async (tx) => {
      const { id: zoneId } = await createServiceZone(tx, { name: "Room", departmentId: v.b });
      const paid = { status: "settled", settledAt: new Date().toISOString() } as const;
      await tx.update(workingOrders).set(paid).where(eq(workingOrders.id, v.tab));
      const input = { checkPaid: async () => {}, tabRevision: 0, zoneId, tableId: null };
      const send = () => service.acceptDepartmentTransfer(tx, v.request.id, receiver(v), input);
      await expect(send()).rejects.toMatchObject({ code: "department_transfer.table_required" });
      await tx.update(floorZones).set({ orderStart: "counter" }).where(eq(floorZones.id, v.bz));
      expect(await send()).toMatchObject({ destinationZoneId: v.bz });
    });
  });

  it("refuses a destination table with no today's row", async () => {
    const v = await pending();
    const [table] = await suite.db
      .insert(diningTables)
      .values({
        zoneId: v.bz,
        label: randomUUID(),
      })
      .returning();
    await expect(accept(v, 0, v.bz, table!.id)).rejects.toMatchObject({
      code: "department_transfer.destination_invalid",
      params: { field: "tableId" },
    });
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.id, v.request.id)),
    ).toEqual([v.request]);
  });

  it("leaves seating and the revision to the table move when accepting at a table", async () => {
    const v = await pending();
    const [table] = await withTransaction(suite.db, (tx) =>
      tx.insert(diningTables).values({ zoneId: v.bz, label: randomUUID() }).returning(),
    );
    await suite.db
      .update(diningTables)
      .set({ onFloor: true })
      .where(eq(diningTables.id, table!.id));
    await accept(v, 0, v.bz, table!.id);
    const [tab] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab));
    expect(tab).toMatchObject({ deliveryTableId: null, partyId: null, revision: 0 });
  });
  it("refuses a table in another zone", async () => {
    const v = await pending();
    const [table] = await withTransaction(suite.db, (tx) =>
      tx.insert(diningTables).values({ zoneId: v.az, label: randomUUID() }).returning(),
    );
    await expect(accept(v, 0, v.bz, table!.id)).rejects.toMatchObject({
      code: "department_transfer.destination_invalid",
      params: { field: "tableId" },
    });
  });

  it("serializes two receivers so exactly one accepts", async () => {
    const v = await pending();
    const results = await Promise.allSettled([accept(v), accept(v)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: "department_transfer.not_pending" });
    const [tab] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, v.tab));
    expect(tab!.revision).toBe(1);
  });
  it("serializes withdrawal with acceptance without two resolutions", async () => {
    const v = await pending();
    const results = await Promise.allSettled([
      withTransaction(suite.db, (tx) =>
        service.withdrawDepartmentTransfer(tx, v.request.id, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
      accept(v),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason,
    ).toMatchObject({ code: "department_transfer.not_pending" });
    const [request] = await suite.db
      .select()
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.id, v.request.id));
    expect(request!.status).toBe("withdrawn");
    expect(
      await withTransaction(suite.db, (tx) => getOrderServiceContext(tx, v.tab)),
    ).toMatchObject({ departmentId: v.a, zoneId: v.az });
  });
  it("stores a blank decline reason as null", async () => {
    const v = await pending();
    const result = await withTransaction(suite.db, (tx) =>
      service.declineDepartmentTransfer(tx, v.request.id, receiver(v), "  "),
    );
    expect(result).toMatchObject({ status: "declined", reason: null, resolvedBy: "receiver" });
  });
  it("trims a decline reason and records the receiving person without moving the tab", async () => {
    const v = await pending();
    expect(service).toHaveProperty("declineDepartmentTransfer", expect.any(Function));
    const result = await withTransaction(suite.db, (tx) =>
      service.declineDepartmentTransfer(tx, v.request.id, receiver(v), "  Closing soon  "),
    );
    expect(result).toMatchObject({
      status: "declined",
      reason: "Closing soon",
      resolvedBy: "receiver",
      revision: 1,
    });
    expect(
      await withTransaction(suite.db, (tx) => getOrderServiceContext(tx, v.tab)),
    ).toMatchObject({ departmentId: v.a });
    await expect(accept(v)).rejects.toMatchObject({ code: "department_transfer.not_pending" });
  });

  it("refuses acceptance while a received card payment has a pending refund", async () => {
    const v = await pending();
    await withTransaction(suite.db, async (tx) => {
      const [payment] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: v.tab,
          submissionId: randomUUID(),
          fingerprint: "test",
          kind: "contribution",
          method: "card",
          applied: 100,
          state: "received",
          receivedAt: "2026-10-07T08:00:00.000Z",
          requestedBy: "sender",
          source: "operator_script",
        })
        .returning();
      await tx.insert(refunds).values({
        billPaymentId: payment!.id,
        nodeId: await seedNode(tx),
        method: "card",
        provider: "stripe",
        providerPaymentRef: "part-payment",
        submissionId: randomUUID(),
        fingerprint: "test",
        appliedAmount: 100,
        reason: "Return",
        authorizedBy: await seedPerson(tx, { id: "manager", displayName: "Manager" }),
        requestedBy: "sender",
        source: "operator_script",
        state: "pending",
      });
    });
    await expect(accept(v)).rejects.toMatchObject({
      code: "bill.refund_in_progress",
      params: { workingOrderId: v.tab },
    });
    expect(
      await withTransaction(suite.db, (tx) => getOrderServiceContext(tx, v.tab)),
    ).toMatchObject({ departmentId: v.a, zoneId: v.az });
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.id, v.request.id)),
    ).toEqual([v.request]);
  });

  it("refuses a receiver from another department and an unknown request", async () => {
    const v = await pending();
    await expect(
      withTransaction(suite.db, (tx) =>
        service.acceptDepartmentTransfer(
          tx,
          v.request.id,
          { ...receiver(v), departmentId: v.a },
          { tabRevision: 0, zoneId: v.bz, tableId: null },
        ),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.not_allowed" });
    await expect(
      withTransaction(suite.db, (tx) =>
        service.declineDepartmentTransfer(tx, randomUUID(), receiver(v), "Closing soon"),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.not_found" });
  });

  it.each(["missing", "disabled"])(
    "refuses a %s destination table without accepting",
    async (kind) => {
      const v = await pending();
      let tableId: string = randomUUID();
      if (kind === "disabled") {
        const [table] = await withTransaction(suite.db, (tx) =>
          tx
            .insert(diningTables)
            .values({
              zoneId: v.bz,
              label: randomUUID(),
            })
            .returning(),
        );
        tableId = table!.id;
      }
      await expect(accept(v, 0, v.bz, tableId)).rejects.toMatchObject({
        code: "department_transfer.destination_invalid",
        params: { field: "tableId" },
      });
      expect(
        await suite.db
          .select()
          .from(departmentTransferRequests)
          .where(eq(departmentTransferRequests.id, v.request.id)),
      ).toEqual([v.request]);
    },
  );

  it("allows acceptance after a card payment has been received", async () => {
    const v = await pending();
    await withTransaction(suite.db, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: v.tab,
        submissionId: randomUUID(),
        fingerprint: "test",
        kind: "contribution",
        method: "card",
        applied: 100,
        state: "received",
        receivedAt: "2026-10-07T08:00:00.000Z",
        requestedBy: "sender",
        source: "operator_script",
      }),
    );
    const result = await accept(v);
    expect(result).toMatchObject({ status: "accepted", resolvedBy: "receiver" });
    const [payment] = await suite.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, v.tab));
    expect(payment).toMatchObject({
      applied: 100,
      state: "received",
      receivedAt: "2026-10-07T08:00:00.000Z",
    });
  });

  describe("an order's way of selling when it is accepted into another department (A1522)", () => {
    type Pending = Awaited<ReturnType<typeof pending>>;

    /** The deli's counter order sold `dining`, accepted into the restaurant's zone. */
    async function deliOrder(
      dining: Dining,
      restaurant: { dining: DiningPolicy; orderStart: "table" | "counter" },
    ): Promise<Pending> {
      const v = await pending();
      await withTransaction(suite.db, async (tx) => {
        await setDepartmentSalePolicyField(tx, v.a, "dining", "till_choice");
        await setDepartmentSalePolicyField(tx, v.b, "dining", restaurant.dining);
        await service.setZoneSalePolicyOverride(tx, v.bz, "orderStart", restaurant.orderStart);
        await tx
          .update(workingOrders)
          .set({ serviceMode: "prepay" })
          .where(eq(workingOrders.id, v.tab));
        await tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, v.tab));
      });
      return v;
    }

    async function addLine(
      tx: Transaction,
      v: Pending,
      options: { sentAt?: string } = {},
    ): Promise<string> {
      const [line] = await tx
        .insert(workingOrderLines)
        .values({
          workingOrderId: v.tab,
          lineNo: 1,
          name: "Set lunch",
          descriptions: { "en-GB": "Set lunch" },
          quantity: 1000,
          unitPriceGross: 1400,
          lineTotal: 1400,
          ...(options.sentAt === undefined ? {} : { sentAt: options.sentAt }),
        })
        .returning({ id: workingOrderLines.id });
      return line!.id;
    }

    async function diningOf(tab: string): Promise<Dining> {
      const [row] = await suite.db
        .select({ dining: workingOrders.dining })
        .from(workingOrders)
        .where(eq(workingOrders.id, tab));
      return row!.dining;
    }

    it("keeps an unsent takeaway counter order takeaway in a department that sells only eaten here", async () => {
      const v = await deliOrder("takeaway", { dining: "eat_in", orderStart: "counter" });
      await accept(v);
      expect(await diningOf(v.tab)).toBe("takeaway");
    });

    it("keeps an unsent counter order eaten here in a department that sells only takeaway", async () => {
      const v = await deliOrder("eat_in", { dining: "takeaway", orderStart: "counter" });
      await accept(v);
      expect(await diningOf(v.tab)).toBe("eat_in");
    });

    it.each(["eat_in", "takeaway"] as const)(
      "leaves an unsent %s counter order's way for staff to switch in a till-choice department",
      async (dining) => {
        const v = await deliOrder(dining, { dining: "till_choice", orderStart: "counter" });
        await accept(v);
        expect(await diningOf(v.tab)).toBe(dining);
      },
    );

    it.each(["till_choice", "eat_in"] as const)(
      "keeps an unsent takeaway counter order takeaway at a table of a %s department",
      async (dining) => {
        const v = await deliOrder("takeaway", { dining, orderStart: "table" });
        await accept(v);
        expect(await diningOf(v.tab)).toBe("takeaway");
      },
    );

    it.each(["eat_in", "till_choice"] as const)(
      "keeps a sent takeaway order takeaway in a %s department",
      async (dining) => {
        const v = await deliOrder("takeaway", { dining, orderStart: "counter" });
        await withTransaction(suite.db, (tx) =>
          addLine(tx, v, { sentAt: "2026-10-07T08:00:00.000Z" }),
        );
        await accept(v);
        expect(await diningOf(v.tab)).toBe("takeaway");
      },
    );
  });

  it("offers a destination only while its receiving desk can still receive", async () => {
    const v = await ready();
    const sender = { departmentId: v.a, personId: "sender" };
    expect(
      await withTransaction(suite.db, (tx) =>
        service.listDepartmentTransferDestinations(tx, sender),
      ),
    ).toEqual([{ id: v.b, name: "Restaurant" }]);
    await suite.db
      .update(deviceProfiles)
      .set({ retiredAt: new Date().toISOString() })
      .where(eq(deviceProfiles.id, v.profile));
    expect(
      await withTransaction(suite.db, (tx) =>
        service.listDepartmentTransferDestinations(tx, sender),
      ),
    ).toEqual([]);
  });

  it("answers not found when reading or withdrawing a transfer that does not exist", async () => {
    const v = await ready();
    const requestId = randomUUID();
    const sender = { departmentId: v.a, personId: "sender" };
    await expect(
      withTransaction(suite.db, (tx) => service.readDepartmentTransfer(tx, requestId, sender)),
    ).rejects.toMatchObject({ code: "department_transfer.not_found", params: { requestId } });
    await expect(
      withTransaction(suite.db, (tx) => service.withdrawDepartmentTransfer(tx, requestId, sender)),
    ).rejects.toMatchObject({ code: "department_transfer.not_found", params: { requestId } });
  });

  it("refuses to list a tab's sent transfers for a department that was never recorded", async () => {
    const v = await ready();
    const departmentId = randomUUID();
    await expect(
      withTransaction(suite.db, (tx) =>
        service.listSentDepartmentTransfers(tx, v.tab, { departmentId, personId: "sender" }),
      ),
    ).rejects.toMatchObject({ code: "department.not_found", params: { departmentId } });
  });

  it("refuses to list sent transfers of a tab that belongs to another department", async () => {
    const v = await ready();
    await expect(
      withTransaction(suite.db, (tx) =>
        service.listSentDepartmentTransfers(tx, v.tab, { departmentId: v.b, personId: "sender" }),
      ),
    ).rejects.toMatchObject({ code: "department_transfer.not_allowed" });
  });

  it("refuses a tab whose table party is already closed", async () => {
    const v = await ready();
    await withTransaction(suite.db, async (tx) => {
      const [party] = await tx
        .insert(parties)
        .values({
          openedBy: "sender",
          state: "closed",
          closedAt: new Date().toISOString(),
          closedBy: "sender",
        })
        .returning();
      await tx.update(workingOrders).set({ partyId: party!.id }).where(eq(workingOrders.id, v.tab));
    });
    await expect(
      withTransaction(suite.db, (tx) =>
        service.requestDepartmentTransfer(tx, v.tab, v.b, {
          departmentId: v.a,
          personId: "sender",
        }),
      ),
    ).rejects.toMatchObject({
      code: "department_transfer.tab_unavailable",
      params: { tabId: v.tab },
    });
    expect(
      await suite.db
        .select()
        .from(departmentTransferRequests)
        .where(eq(departmentTransferRequests.tabId, v.tab)),
    ).toEqual([]);
  });
});

describe("combined department transfer settings", () => {
  it("saves a usable receiving profile with the department fields", async () => {
    const v = await venue();
    await withTransaction(suite.db, async (tx) => {
      await service.setZoneSalePolicyOverride(tx, v.bz, "orderStart", "counter");
      await service.setDepartmentSalePolicyField(tx, v.b, "printTradingName", true);
      await service.saveDepartmentEditSettings(tx, v.b, {
        name: "New restaurant",
        tradingName: "Receipt name",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        transfers: { receivingProfileId: v.profile, destinationDepartmentIds: [v.a] },
      });
      expect(await service.readDepartmentTransferSettings(tx, v.b)).toEqual({
        departmentId: v.b,
        receivingProfileId: v.profile,
        destinationDepartmentIds: [v.a],
      });
      expect(
        await tx
          .select({ profileId: departments.transferDeskProfileId })
          .from(departments)
          .where(eq(departments.id, v.b)),
      ).toEqual([{ profileId: v.profile }]);
      expect(await service.resolveSalePolicy(tx, v.bz)).toEqual({
        zoneId: v.bz,
        departmentId: v.b,
        departmentName: "New restaurant",
        tradingName: "Receipt name",
        printTradingName: true,
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: "numbered",
        dining: "eat_in",
        diningStartsAs: "eat_in",
      });
    });
  });

  it("rolls back every department field when its receiving profile belongs elsewhere", async () => {
    const v = await venue();
    const before = await withTransaction(suite.db, async (tx) => ({
      policy: await service.resolveSalePolicy(tx, v.az),
      transfers: await service.readDepartmentTransferSettings(tx, v.a),
    }));
    await expect(
      withTransaction(suite.db, async (tx) => {
        await service.setDepartmentSalePolicyField(tx, v.a, "printTradingName", true);
        await service.saveDepartmentEditSettings(tx, v.a, {
          name: "New deli",
          tradingName: "Changed receipt",
          paidWhen: "ticket_then_pay",
          collectionNumber: "numbered",
          transfers: { receivingProfileId: v.profile, destinationDepartmentIds: [v.b] },
        });
      }),
    ).rejects.toMatchObject({
      code: "department_transfer.settings_invalid",
      params: { field: "receivingProfileId" },
    });
    expect(
      await withTransaction(suite.db, async (tx) => ({
        policy: await service.resolveSalePolicy(tx, v.az),
        transfers: await service.readDepartmentTransferSettings(tx, v.a),
      })),
    ).toEqual(before);
  });
});
