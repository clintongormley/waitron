import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { writeMerge } from "./floor-today-merges.js";
import { seedZone } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { and, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { BOOKINGS_TABLE_REMOVAL, bookings, bookingTables } from "@waitron/bookings";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  diningTables,
  floorPlans,
  floorPlanTables,
  floorResetTables,
  tableMerges,
  partyTables,
  ticketItems,
  withTransaction,
  workingOrders,
  type Transaction,
  floorZones,
  todayColumns,
  todaySet,
  workingOrderLines,
} from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { readLayout, saveLayout } from "./floor-plan.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { catchUpZone, resetZone } from "./floor-today-store.js";
import { placeSpareToday } from "./floor-today-edits.js";
import { splitOff } from "./floor-today-split-group.js";
import { finishTable, leaveTables } from "./testing/party-close-fixture.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { removeLiveTables, tablesTied } from "./table-removal.js";
import {
  billRow,
  commandFor,
  counterOrder,
  inTx,
  join,
  OPERATOR,
  partyRow,
  pay,
  seat,
  setupPartyVenue,
  tableRow,
  type PartyVenue,
} from "./testing/party-venue.js";
import { giveKeptSize, plannedZone as plannedSavedZone } from "./testing/floor-today-venue.js";
import { handOverOrder } from "./working-order-counter.js";
import "./errors.js";

let v: PartyVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});

const NOW = new Date("2026-10-10T12:00:00Z");
const NONE: readonly TableRemoval[] = [];

/** A fresh table-service zone, so one case's master and today's plan never meet another's. */
async function zone(): Promise<string> {
  const id = randomUUID();
  await inTx(v, async (tx) => {
    const [tables] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, v.tables.zoneId));
    await seedZone(tx, { id, name: `Zone ${id.slice(0, 8)}` });
    await tx
      .update(floorZones)
      .set({ departmentId: tables!.departmentId })
      .where(eq(floorZones.id, id));
    await tx.update(floorZones).set({ orderStart: "table" }).where(eq(floorZones.id, id));
  });
  return id;
}

/** A zone of fresh tables, each followed by a master table of its own name; reset once. */
async function plannedZone(...labels: string[]): Promise<{ zoneId: string; ids: string[] }> {
  const zoneId = await zone();
  const ids: string[] = [];
  for (const label of labels) ids.push(await v.table(label, zoneId));
  await inTx(v, async (tx) => {
    await tx.insert(floorPlans).values({
      zoneId,
      setId: (await defaultLayout(tx, zoneId)).setId,
      savedAt: NOW.toISOString(),
    });
    for (const [i, label] of labels.entries()) {
      const [row] = await tx
        .insert(floorPlanTables)
        .values({ zoneId, label, fixed: false })
        .returning({ id: floorPlanTables.id });
      await tx
        .update(diningTables)
        .set({ planTableId: row!.id })
        .where(eq(diningTables.id, ids[i]!));
    }
  });
  await reset(zoneId);
  return { zoneId, ids };
}

async function deleteFromMaster(tableId: string): Promise<void> {
  await inTx(v, async (tx) => {
    const [table] = await tx
      .select({ planTableId: diningTables.planTableId })
      .from(diningTables)
      .where(eq(diningTables.id, tableId));
    const masterId = table!.planTableId!;
    await tx
      .update(diningTables)
      .set({ planTableId: null })
      .where(eq(diningTables.planTableId, masterId));
    await tx
      .update(floorResetTables)
      .set({ planTableId: null })
      .where(eq(floorResetTables.planTableId, masterId));
    await tx.delete(floorPlanTables).where(eq(floorPlanTables.id, masterId));
  });
}

async function renameInMaster(tableId: string, label: string): Promise<void> {
  const { planTableId } = await tableRow(v, tableId);
  await inTx(v, (tx) =>
    tx.update(floorPlanTables).set({ label }).where(eq(floorPlanTables.id, planTableId!)),
  );
}

async function pendingOf(zoneId: string) {
  return inTx(v, (tx) =>
    tx
      .select()
      .from(floorResetTables)
      .where(and(eq(floorResetTables.zoneId, zoneId), eq(floorResetTables.pending, true)))
      .orderBy(floorResetTables.id),
  );
}

async function tableExists(tableId: string): Promise<boolean> {
  const rows = await inTx(v, (tx) =>
    tx.select({ id: diningTables.id }).from(diningTables).where(eq(diningTables.id, tableId)),
  );
  return rows.length > 0;
}

async function resetRowOf(tableId: string) {
  const [row] = await inTx(v, (tx) =>
    tx.select().from(floorResetTables).where(eq(floorResetTables.tableId, tableId)),
  );
  return row;
}

async function todayRow(tableId: string) {
  const [row] = await inTx(v, (tx) =>
    tx
      .select(todayColumns)
      .from(diningTables)
      .where(and(eq(diningTables.onFloor, true), eq(diningTables.id, tableId))),
  );
  return row;
}

async function finish(partyId: string): Promise<void> {
  const sent = await commandFor(v, partyId);
  await inTx(v, (tx) => finishTable(tx, { partyId, ...sent }));
}

/** A counter order of `dish` delivered to `tableId`, left open. */
async function delivery(tableId: string, dish = "Paella"): Promise<string> {
  const id = await counterOrder(v, dish);
  await inTx(v, (tx) =>
    tx.update(workingOrders).set({ deliveryTableId: tableId }).where(eq(workingOrders.id, id)),
  );
  return id;
}

/** Its items were all made on the spot, so no food is on its way. */
async function madeHereOnly(orderId: string): Promise<void> {
  await inTx(v, (tx) =>
    tx
      .update(ticketItems)
      .set({ madeHere: true })
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          sql`(select id from working_order_lines where working_order_id = ${orderId})`,
        ),
      ),
  );
}

async function kitchenItemsOf(orderId: string): Promise<number> {
  const rows = await inTx(v, (tx) =>
    tx
      .select({ id: ticketItems.id })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(and(eq(workingOrderLines.workingOrderId, orderId), eq(ticketItems.madeHere, false))),
  );
  return rows.length;
}

/** A closed party's row naming the table, as parties closed before slice 1 kept them. */
async function strayPartyRow(partyId: string, tableId: string): Promise<void> {
  const at = NOW.toISOString();
  await inTx(v, (tx) =>
    tx.insert(partyTables).values({ partyId, tableId, joinedAt: at, leftAt: at }),
  );
}

const reset = (zoneId: string, removals: readonly TableRemoval[] = NONE) =>
  inTx(v, (tx) => resetZone(tx, removals, zoneId, NOW, "due"));
const catchUp = (zoneId: string, removals: readonly TableRemoval[] = NONE) =>
  inTx(v, (tx) => catchUpZone(tx, removals, zoneId, NOW));

/** Whether `removeLiveTables` removed the one table it was given. */
async function removeLiveTable(
  tx: Transaction,
  removals: readonly TableRemoval[],
  tableId: string,
): Promise<boolean> {
  return !(await removeLiveTables(tx, removals, [tableId], NOW)).has(tableId);
}

describe("removing a live table the master no longer has", () => {
  it("removes a free table the master lost, keeping its name on the history", async () => {
    const {
      zoneId,
      ids: [t4],
    } = await plannedZone("T4");
    const { partyId } = await seat(v, t4!);
    await finish(partyId);
    const collected = await delivery(t4!);
    await pay(v, collected, "20.00");
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, collected));
    const uncollected = await delivery(t4!, "Water");
    await pay(v, uncollected, "2.00");
    await madeHereOnly(uncollected);
    expect(await kitchenItemsOf(uncollected)).toBe(0);
    await deleteFromMaster(t4!);

    await reset(zoneId);

    expect(await tableExists(t4!)).toBe(false);
    expect(await resetRowOf(t4!)).toBeUndefined();
    expect(await todayRow(t4!)).toBeUndefined();
    expect(await billRow(v, collected)).toMatchObject({
      deliveryTableId: null,
      deliveryTableLabel: "T4",
    });
    expect(await billRow(v, uncollected)).toMatchObject({
      status: "settled",
      collectedAt: null,
      deliveryTableId: null,
      deliveryTableLabel: "T4",
    });
    expect((await partyRow(v, partyId)).tableNames).toEqual(["T4"]);
  });

  it("a reset hides a removed merged table while an unpaid delivery still names it", async () => {
    const {
      zoneId,
      ids: [first, second],
    } = await plannedZone("Hidden merge 1", "Hidden merge 2");
    await inTx(v, async (tx) => {
      for (const [tableId, x] of [
        [first!, 0],
        [second!, 20],
      ] as const)
        await tx
          .update(diningTables)
          .set(todaySet({ x, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 }))
          .where(eq(diningTables.id, tableId));
      await writeMerge(tx, {
        movingId: second!,
        targetId: first!,
        side: "right",
        seats: 8,
        free: true,
      });
    });
    await delivery(first!, "Water");
    await deleteFromMaster(first!);

    await reset(zoneId);

    expect(await todayRow(first!)).toBeUndefined();
    expect(await tableRow(v, first!)).toMatchObject({
      id: first,
      mergeId: null,
      mergeBeforeX: null,
      mergeBeforeY: null,
      mergeBeforeRotation: null,
    });
    expect(await tableRow(v, second!)).toMatchObject({ id: second, mergeId: null });
    expect(
      await inTx(v, (tx) => tx.select().from(tableMerges).where(eq(tableMerges.zoneId, zoneId))),
    ).toEqual([]);
    expect(await resetRowOf(first!)).toMatchObject({ remove: true, pending: true });
  });

  it("frees the name for a table created in the same catch-up", async () => {
    const {
      zoneId,
      ids: [t1, t2],
    } = await plannedZone("Free 1", "Free 2");
    await deleteFromMaster(t1!);
    await renameInMaster(t2!, "Free 1");

    await reset(zoneId);

    expect(await tableExists(t1!)).toBe(false);
    expect((await tableRow(v, t2!)).label).toBe("Free 1");
  });

  it.each([
    ["a party that moved away and is still open"],
    ["an unpaid order to it"],
    ["food still on its way to it"],
  ])("keeps a table tied by %s, and removes it once free", async (tie) => {
    const {
      zoneId,
      ids: [t1, t2],
    } = await plannedZone(`Tie 1 ${tie}`, `Tie 2 ${tie}`);
    let foodOrder: string | undefined;
    let free: () => Promise<void>;
    if (tie.startsWith("a party")) {
      const { partyId } = await seat(v, t1!);
      await join(v, partyId, t2!);
      await inTx(v, (tx) => leaveTables(tx, [t1!]));
      free = () => finish(partyId);
    } else if (tie.startsWith("an unpaid")) {
      const order = await delivery(t1!, "Water");
      free = async () => {
        await pay(v, order, "2.00");
        await madeHereOnly(order);
      };
    } else {
      await inTx(v, (tx) => placeSpareToday(tx, t1!, { x: 0, y: 0 }));
      const order = await delivery(t1!);
      foodOrder = order;
      await pay(v, order, "20.00");
      expect(await kitchenItemsOf(order)).toBeGreaterThan(0);
      free = () => inTx(v, (tx) => handOverOrder(tx, v.cfg, order));
    }
    const before = await todayRow(t1!);
    await deleteFromMaster(t1!);

    await reset(zoneId);

    expect(await tableRow(v, t1!)).toMatchObject({ id: t1! });
    expect(await todayRow(t1!)).toEqual(foodOrder === undefined ? undefined : before);
    if (foodOrder !== undefined)
      expect(await billRow(v, foodOrder)).toMatchObject({ deliveryTableId: t1 });
    expect(await resetRowOf(t1!)).toMatchObject({ remove: true, pending: true });

    await free();
    await catchUp(zoneId);

    expect(await tableExists(t1!)).toBe(false);
  });

  it("asks each module to let go", async () => {
    const {
      zoneId,
      ids: [t1],
    } = await plannedZone("Let go 1");
    await deleteFromMaster(t1!);
    const released: string[] = [];
    const bookings: TableRemoval = {
      refuse: () => Promise.resolve(new Map()),
      release: (_tx, tableId, label) => {
        released.push(`${tableId}:${label}`);
        return Promise.resolve();
      },
    };

    await reset(zoneId, [bookings]);

    expect(released).toEqual([`${t1}:Let go 1`]);
    expect(await tableExists(t1!)).toBe(false);
  });

  it("leaves a table something unknown still names, hidden and pending, without failing", async () => {
    const {
      zoneId,
      ids: [t1],
    } = await plannedZone("Stray 1");
    const { partyId } = await seat(v, t1!);
    await finish(partyId);
    await strayPartyRow(partyId, t1!);
    await deleteFromMaster(t1!);

    await reset(zoneId);

    expect(await tableRow(v, t1!)).toMatchObject({ id: t1! });
    expect(await todayRow(t1!)).toBeUndefined();
    const kept = await resetRowOf(t1!);
    expect(kept).toMatchObject({ remove: true, pending: true });

    await catchUp(zoneId);

    expect(await resetRowOf(t1!)).toEqual(kept);
    expect(await tableExists(t1!)).toBe(true);

    await inTx(v, (tx) => tx.delete(partyTables).where(eq(partyTables.tableId, t1!)));
    await catchUp(zoneId);

    expect(await tableExists(t1!)).toBe(false);
    expect(await resetRowOf(t1!)).toBeUndefined();
  });
});

describe("what a removed table's delete waits on", () => {
  const LETS_GO: Record<string, string> = {
    "booking_tables.table_id":
      "BOOKINGS_TABLE_REMOVAL.release, passed when bookings has been installed",
    "floor_reset_tables.table_id": "removeLiveTables deletes it",
    "guest_table_orders.table_id": "cascades when the table is removed after the wait ends",
    "party_tables.table_id": "closePartyTables when the party closes; an open party ties the table",
    "working_orders.delivery_table_id": "releaseDeliveries",
  };

  /**
   * Weaker than its name: it reads declared foreign keys only, so an id kept in a column with no
   * key, in JSON or in text is not seen, and neither is a key a set outside the manifest adds; and
   * it never checks that the step named runs, or does what its string says.
   */
  it("names, for every column pointing at a table, what lets go of it", async () => {
    const rows = await inTx(
      v,
      async (tx) =>
        await tx.all<{ name: string; column: string; onDelete: string }>(
          sql`select m.name, p."from" as "column", p.on_delete as "onDelete" from sqlite_master m, pragma_foreign_key_list(m.name) p where m.type = 'table' and p."table" = 'dining_tables'`,
        ),
    );
    const named = Object.fromEntries(
      rows
        .map((row) => `${row.name}.${row.column}`)
        .sort()
        .map((key) => [key, LETS_GO[key] ?? "nothing lets go of it"]),
    );

    expect(named).toEqual(LETS_GO);
    expect(rows.map((row) => [row.name, row.column, row.onDelete]).sort()).toEqual([
      ["booking_tables", "table_id", "NO ACTION"],
      ["floor_reset_tables", "table_id", "NO ACTION"],
      ["guest_table_orders", "table_id", "CASCADE"],
      ["party_tables", "table_id", "NO ACTION"],
      ["working_orders", "delivery_table_id", "NO ACTION"],
    ]);
  });

  it.each(["leave", "join"] as const)(
    "removes a table whose party was combined into another (tables %s)",
    async (tables) => {
      const {
        zoneId,
        ids: [from, into],
      } = await plannedZone(`Combined from ${tables}`, `Combined into ${tables}`);
      const anna = await seat(v, from!);
      const lewis = await seat(v, into!);
      await inTx(v, (tx) =>
        combineParties(tx, v.cfg, {
          from: anna.partyId,
          into: lewis.partyId,
          tables,
          operatorId: OPERATOR,
        }),
      );
      await finish(lewis.partyId);
      await deleteFromMaster(from!);

      await reset(zoneId);

      expect(await tableExists(from!)).toBe(false);
      expect(await resetRowOf(from!)).toBeUndefined();
      await catchUp(zoneId);
      expect(await pendingOf(zoneId)).toEqual([]);
    },
  );

  it("keeps a seated booking’s table until completion, then remembers the name on each booking", async () => {
    const {
      zoneId,
      ids: [t1],
    } = await plannedZone("Booked once");
    const kept = [
      ["completed", "2026-10-10"],
      ["no_show", "2026-10-10"],
      ["cancelled", "2026-10-12"],
      ["seated", "2026-10-10"],
      ["booked", "2026-10-09"],
    ] as const;
    const ids = await inTx(v, async (tx) => {
      const out: string[] = [];
      for (const [status, bookingDate] of kept) {
        const id = await seedBooking(tx, {
          tableId: t1!,
          ...(await bookingSlot(tx, bookingDate, "20:00")),
          partySize: 2,
          contactName: "Ann",
          createdBy: await seedPerson(tx, {
            id: "table-removal-creator",
            displayName: "Booking creator",
          }),
          status,
        });
        out.push(id);
      }
      return out;
    });
    await deleteFromMaster(t1!);

    await reset(zoneId, [BOOKINGS_TABLE_REMOVAL]);

    expect(await tableExists(t1!)).toBe(true);
    await inTx(v, (tx) =>
      tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, ids[3]!)),
    );
    await catchUp(zoneId, [BOOKINGS_TABLE_REMOVAL]);
    expect(await tableExists(t1!)).toBe(false);
    expect(await resetRowOf(t1!)).toBeUndefined();
    const after = await inTx(v, (tx) =>
      tx
        .select({
          id: bookingTables.bookingId,
          tableId: bookingTables.tableId,
          tableLabel: bookingTables.tableLabel,
        })
        .from(bookingTables)
        .where(inArray(bookingTables.bookingId, ids)),
    );
    expect(after).toHaveLength(kept.length);
    for (const row of after)
      expect(row).toMatchObject({ tableId: null, tableLabel: "Booked once" });
    await catchUp(zoneId, [BOOKINGS_TABLE_REMOVAL]);
    expect(await pendingOf(zoneId)).toEqual([]);
  });
});

describe("removing a table of a joined table split today", () => {
  /** Long table (10 seats, 6 × 2 at 10, 20) made of Counter 3 (2 × 2 kept), 4 (2 × 2 kept) and 5 (no kept size), Counter 5 split off it. */
  async function longTableSplit() {
    const zone = await plannedSavedZone(
      v,
      [
        { key: "c3", label: "Counter 3", seats: 2, place: null },
        { key: "c4", label: "Counter 4", seats: 6, place: null },
        { key: "c5", label: "Counter 5", seats: 4, place: null },
        {
          key: "long",
          label: "Long table",
          seats: 10,
          place: { x: 10, y: 20, width: 6, height: 2 },
          partKeys: ["c3", "c4", "c5"],
        },
      ],
      NOW,
    );
    await giveKeptSize(v, zone.master.c3!, { width: 2, height: 2 });
    await giveKeptSize(v, zone.master.c4!, { width: 2, height: 2 });
    await inTx(v, (tx) =>
      splitOff(tx, v.cfg, NONE, NOW, {
        tableId: zone.table.c3!,
        partIds: [zone.table.c5!],
        seats: 6,
        expectedParties: [],
      }),
    );
    return zone;
  }

  /** Saves the zone's plan again without master table `masterId`, and without it as a part. */
  async function saveWithout(zoneId: string, masterId: string): Promise<void> {
    const plan = await inTx(v, async (tx) => readLayout(tx, await defaultLayout(tx, zoneId)));
    const tables = plan.tables
      .filter((table) => table.id !== masterId)
      .map((table) => ({
        id: table.id,
        key: table.id,
        label: table.label,
        seats: table.seats,
        fixed: table.fixed,
        placement: table.placement,
        partKeys: table.partIds.filter((id) => id !== masterId),
      }));
    await inTx(v, async (tx) =>
      saveLayout(
        tx,
        NONE,
        await defaultLayout(tx, zoneId),
        { revision: plan.revision, tables },
        NOW,
      ),
    );
  }

  it("removing a saved group leaves its real tables available", async () => {
    const { zoneId, table, master } = await longTableSplit();
    await saveWithout(zoneId, master.long!);

    await reset(zoneId);

    for (const id of [table.c3!, table.c4!, table.c5!]) expect(await tableExists(id)).toBe(true);
  });

  it("removes an ordinary member that was split away", async () => {
    const { zoneId, table, master } = await longTableSplit();
    await saveWithout(zoneId, master.c5!);

    await reset(zoneId);

    expect(await tableExists(table.c5!)).toBe(false);
  });

  it("keeps a removed member and its reset row while something unknown still names it", async () => {
    const { zoneId, table, master } = await longTableSplit();
    const { partyId } = await seat(v, table.c5!);
    await finish(partyId);
    await strayPartyRow(partyId, table.c5!);
    await saveWithout(zoneId, master.c5!);

    await reset(zoneId);

    expect(await tableExists(table.c5!)).toBe(true);
    expect(await resetRowOf(table.c5!)).toMatchObject({ remove: true, pending: true });
  });
});

describe("a catch-up that changes nothing", () => {
  it("reads each of its checks once for all the zone's tables, and rewrites nothing", async () => {
    const {
      zoneId,
      ids: [held, booked, tied],
    } = await plannedZone("Cost held", "Cost booked", "Cost tied");
    await seat(v, held!);
    await renameInMaster(held!, "Cost held b");
    await inTx(v, async (tx) =>
      seedBooking(tx, {
        tableId: booked!,
        ...(await bookingSlot(tx, "2026-10-10", "20:00")),
        partySize: 2,
        contactName: "Ann",
        createdBy: await seedPerson(tx, {
          id: "table-removal-creator",
          displayName: "Booking creator",
        }),
        status: "booked",
      }),
    );
    await delivery(tied!, "Water");
    await deleteFromMaster(booked!);
    await deleteFromMaster(tied!);
    await reset(zoneId, [BOOKINGS_TABLE_REMOVAL]);
    const before = await pendingOf(zoneId);
    expect(before).toHaveLength(3);

    const statements = await inTx(v, async (tx) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        await catchUpZone(tx, [BOOKINGS_TABLE_REMOVAL], zoneId, NOW);
        expect(
          prepare.mock.calls.filter(([query]) =>
            /from "settings" left join "day_cutover_changes"/.test(query),
          ),
        ).toHaveLength(1);
        return prepare.mock.calls.length;
      } finally {
        prepare.mockRestore();
      }
    });

    expect(statements).toBe(10);
    expect(await pendingOf(zoneId)).toEqual(before);
    expect(await tableRow(v, tied!)).toMatchObject({ id: tied! });
    expect(await todayRow(tied!)).toBeUndefined();
  });
});

describe("a catch-up that removes two tables", () => {
  it("asks the modules once for both tables", async () => {
    const {
      zoneId,
      ids: [t1, t2],
    } = await plannedZone("Two gone 1", "Two gone 2");
    const orders = [await delivery(t1!, "Water"), await delivery(t2!, "Water")];
    await deleteFromMaster(t1!);
    await deleteFromMaster(t2!);
    await reset(zoneId, [BOOKINGS_TABLE_REMOVAL]);
    expect(await pendingOf(zoneId)).toHaveLength(2);
    for (const order of orders) {
      await pay(v, order, "2.00");
      await madeHereOnly(order);
    }

    const statements = await inTx(v, async (tx) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        await catchUpZone(tx, [BOOKINGS_TABLE_REMOVAL], zoneId, NOW);
        expect(
          prepare.mock.calls.filter(([query]) =>
            /from "settings" left join "day_cutover_changes"/.test(query),
          ),
        ).toHaveLength(2);
        return prepare.mock.calls.length;
      } finally {
        prepare.mockRestore();
      }
    });

    expect(await tableExists(t1!)).toBe(false);
    expect(await tableExists(t2!)).toBe(false);
    expect(await pendingOf(zoneId)).toEqual([]);
    expect(statements).toBe(28);
  });
});

describe("removeLiveTables", () => {
  it("gives the last table of a merge its place back", async () => {
    const {
      zoneId,
      ids: [t1, t2],
    } = await plannedZone("Merged 1", "Merged 2");
    await inTx(v, async (tx) => {
      const [merge] = await tx
        .insert(tableMerges)
        .values({ zoneId, seats: 8 })
        .returning({ id: tableMerges.id });
      await tx
        .update(diningTables)
        .set(todaySet({ x: 50, y: 50, width: 8, height: 8, shape: "rect", rotation: 0 }))
        .where(eq(diningTables.id, t2!));
      for (const tableId of [t1!, t2!]) {
        await tx
          .update(diningTables)
          .set({ mergeId: merge!.id, mergeBeforeX: 3, mergeBeforeY: 4, mergeBeforeRotation: 90 })
          .where(eq(diningTables.id, tableId));
      }
    });

    expect(await inTx(v, (tx) => removeLiveTable(tx, NONE, t1!))).toBe(true);

    expect(await tableExists(t1!)).toBe(false);
    const merges = await inTx(v, (tx) =>
      tx.select().from(tableMerges).where(eq(tableMerges.zoneId, zoneId)),
    );
    expect(merges).toEqual([]);
    expect(await todayRow(t2!)).toMatchObject({ x: 3, y: 4, rotation: 90 });
  });

  it("removes nothing when a module refuses to let go", async () => {
    const {
      ids: [t1],
    } = await plannedZone("Refused 1");
    const released: string[] = [];
    const bookings: TableRemoval = {
      refuse: (_tx, tableIds, now) => {
        released.push(`refuse ${now.toISOString()}`);
        return Promise.resolve(
          new Map(tableIds.map((tableId) => [tableId, new AppError("table.booked", { tableId })])),
        );
      },
      release: () => {
        released.push("release");
        return Promise.resolve();
      },
    };
    const order = await delivery(t1!);

    const removed = await inTx(v, (tx) => removeLiveTable(tx, [bookings], t1!));

    expect(removed).toBe(false);
    expect(released).toEqual([`refuse ${NOW.toISOString()}`]);
    expect(await tableExists(t1!)).toBe(true);
    expect(await todayRow(t1!)).toBeDefined();
    expect(await resetRowOf(t1!)).toBeDefined();
    expect((await billRow(v, order)).deliveryTableId).toBe(t1);
  });

  it("removes the tables no module refuses, keeping the refused one untouched", async () => {
    const {
      ids: [t1, t2],
    } = await plannedZone("Split 1", "Split 2");
    const asked: string[][] = [];
    const released: string[] = [];
    const bookings: TableRemoval = {
      refuse: (_tx, tableIds) => {
        asked.push([...tableIds]);
        return Promise.resolve(new Map([[t1!, new AppError("table.booked", { tableId: t1! })]]));
      },
      release: (_tx, tableId) => {
        released.push(tableId);
        return Promise.resolve();
      },
    };

    const kept = await inTx(v, (tx) => removeLiveTables(tx, [bookings], [t1!, t2!], NOW));

    expect(kept).toEqual(new Set([t1!]));
    expect(asked).toEqual([[t1!, t2!]]);
    expect(released).toEqual([t2!]);
    expect(await tableExists(t1!)).toBe(true);
    expect(await todayRow(t1!)).toBeDefined();
    expect(await tableExists(t2!)).toBe(false);
  });

  it("does not swallow a module's failure that is not a refusal", async () => {
    const {
      ids: [t1],
    } = await plannedZone("Broken 1");
    const broken: TableRemoval = {
      refuse: () => Promise.reject(new Error("disk on fire")),
      release: () => Promise.resolve(),
    };

    await expect(inTx(v, (tx) => removeLiveTable(tx, [broken], t1!))).rejects.toThrow(
      "disk on fire",
    );
  });

  it("keeps a table outside every plan that something unknown still names", async () => {
    const t1 = await v.table("Unplanned 1", await zone());
    const { partyId } = await seat(v, t1);
    await finish(partyId);
    await strayPartyRow(partyId, t1);

    expect(await inTx(v, (tx) => removeLiveTable(tx, NONE, t1))).toBe(false);
    expect(await tableExists(t1)).toBe(true);
    expect(await resetRowOf(t1)).toBeUndefined();
  });

  it("does not swallow a refusal at the delete that is not a foreign key's", async () => {
    const {
      ids: [t1],
    } = await plannedZone("Guarded 1");

    await expect(
      withTransaction(v.db, async (tx) => {
        await tx.run(
          sql.raw(
            `create temp trigger guard_delete before delete on dining_tables begin select raise(abort, 'guarded'); end`,
          ),
        );
        return removeLiveTable(tx, NONE, t1!);
      }),
    ).rejects.toThrow("guarded");
    expect(await tableExists(t1!)).toBe(true);
  });
});

async function tableTied(tx: Transaction, tableId: string): Promise<boolean> {
  return (await tablesTied(tx, [tableId])).has(tableId);
}

describe("tablesTied", () => {
  it("answers for several tables in one call", async () => {
    const z = await zone();
    const [held, ordered, free] = [
      await v.table("Several held", z),
      await v.table("Several ordered", z),
      await v.table("Several free", z),
    ];
    await seat(v, held);
    await delivery(ordered, "Water");

    const tied = await inTx(v, (tx) => tablesTied(tx, [held, ordered, free]));

    expect([...tied].sort()).toEqual([held, ordered].sort());
    expect((await inTx(v, (tx) => tablesTied(tx, []))).size).toBe(0);
  });

  it("is false for a table nothing ties", async () => {
    const t1 = await v.table("Untied 1", await zone());

    expect(await inTx(v, (tx) => tableTied(tx, t1))).toBe(false);
  });

  it("is false for a closed party's leftover row", async () => {
    const t1 = await v.table("Leftover 1", await zone());
    const { partyId } = await seat(v, t1);
    await finish(partyId);
    await strayPartyRow(partyId, t1);

    expect(await inTx(v, (tx) => tableTied(tx, t1))).toBe(false);
  });

  it("is false for an abandoned order with kitchen items never collected", async () => {
    const t1 = await v.table("Abandoned 1", await zone());
    const order = await delivery(t1);
    await placeOrder(
      { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock },
      v.cfg,
      order,
      OPERATOR,
    );
    // What a copied order paid on the old box leaves (`endCopiedBillAsPaid`): abandoned, its items fired.
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, order)),
    );
    expect(await kitchenItemsOf(order)).toBeGreaterThan(0);
    expect((await billRow(v, order)).collectedAt).toBeNull();

    expect(await inTx(v, (tx) => tableTied(tx, t1))).toBe(false);
  });

  it("is true for a table an open party holds", async () => {
    const t1 = await v.table("Held 1", await zone());
    await seat(v, t1);

    expect(await inTx(v, (tx) => tableTied(tx, t1))).toBe(true);
  });

  it("is true for a placed order delivered to it", async () => {
    const t1 = await v.table("Placed 1", await zone());
    const order = await delivery(t1, "Water");
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, order)),
    );

    expect(await inTx(v, (tx) => tableTied(tx, t1))).toBe(true);
  });
});
