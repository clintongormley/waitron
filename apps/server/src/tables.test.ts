import { seedPerson } from "@waitron/db/testing/seed.js";
import { closePartyTables } from "./party-close.js";
import { deleteZone } from "@waitron/venue-service";
import { floorDeletionFor } from "./floor-delete.js";
import { createTable } from "./testing/live-table.js";
import { createZone } from "./testing/service-zone.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  tableInService,
  DEFAULT_TIME_ZONE,
  diningTables,
  floorZones,
  parties,
  partyTables,
  ticketItems,
  withTransaction,
  workingOrderLines,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedKitchenStation, seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { assignMenuToVenue, createMenu, createCategory, createProduct } from "@waitron/menu";
import { AppError, nodeId as brandNodeId, jobOrigin } from "@waitron/shared";
import type { OriginConfig } from "./trading-context.js";

import { listTables, listZones, updateZone } from "./tables.js";
import { readLayout, saveLayout, type ZonePlanSave } from "./floor-plan.js";
import { resetZone } from "./floor-today-store.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { fireLines } from "./working-order-kitchen-fire.js";
import { openPartyTab, serveLine, unserveLine } from "./testing/serve-line.js";
import "./errors.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";

const LOCALE = "es-ES";

/**
 * The read under test takes its own clock later, so the age it measures is `minutes` plus the
 * suite's elapsed time. The cases below sit inside a band, not on its edge, so that drift is safe.
 */
function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

// The whole manifest: the tables here belong to several modules.
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

async function setupVenue(opts: { timeZone?: string } = {}): Promise<OriginConfig> {
  const timeZone = opts.timeZone ?? DEFAULT_TIME_ZONE;
  await seedVenue(db, {
    name: "Main bar",
    invoiceLocales: [LOCALE],
    timeZone,
  });
  const nodeId = await seedNode(db);
  return {
    origin: jobOrigin("dashboard"),
    nodeId: brandNodeId(nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

function asApp<T>(fn: (tx: Transaction) => Promise<T> | T): Promise<T> {
  return withTransaction(db, async (tx) => {
    return fn(tx);
  });
}

describe("table CRUD", () => {
  it("creates a table WITH a zone and lists it (active, by label)", async () => {
    await setupVenue();
    const { id: zoneId } = await asApp((tx) => createZone(tx, { name: "Terrace" }));
    const { id } = await asApp((tx) => createTable(tx, { label: "12", zoneId }));
    const tables = await asApp((tx) => listTables(tx, new Date()));
    expect(tables).toEqual([
      expect.objectContaining({
        id,
        label: "12",
        zoneId,
        zone: "Terrace",
        orderStart: "table",
        planTableId: null,
      }),
    ]);
  });
});

describe("a table deleted from the plan while it still stands", () => {
  it("says which business day it can still be booked for, in both lists", async () => {
    await setupVenue();
    const now = new Date("2026-10-09T11:00:00Z");
    const removals = enabledTableRemovals(ALL_MODULES);
    const { deleted, kept, planless } = await withTransaction(db, async (tx) => {
      const { id: zoneId } = await createZone(tx, { name: "Patio" });
      const { id: bare } = await createZone(tx, { name: "Bar" });
      const planless = await createTable(tx, { label: "Bar 1", zoneId: bare });
      const layout = await defaultLayout(tx, zoneId);
      const entry = (key: string, x: number) => ({
        key,
        label: key,
        seats: 4,
        fixed: false,
        partKeys: [],
        placement: { x, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 },
      });
      const first = { revision: 0, tables: [entry("P1", 0), entry("P2", 10)] };
      const { ids, revision } = await saveLayout(tx, removals, layout, first, now);
      const { tables } = await readLayout(tx, layout);
      const live = (key: string) => tables.find((t) => t.id === ids[key])!.liveTableId!;
      await resetZone(tx, removals, zoneId, now, "due");
      const second = { revision, tables: [{ ...entry("P2", 10), id: ids.P2! }] };
      await saveLayout(tx, removals, layout, second, now);
      return { deleted: live("P1"), kept: live("P2"), planless: planless.id };
    });
    for (const list of [
      await withTransaction(db, (tx) => listTables(tx, now)),
      await withTransaction(db, (tx) => listTablesWithState(tx, [], now)),
    ]) {
      const row = (id: string) => list.find((table) => table.id === id);
      expect(row(deleted)).toMatchObject({ onlyOn: "2026-10-09" });
      expect(row(kept)).toBeDefined();
      expect(row(kept)).not.toHaveProperty("onlyOn");
      expect(row(planless)).toBeDefined();
      expect(row(planless)).not.toHaveProperty("onlyOn");
    }
    const listed = await withTransaction(db, (tx) => listTables(tx, now));
    expect(listed.find(({ id }) => id === deleted)).toMatchObject({ dayStart: "06:00" });
  });
});

describe("a joined table's parts", () => {
  it("lists the real tables of a saved group with their own labels", async () => {
    await setupVenue();
    const { id: zoneId } = await asApp((tx) => createZone(tx, { name: "Counter" }));
    const entry = (
      key: string,
      label: string,
      seats: number,
      partKeys: string[] = [],
    ): ZonePlanSave["tables"][number] => ({
      key,
      label,
      seats,
      fixed: false,
      placement:
        partKeys.length === 0
          ? null
          : { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 },
      partKeys,
    });
    await asApp(async (tx) =>
      saveLayout(tx, enabledTableRemovals(ALL_MODULES), await defaultLayout(tx, zoneId), {
        revision: 0,
        tables: [
          entry("c3", "Counter 3", 2),
          entry("c4", "Counter 4", 6),
          entry("c5", "Counter 5", 4),
          entry("long", "Long table", 10, ["c3", "c4", "c5"]),
        ],
      }),
    );
    const labels = async (options?: { includeDisabled: boolean }) =>
      (await asApp((tx) => listTables(tx, new Date(), options))).map((table) => table.label);
    expect(await labels()).toEqual(["Counter 3", "Counter 4", "Counter 5"]);
    await asApp((tx) =>
      tx.update(diningTables).set({ todaySeats: 6 }).where(eq(diningTables.label, "Counter 4")),
    );
    expect(await asApp((tx) => listTables(tx, new Date()))).toMatchObject([
      {},
      { zone: "Counter", seats: 6 },
      {},
    ]);
    expect(await labels({ includeDisabled: true })).toEqual([
      "Counter 3",
      "Counter 4",
      "Counter 5",
    ]);
  });
});

describe("zone CRUD", () => {
  it("lists active zones by name and moves a renamed zone into place", async () => {
    await setupVenue();
    await asApp((tx) => createZone(tx, { name: "Room 10" }));
    const { id } = await asApp((tx) => createZone(tx, { name: "Room 2" }));
    expect((await asApp((tx) => listZones(tx))).map((z) => z.name)).toEqual(["Room 2", "Room 10"]);
    await asApp((tx) => updateZone(tx, id, { name: "Upstairs" }));
    expect((await asApp((tx) => listZones(tx))).map((z) => z.name)).toEqual([
      "Room 10",
      "Upstairs",
    ]);
    await asApp(async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${id}`),
    );
    // Inactive hidden.
    expect((await asApp((tx) => listZones(tx))).map((z) => z.name)).toEqual(["Room 10"]);
  });

  it("listZones returns exactly the FloorZone shape (id/name/active — no createdAt)", async () => {
    await setupVenue();
    const { id } = await asApp((tx) => createZone(tx, { name: "Dining room" }));
    const [z] = await asApp((tx) => listZones(tx));
    expect(z).toEqual({ id, name: "Dining room", active: true });
  });

  it("hides deleted zones even when management requests inactive entries", async () => {
    await setupVenue();
    const { id } = await asApp((tx) => createZone(tx, { name: "Closed room" }));
    await asApp(async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${id}`),
    );
    expect(await asApp((tx) => listZones(tx))).toEqual([]);
    expect(await asApp((tx) => listZones(tx, { includeInactive: true }))).toEqual([]);
    expect(await db.select().from(floorZones).where(eq(floorZones.id, id))).toContainEqual(
      expect.objectContaining({ id, name: "Closed room", active: false }),
    );
  });

  it("createZone stores the name without a position", async () => {
    await setupVenue();
    const { id } = await asApp((tx) => createZone(tx, { name: "Solo" }));
    const [z] = await db.select().from(floorZones).where(eq(floorZones.id, id));
    expect(z).toMatchObject({ name: "Solo" });
    expect(z).not.toHaveProperty("displayOrder");
  });

  it("rejects a duplicate name (zone.name_taken) and an unknown id (zone.not_found)", async () => {
    await setupVenue();
    await asApp((tx) => createZone(tx, { name: "Dining room" }));
    await expect(asApp((tx) => createZone(tx, { name: "Dining room" }))).rejects.toMatchObject({
      code: "zone.name_taken",
      params: { name: "Dining room" },
    });
    const missing = randomUUID();
    await expect(asApp((tx) => updateZone(tx, missing, { name: "X" }))).rejects.toMatchObject({
      code: "zone.not_found",
      params: { zoneId: missing },
    });
  });

  it("createZone keeps a primary-key clash as an internal database error", async () => {
    await setupVenue();
    const existing = await asApp((tx) => createZone(tx, { name: "Terrace" }));
    const generateId = vi
      .spyOn(floorZones.id as unknown as { defaultFn: () => string }, "defaultFn")
      .mockReturnValue(existing.id);
    try {
      await expect(asApp((tx) => createZone(tx, { name: "Garden" }))).rejects.toMatchObject({
        errcode: 1555,
        message: "UNIQUE constraint failed: floor_zones.id",
      });
    } finally {
      generateId.mockRestore();
    }
    expect(await asApp((tx) => listZones(tx))).toEqual([
      { id: existing.id, name: "Terrace", active: true },
    ]);
  });

  it("updateZone does not translate a primary-key clash from another write in its trigger", async () => {
    await setupVenue();
    const existing = await asApp((tx) => createZone(tx, { name: "Terrace" }));
    await db.execute(sql`create trigger test_zone_key_clash before update on floor_zones
      when new.name = 'Trigger collision'
      begin
        insert into floor_zones (order_start, id, name, department_id, created_at)
        values ('table', old.id, 'Another zone', old.department_id, old.created_at);
      end`);
    try {
      await expect(
        asApp((tx) => updateZone(tx, existing.id, { name: "Trigger collision" })),
      ).rejects.toMatchObject({
        errcode: 1555,
        message: "UNIQUE constraint failed: floor_zones.id",
      });
    } finally {
      await db.execute(sql`drop trigger test_zone_key_clash`);
    }
    expect(await asApp((tx) => listZones(tx))).toEqual([
      { id: existing.id, name: "Terrace", active: true },
    ]);
  });

  it("updateZone sorts the renamed zone by name even when sent a position", async () => {
    await setupVenue();
    const { id } = await asApp((tx) => createZone(tx, { name: "Terrace" }));
    const room = await asApp((tx) => createZone(tx, { name: "Room" }));
    const patch = { name: "Patio", displayOrder: 4 };
    await asApp((tx) => updateZone(tx, id, patch));
    expect(await asApp((tx) => listZones(tx))).toEqual([
      { id, name: "Patio", active: true },
      { id: room.id, name: "Room", active: true },
    ]);
  });

  it("updateZone surfaces a name collision as zone.name_taken", async () => {
    await setupVenue();
    await asApp((tx) => createZone(tx, { name: "A" }));
    const { id } = await asApp((tx) => createZone(tx, { name: "B" }));
    await expect(asApp((tx) => updateZone(tx, id, { name: "A" }))).rejects.toMatchObject({
      code: "zone.name_taken",
      params: { name: "A" },
    });
  });

  it("updateZone refuses to restore or reorder a deleted zone", async () => {
    await setupVenue();
    const { id } = await asApp((tx) => createZone(tx, { name: "Patio" }));
    await asApp(async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${id}`),
    );
    expect(await asApp((tx) => listZones(tx))).toEqual([]);
    const before = await db.select().from(floorZones).where(eq(floorZones.id, id));
    await expect(
      asApp((tx) =>
        updateZone(tx, id, { active: true, displayOrder: 9 } as unknown as Parameters<
          typeof updateZone
        >[2]),
      ),
    ).rejects.toMatchObject({ code: "zone.not_found" });
    expect(await db.select().from(floorZones).where(eq(floorZones.id, id))).toEqual(before);
    expect(await asApp((tx) => listZones(tx))).toEqual([]);
  });

  it("deactivating a zone takes its tables out of service", async () => {
    await setupVenue();
    const { id: zoneId } = await asApp((tx) => createZone(tx, { name: "Terrace" }));
    const { id: tableId } = await asApp((tx) => createTable(tx, { label: "T8", zoneId }));

    await asApp(async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${zoneId}`),
    );

    expect(
      (
        await db
          .select({ active: floorZones.active })
          .from(floorZones)
          .where(eq(floorZones.id, zoneId))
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
  });

  it("service zone creation rethrows a non-unique insert refusal raw", async () => {
    await setupVenue();
    await db.execute(sql`create trigger refuse_zone_insert before insert on floor_zones
      begin select raise(abort, 'zone insert refused'); end`);
    try {
      const err = await asApp((tx) => createZone(tx, { name: "Big" })).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(AppError);
      expect(String(err)).toMatch(/zone insert refused/);
    } finally {
      await db.execute(sql`drop trigger refuse_zone_insert`);
    }
  });

  it("updateZone rethrows a NON-unique DB error raw, not as zone.name_taken", async () => {
    await setupVenue();
    const { id } = await asApp((tx) => createZone(tx, { name: "Terrace" }));
    await db.execute(sql`
      create trigger floor_zones_refuse_update before update on floor_zones
      begin select raise(abort, 'zone update refused'); end`);
    try {
      const err = await asApp((tx) => updateZone(tx, id, { name: "Patio" })).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(AppError);
      expect(String(err)).toMatch(/zone update refused/);
    } finally {
      await db.execute(sql`drop trigger floor_zones_refuse_update`);
    }
  });
});

// Products offered in the table's zone, and a kitchen station they route to, for the
// tab → fire → bump → serve path.
async function setupTabVenue(): Promise<{
  cfg: OriginConfig;
  coffeeId: string;
  waterId: string;
  tableId: string;
  offers: ZoneOffers;
}> {
  await seedVenue(db, {
    name: "Main bar",
    invoiceLocales: [LOCALE],
  });
  await seedLegacySellingUnits(db);
  await seedKitchenStation(db, { name: "Kitchen" });
  const nodeId = await seedNode(db);
  const cfg: OriginConfig = {
    origin: jobOrigin("dashboard"),
    nodeId: brandNodeId(nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const { coffeeId, waterId, tableId, offers } = await withTransaction(db, async (tx) => {
    const cat = await createMenu(tx, { name: "Menu" });
    const drinks = await createCategory(tx, { name: "Drinks" });
    const coffee = await createProduct(tx, {
      categoryId: drinks.id,
      name: "Coffee",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    const water = await createProduct(tx, {
      categoryId: drinks.id,
      name: "Water",
      pricingUnit: "each",
      unitPrice: "2.00",
    });
    await assignMenuToVenue(tx, cat.id);
    const offers = await offerProducts(tx, { zone: "tables" });
    const table = await createTable(tx, { label: "T1", zoneId: offers.zoneId });
    return { coffeeId: coffee.id, waterId: water.id, tableId: table.id, offers };
  });
  return { cfg, coffeeId, waterId, tableId, offers };
}

describe("listTablesWithState — readyToServe (N listos)", () => {
  it("counts the tab's ready-not-served lines, distinct from pendingToServe", async () => {
    const { cfg, coffeeId, waterId, tableId, offers } = await setupTabVenue();

    const { tabId } = await asApp((tx) =>
      openPartyTab(tx, cfg, {
        tableId,
        lines: offers.toOfferLines([
          { productId: coffeeId, quantity: "1" },
          { productId: waterId, quantity: "1" },
        ]),
      }),
    );
    const lines = await asApp((tx) =>
      tx
        .select({
          id: workingOrderLines.id,
          productId: workingOrderLines.productId,
          courseId: workingOrderLines.courseId,
          parentLineId: workingOrderLines.parentLineId,
          note: workingOrderLines.note,
          quantity: workingOrderLines.quantity,
        })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, tabId))
        .orderBy(workingOrderLines.lineNo),
    );
    await asApp((tx) => fireLines(tx, cfg, tabId, lines));

    let row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 0, pendingToServe: 2 });

    const [item] = await asApp((tx) =>
      tx
        .select({ id: ticketItems.id })
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, lines[0]!.id)),
    );
    await asApp((tx) => advanceTicketItem(tx, item!.id, "preparing"));
    await asApp((tx) => advanceTicketItem(tx, item!.id, "ready"));

    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 1, pendingToServe: 2 });

    await asApp((tx) => serveLine(tx, cfg, tabId, 1));
    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 0, pendingToServe: 1 });
  });
});

describe("listTablesWithState — no dispatch state", () => {
  it("reports ready food without a dispatch field and keeps service and Undo counts", async () => {
    const { cfg, coffeeId, waterId, tableId, offers } = await setupTabVenue();

    const { tabId } = await asApp((tx) =>
      openPartyTab(tx, cfg, {
        tableId,
        lines: offers.toOfferLines([
          { productId: coffeeId, quantity: "1" },
          { productId: waterId, quantity: "1" },
        ]),
      }),
    );
    const lines = await asApp((tx) =>
      tx
        .select({
          id: workingOrderLines.id,
          productId: workingOrderLines.productId,
          courseId: workingOrderLines.courseId,
          parentLineId: workingOrderLines.parentLineId,
          note: workingOrderLines.note,
          quantity: workingOrderLines.quantity,
        })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, tabId))
        .orderBy(workingOrderLines.lineNo),
    );
    await asApp((tx) => fireLines(tx, cfg, tabId, lines));

    let row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 0, pendingToServe: 2 });
    expect(row).not.toHaveProperty("enRoute");

    const items = await asApp((tx) =>
      tx
        .select({ id: ticketItems.id, lineId: ticketItems.workingOrderLineId })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, tabId)),
    );
    for (const item of items) {
      await asApp((tx) => advanceTicketItem(tx, item.id, "preparing"));
      await asApp((tx) => advanceTicketItem(tx, item.id, "ready"));
    }
    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 2, pendingToServe: 2 });
    expect(row).not.toHaveProperty("enRoute");

    const ready = row;
    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toEqual(ready);
    expect(row).toMatchObject({ readyToServe: 2, pendingToServe: 2 });
    expect(row).not.toHaveProperty("enRoute");

    await asApp((tx) => serveLine(tx, cfg, tabId, 1));
    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 1, pendingToServe: 1 });
    expect(row).not.toHaveProperty("enRoute");

    await asApp((tx) => unserveLine(tx, cfg, tabId, 1));
    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row).toMatchObject({ readyToServe: 2, pendingToServe: 2 });
    expect(row).not.toHaveProperty("enRoute");
  });
});

// The worst age band across the open tab's unserved lines, each against its own station's thresholds.
describe("listTablesWithState — timingBand (KDS order-timing alerts)", () => {
  it("bands a line by its station thresholds and clears it once served", async () => {
    const { cfg, coffeeId, waterId, tableId, offers } = await setupTabVenue();

    const { tabId } = await asApp((tx) =>
      openPartyTab(tx, cfg, {
        tableId,
        lines: offers.toOfferLines([
          { productId: coffeeId, quantity: "1" },
          { productId: waterId, quantity: "1" },
        ]),
      }),
    );
    const lines = await asApp((tx) =>
      tx
        .select({
          id: workingOrderLines.id,
          productId: workingOrderLines.productId,
          courseId: workingOrderLines.courseId,
          parentLineId: workingOrderLines.parentLineId,
          note: workingOrderLines.note,
          quantity: workingOrderLines.quantity,
        })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, tabId))
        .orderBy(workingOrderLines.lineNo),
    );
    await asApp((tx) => fireLines(tx, cfg, tabId, lines));

    // Between the seeded station's overdue (10) and forgotten (15) thresholds.
    await asApp((tx) =>
      tx.execute(sql`update ticket_items set queued_at = ${minutesAgo(12)}
                     where working_order_line_id = ${lines[0]!.id}`),
    );

    let row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row.timingBand).toBe("overdue");

    await asApp((tx) => serveLine(tx, cfg, tabId, 1));
    row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row.timingBand).toBe("fresh");
  });

  it("worst-line-wins: a forgotten line outranks a fresh one on the same table", async () => {
    const { cfg, coffeeId, waterId, tableId, offers } = await setupTabVenue();

    const { tabId } = await asApp((tx) =>
      openPartyTab(tx, cfg, {
        tableId,
        lines: offers.toOfferLines([
          { productId: coffeeId, quantity: "1" },
          { productId: waterId, quantity: "1" },
        ]),
      }),
    );
    const lines = await asApp((tx) =>
      tx
        .select({
          id: workingOrderLines.id,
          productId: workingOrderLines.productId,
          courseId: workingOrderLines.courseId,
          parentLineId: workingOrderLines.parentLineId,
          note: workingOrderLines.note,
          quantity: workingOrderLines.quantity,
        })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, tabId))
        .orderBy(workingOrderLines.lineNo),
    );
    await asApp((tx) => fireLines(tx, cfg, tabId, lines));

    // Past the seeded station's forgotten threshold (15).
    await asApp((tx) =>
      tx.execute(sql`update ticket_items set queued_at = ${minutesAgo(16)}
                     where working_order_line_id = ${lines[0]!.id}`),
    );

    const row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row.timingBand).toBe("forgotten");
  });

  it("a free table (no open tab) reports fresh", async () => {
    const { tableId } = await setupTabVenue();
    const row = (await asApp((tx) => listTablesWithState(tx))).find((t) => t.id === tableId)!;
    expect(row.timingBand).toBe("fresh");
  });
});

it("renames a zone onto a deleted name while retaining the deleted row", async () => {
  await setupVenue();
  const target = await asApp((tx) => createZone(tx, { name: "Terrace" }));
  const source = await asApp((tx) => createZone(tx, { name: "Dining" }));
  await asApp(async (tx) =>
    tx.execute(sql`update floor_zones set active = false where id = ${target.id}`),
  );
  await asApp((tx) => updateZone(tx, source.id, { name: "Terrace" }));
  expect(source.id).not.toBe(target.id);
  expect(await db.select().from(floorZones).where(eq(floorZones.id, target.id))).toContainEqual(
    expect.objectContaining({ id: target.id, name: "Terrace", active: false }),
  );
  expect(await asApp((tx) => listZones(tx, { includeInactive: true }))).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: source.id, name: "Terrace", active: true }),
    ]),
  );
  await asApp((tx) => updateZone(tx, source.id, { name: "Dining" }));
});

it("refuses zone removal while an open party occupies a table there", async () => {
  await setupVenue();
  const { id: zoneId } = await asApp((tx) => createZone(tx, { name: "Terrace" }));
  const { id: tableId } = await asApp((tx) => createTable(tx, { label: "T9", zoneId }));
  await asApp(async (tx) => {
    const [party] = await tx
      .insert(parties)
      .values({ openedBy: await seedPerson(tx, { displayName: randomUUID() }) })
      .returning({ id: parties.id });
    await tx.insert(partyTables).values({ partyId: party!.id, tableId });
  });

  await expect(
    asApp((tx) => deleteZone(tx, floorDeletionFor([]), zoneId, new Date("2026-10-11T12:00:00Z"))),
  ).rejects.toMatchObject({
    code: "zone.table_in_use",
    params: { zoneId, tableId, tableName: "T9" },
  });
  expect(
    (
      await db
        .select({ active: floorZones.active })
        .from(floorZones)
        .where(eq(floorZones.id, zoneId))
    )[0],
  ).toEqual({ active: true });
});

it("allows removing a zone with a closed party while another zone has an open party", async () => {
  await setupVenue();
  const { id: removedZone } = await asApp((tx) => createZone(tx, { name: "Dining" }));
  const { id: otherZone } = await asApp((tx) => createZone(tx, { name: "Bar" }));
  const { id: removedTable } = await asApp((tx) =>
    createTable(tx, { label: "D1", zoneId: removedZone }),
  );
  const { id: otherTable } = await asApp((tx) =>
    createTable(tx, { label: "B1", zoneId: otherZone }),
  );
  await asApp(async (tx) => {
    const [closed] = await tx
      .insert(parties)
      .values({
        openedBy: await seedPerson(tx, { displayName: randomUUID() }),
        state: "closed",
        closedAt: new Date().toISOString(),
      })
      .returning({ id: parties.id });
    const [open] = await tx
      .insert(parties)
      .values({ openedBy: await seedPerson(tx, { displayName: randomUUID() }) })
      .returning({ id: parties.id });
    await tx.insert(partyTables).values([
      { partyId: closed!.id, tableId: removedTable },
      { partyId: open!.id, tableId: otherTable },
    ]);
    await closePartyTables(tx, closed!.id);
  });

  await expect(
    asApp((tx) =>
      deleteZone(tx, floorDeletionFor([]), removedZone, new Date("2026-10-11T12:00:00Z")),
    ),
  ).resolves.toMatchObject({ target: { id: removedZone, name: "Dining" }, refusals: [], ends: [] });
  expect(
    (
      await db
        .select({ active: floorZones.active })
        .from(floorZones)
        .where(eq(floorZones.id, otherZone))
    )[0],
  ).toEqual({ active: true });
  expect(
    (
      await db
        .select({
          id: diningTables.id,
          inService: tableInService(diningTables.id).mapWith(Boolean),
        })
        .from(diningTables)
        .where(eq(diningTables.id, otherTable))
    )[0],
  ).toEqual({ id: otherTable, inService: true });
});
