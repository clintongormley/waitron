import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { settings } from "@waitron/db";
import { seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { mergeOf as mergeColumns } from "@waitron/db";
import { addFloorPlanSet } from "@waitron/venue-service";
import { seedZone } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { and, isNotNull, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { BOOKINGS_TABLE_REMOVAL, bookings, bookingTables } from "@waitron/bookings";
import {
  diningTables,
  todayColumns,
  floorPlanPlacements,
  floorPlans,
  floorPlanTables,
  floorResetTables,
  tableMerges,
  floorZones,
  parties,
  partyTables,
  workingOrders,
  ticketItems,
  type Transaction,
  OFF_FLOOR,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { floorDeletionFor } from "./floor-delete.js";
import { splitOff } from "./floor-today-split-group.js";
import { leaveTables, finishTable } from "./testing/party-close-fixture.js";
import {
  setupPartyVenue,
  inTx,
  seat,
  join,
  commandFor,
  counterOrder,
  billRow,
  pay,
  OPERATOR,
  type PartyVenue,
} from "./testing/party-venue.js";
import { giveKeptSize, plannedZone } from "./testing/floor-today-venue.js";
import { handOverOrder } from "./working-order-counter.js";

let v: PartyVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});
const NOW = new Date("2026-10-11T12:00:00Z");
const seatFor = () => floorDeletionFor([BOOKINGS_TABLE_REMOVAL]);

async function zone(name: string) {
  const id = randomUUID();
  await inTx(v, (tx) => seedZone(tx, { id, name: `${name} ${id}` }));
  return id;
}
async function impact(zoneIds: string[]) {
  return inTx(v, (tx) => seatFor().readImpact(tx, zoneIds, NOW));
}
async function delivery(tableId: string, name: string) {
  const id = await counterOrder(v, "Paella");
  await inTx(v, (tx) =>
    tx
      .update(workingOrders)
      .set({ deliveryTableId: tableId, label: name })
      .where(eq(workingOrders.id, id)),
  );
  return id;
}
async function finish(partyId: string) {
  const command = await commandFor(v, partyId);
  await inTx(v, (tx) => finishTable(tx, { partyId, ...command }));
}

const floorRows = {
  diningTables,
  floorPlans,
  floorPlanTables,
  floorPlanPlacements,
  floorResetTables,
  tableMerges,
};
async function snapshot(tx: Transaction) {
  const result: Record<string, unknown[]> = {};
  for (const [key, table] of Object.entries(floorRows))
    result[key] = await tx.select().from(table).orderBy(table.id);
  result.zones = await tx.select().from(floorZones).orderBy(floorZones.id);
  result.settings = await tx.select().from(settings).orderBy(settings.module);
  result.tickets = await tx.select().from(ticketItems).orderBy(ticketItems.id);
  result.bookings = await tx.select().from(bookings).orderBy(bookings.id);
  result.bookingTables = await tx.select().from(bookingTables).orderBy(bookingTables.id);
  result.orders = await tx.select().from(workingOrders).orderBy(workingOrders.id);
  result.parties = await tx.select().from(parties).orderBy(parties.id);
  result.partyTables = await tx.select().from(partyTables).orderBy(partyTables.id);
  return result;
}

async function planned(z: string, prefix: string) {
  return inTx(v, async (tx) => {
    const [zone] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, z));
    const set = {
      id: await addFloorPlanSet(tx, { departmentId: zone!.departmentId, name: randomUUID() }),
    };
    const [plan] = await tx
      .insert(floorPlans)
      .values({ zoneId: z, setId: set!.id, savedAt: NOW.toISOString() })
      .returning();
    const masters = await tx
      .insert(floorPlanTables)
      .values(
        ["C", "A", "B"].map((label) => ({
          zoneId: z,
          label: `${prefix} saved ${label}`,
        })),
      )
      .returning();
    const live = await tx
      .insert(diningTables)
      .values(
        masters.map((master, i) => ({
          zoneId: z,
          label: `${prefix} live ${["C", "A", "B"][i]}`,
          planTableId: master.id,
        })),
      )
      .returning();
    const resets = await tx
      .insert(floorResetTables)
      .values(
        live.map((table, i) => ({
          zoneId: z,
          tableId: table.id,
          label: `${prefix} reset ${i}`,
          planTableId: masters[i]!.id,
        })),
      )
      .returning();
    const [pending] = await tx
      .insert(floorResetTables)
      .values({ zoneId: z, label: `${prefix} pending`, pending: true, planTableId: masters[0]!.id })
      .returning();
    const today = await tx
      .update(diningTables)
      .set({ onFloor: true })
      .where(
        inArray(
          diningTables.id,
          live.map((table) => table.id),
        ),
      )
      .returning(todayColumns);
    const [todayJoin] = await tx.insert(tableMerges).values({ zoneId: z, seats: 12 }).returning();
    await tx
      .update(diningTables)
      .set({ mergeId: todayJoin!.id, mergeBeforeX: 3, mergeBeforeY: 4, mergeBeforeRotation: 90 })
      .where(
        inArray(
          diningTables.id,
          live.map((table) => table.id),
        ),
      );
    const [todayZone] = await tx
      .update(floorZones)
      .set({ todayBusinessDay: "2026-10-11", todayRevision: 7 })
      .where(eq(floorZones.id, z))
      .returning({
        zoneId: floorZones.id,
        businessDay: floorZones.todayBusinessDay,
        revision: floorZones.todayRevision,
        setId: floorZones.todaySetId,
        layoutRevision: floorZones.todayLayoutRevision,
        occurrence: floorZones.todayOccurrence,
      });
    const [noToday] = await tx
      .insert(diningTables)
      .values({ zoneId: z, label: `${prefix} no today` })
      .returning();
    return {
      plan: plan!,
      masters,
      live,
      resets,
      pending: pending!,
      today,
      todayJoin: todayJoin!,

      todayZone: todayZone!,
      noToday: noToday!,
    };
  });
}

function targets(rows: { id: string; label: string }[]) {
  return [...rows]
    .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
    .map((row) => ({ id: row.id, name: row.label }));
}

describe("floor hierarchy deletion", () => {
  it("earlier table of an open party still refuses hierarchy deletion", async () => {
    const first = await v.table("Earlier A");
    const other = await v.table("Earlier B");
    const { partyId } = await seat(v, first);
    await inTx(v, (tx) =>
      tx.update(parties).set({ name: "Ann's party" }).where(eq(parties.id, partyId)),
    );
    await join(v, partyId, other);
    await inTx(v, (tx) => leaveTables(tx, [first]));
    await inTx(v, (tx) => tx.update(diningTables).set(OFF_FLOOR).where(eq(diningTables.id, first)));
    const before = await inTx(v, snapshot);
    const result = await impact([v.tables.zoneId]);
    expect(result.refusals).toEqual(
      [first, other].map((tableId, i) => ({
        code: "zone.table_in_use",
        params: { zoneId: v.tables.zoneId, tableId, tableName: ["Earlier A", "Earlier B"][i] },
        targets: [{ id: partyId, name: "Ann's party" }],
      })),
    );
    expect(await inTx(v, snapshot)).toEqual(before);
    await expect(
      inTx(v, (tx) => seatFor().clear(tx, [v.tables.zoneId], NOW, null)),
    ).rejects.toMatchObject({ code: "zone.table_in_use" });
    await finish(partyId);
    expect((await impact([v.tables.zoneId])).refusals).toEqual([]);
  });

  it("unsettled or uncollected food delivery refuses with every named order", async () => {
    const z = await zone("Delivery");
    const table = await v.table("Delivery table", z);
    const open = await delivery(table, "A open");
    const placed = await delivery(table, "B placed");
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, placed)),
    );
    const food = await delivery(table, "C food");
    await pay(v, food, "20.00");
    const collected = await delivery(table, "D collected");
    await pay(v, collected, "20.00");
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, collected));
    const abandoned = await delivery(table, "E abandoned");
    await placeOrder(
      { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock },
      v.cfg,
      abandoned,
      OPERATOR,
    );
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, abandoned)),
    );
    const made = await delivery(table, "F made here");
    await pay(v, made, "20.00");
    await inTx(v, (tx) =>
      tx
        .update(ticketItems)
        .set({ madeHere: true })
        .where(
          inArray(
            ticketItems.workingOrderLineId,
            sql`(select id from working_order_lines where working_order_id = ${made})`,
          ),
        ),
    );
    const before = await inTx(v, snapshot);
    const blockers = await Promise.all([open, placed, food].map((id) => billRow(v, id)));
    expect((await impact([z])).refusals).toEqual(
      blockers.map(({ id, orderNumber }) => ({
        code: "table.delivery_in_progress",
        params: { tableId: table, workingOrderId: id },
        targets: [{ id, name: `#${orderNumber} · Delivery table` }],
      })),
    );
    expect(await inTx(v, snapshot)).toEqual(before);
    await expect(inTx(v, (tx) => seatFor().clear(tx, [z], NOW, null))).rejects.toMatchObject({
      code: "table.delivery_in_progress",
    });
    await inTx(v, async (tx) => {
      await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, open));
      await tx
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, placed));
      await handOverOrder(tx, v.cfg, food);
    });
    expect((await impact([z])).refusals).toEqual([]);
    const oldOrders = await inTx(v, (tx) =>
      tx.select().from(workingOrders).orderBy(workingOrders.id),
    );
    await inTx(v, (tx) => seatFor().clear(tx, [z], NOW, null));
    const newOrders = await inTx(v, (tx) =>
      tx.select().from(workingOrders).orderBy(workingOrders.id),
    );
    expect(newOrders).toEqual(
      oldOrders.map((row) =>
        row.deliveryTableId === table
          ? { ...row, deliveryTableId: null, deliveryTableLabel: "Delivery table" }
          : row,
      ),
    );
  });

  it("collects party, order and enabled booking blockers together", async () => {
    const z = await zone("Combined");
    const table = await v.table("Combined table", z);
    const party = randomUUID();
    await inTx(v, async (tx) => {
      await tx.insert(parties).values({
        id: party,
        openedBy: await seedPerson(tx, { displayName: randomUUID() }),
        name: "Party",
      });
      await tx
        .insert(partyTables)
        .values({ partyId: party, tableId: table, leftAt: NOW.toISOString() });
    });
    const order = await delivery(table, "Order");
    const { orderNumber } = await billRow(v, order);
    const booking = randomUUID();
    await inTx(v, async (tx) =>
      seedBooking(tx, {
        id: booking,
        tableId: table,
        ...(await bookingSlot(tx, "2026-01-01", "19:00:00")),
        partySize: 2,
        contactName: "Ada",
        createdBy: await seedPerson(tx, { displayName: randomUUID() }),
        status: "seated",
      }),
    );
    expect((await impact([z])).refusals).toEqual([
      {
        code: "zone.table_in_use",
        params: { zoneId: z, tableId: table, tableName: "Combined table" },
        targets: [{ id: party, name: "Party" }],
      },
      {
        code: "table.delivery_in_progress",
        params: { tableId: table, workingOrderId: order },
        targets: [{ id: order, name: `#${orderNumber} · Combined table` }],
      },
      {
        code: "table.booked",
        params: { tableId: table, date: "2026-01-01", time: "19:00" },
        targets: [{ id: booking, name: "Ada", booking: { date: "2026-01-01", time: "19:00" } }],
      },
    ]);
  });

  it("cleans a no-today table, null-live reset target, and every three-member join", async () => {
    const z = await zone("Cleanup");
    const own = await planned(z, "Delete");
    const otherZone = await zone("Keep");
    const other = await planned(otherZone, "Keep");
    await inTx(v, async (tx) => {
      await tx
        .update(diningTables)
        .set({ planTableId: null })
        .where(eq(diningTables.id, own.live[0]!.id));
      await tx
        .update(diningTables)
        .set({ planTableId: own.masters[0]!.id })
        .where(eq(diningTables.id, other.noToday.id));
      await tx
        .update(floorResetTables)
        .set({ planTableId: own.masters[1]!.id })
        .where(eq(floorResetTables.id, other.pending.id));
    });
    const order = await delivery(own.noToday.id, "Finished delivery");
    await pay(v, order, "20.00");
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, order));
    const booking = randomUUID();
    await inTx(v, async (tx) =>
      seedBooking(tx, {
        id: booking,
        tableId: own.noToday.id,
        ...(await bookingSlot(tx, "2026-01-01", "19:00:00")),
        partySize: 2,
        contactName: "Old guest",
        createdBy: await seedPerson(tx, { displayName: randomUUID() }),
        status: "completed",
      }),
    );
    const before = await inTx(v, snapshot);
    const input = [z, z];
    const result = await impact(input);
    expect(result).toEqual({
      refusals: [],
      removes: [
        { key: "tables", count: 4, targets: targets([...own.live, own.noToday]) },
        { key: "saved_tables", count: 3, targets: targets(own.masters) },
        {
          key: "today_joins",
          count: 1,
          targets: [{ id: own.todayJoin.id, name: "Delete live A, Delete live B, Delete live C" }],
        },
        { key: "reset_targets", count: 4, targets: targets([...own.resets, own.pending]) },
      ],
    });
    expect(await inTx(v, snapshot)).toEqual(before);
    await expect(inTx(v, (tx) => seatFor().clear(tx, input, NOW, null))).resolves.toBeUndefined();
    const after = await inTx(v, snapshot);
    const removed: Record<string, { id: string }[]> = {
      diningTables: [...own.live, own.noToday],
      floorPlans: [own.plan],
      floorPlanTables: own.masters,
      floorResetTables: [...own.resets, own.pending],
      tableMerges: [own.todayJoin],
    };
    for (const [key, rows] of Object.entries(removed)) {
      const ids = new Set(rows.map((row) => row.id));
      const expected = (before[key] as { id: string }[])
        .filter((row) => !ids.has(row.id))
        .map((row) => {
          if (key === "diningTables" && row.id === other.noToday.id)
            return { ...row, planTableId: null };
          if (key === "floorResetTables" && row.id === other.pending.id)
            return { ...row, planTableId: null };
          return row;
        });
      expect(after[key], key).toEqual(expected);
    }
    expect(after.bookings).toEqual(before.bookings);
    expect(after.bookingTables).toEqual(
      (before.bookingTables as { bookingId: string }[]).map((row) =>
        row.bookingId === booking ? { ...row, tableId: null, tableLabel: "Delete no today" } : row,
      ),
    );
    expect(after.orders).toEqual(
      (before.orders as { id: string }[]).map((row) =>
        row.id === order
          ? { ...row, deliveryTableId: null, deliveryTableLabel: "Delete no today" }
          : row,
      ),
    );
    expect(after.zones).toEqual(
      (before.zones as { id: string }[]).map((row) =>
        row.id === z
          ? {
              ...row,
              todayBusinessDay: null,
              todayRevision: 0,
              todaySetId: null,
              todayLayoutRevision: 0,
              todayOccurrence: null,
            }
          : row,
      ),
    );
    expect(after.settings).toEqual(before.settings);
    expect(after.tickets).toEqual(before.tickets);
    expect(after.parties).toEqual(before.parties);
    expect(after.partyTables).toEqual(before.partyTables);
    expect(await impact([z])).toEqual({ refusals: [], removes: [] });
    await inTx(v, (tx) => seatFor().clear(tx, [z], NOW, null));
    expect(await inTx(v, snapshot)).toEqual(after);
  });

  it("unknown incoming table reference rolls back all cleanup", async () => {
    const z = await zone("Unknown");
    const own = await planned(z, "Rollback");
    const order = await delivery(own.noToday.id, "Rollback terminal");
    await pay(v, order, "20.00");
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, order));
    await inTx(v, async (tx) => {
      await tx.run(
        sql`create table task3_external_reference (id text primary key, table_id text not null references dining_tables(id))`,
      );
      await tx.run(
        sql`insert into task3_external_reference values ('independent', ${own.noToday.id})`,
      );
    });
    const bookingId = randomUUID();
    await inTx(v, async (tx) =>
      seedBooking(tx, {
        id: bookingId,
        tableId: own.live[1]!.id,
        ...(await bookingSlot(tx, "2026-01-01", "19:00:00")),
        partySize: 2,
        contactName: "Rollback guest",
        createdBy: await seedPerson(tx, { displayName: randomUUID() }),
        status: "completed",
      }),
    );
    const before = await inTx(v, snapshot);
    expect((await impact([z])).refusals).toEqual([]);
    await expect(
      inTx(v, async (tx) => {
        await tx
          .update(floorZones)
          .set({ name: "Caller write before refusal" })
          .where(eq(floorZones.id, z));
        await seatFor().clear(tx, [z], NOW, null);
      }),
    ).rejects.toMatchObject({
      code: "zone.table_in_use",
      params: { zoneId: z, tableId: own.noToday.id, tableName: "Rollback no today" },
    });
    expect(await inTx(v, snapshot)).toEqual(before);
    expect(await billRow(v, order)).toMatchObject({
      deliveryTableId: own.noToday.id,
      deliveryTableLabel: null,
    });
    await inTx(v, async (tx) => {
      await tx.run(sql`delete from task3_external_reference`);
      await seatFor().clear(tx, [z], NOW, null);
    });
    expect((await impact([z])).removes).toEqual([]);
    await inTx(v, async (tx) => {
      await tx.run(sql`drop table task3_external_reference`);
    });
  });

  it("clears an explicitly requested inactive descendant's floor tables and plan", async () => {
    const z = await zone("Retired child");
    const own = await planned(z, "Retired child");
    await inTx(v, (tx) => tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, z)));
    const read = await impact([z]);
    expect(read.removes).toContainEqual({
      key: "tables",
      count: 4,
      targets: targets([...own.live, own.noToday]),
    });
    expect(read.removes).toContainEqual({
      key: "saved_tables",
      count: 3,
      targets: targets(own.masters),
    });
    await inTx(v, (tx) => seatFor().clear(tx, [z], NOW, null));
    expect(
      await inTx(v, (tx) => tx.select().from(diningTables).where(eq(diningTables.zoneId, z))),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) => tx.select().from(floorPlans).where(eq(floorPlans.zoneId, z))),
    ).toEqual([]);
  });

  it("clears a zone whose layout keeps a table's size", async () => {
    const { zoneId, master } = await plannedZone(
      v,
      [
        { key: "bar", label: "Bar", seats: 4 },
        { key: "c3", label: "Counter 3", seats: 2, place: null },
      ],
      NOW,
    );
    await giveKeptSize(v, master.c3!, { width: 2, height: 2 });
    const masterIds = Object.values(master);
    await inTx(v, (tx) => seatFor().clear(tx, [zoneId], NOW, null));
    expect(
      await inTx(v, (tx) =>
        tx
          .select()
          .from(floorPlanPlacements)
          .where(inArray(floorPlanPlacements.planTableId, masterIds)),
      ),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) =>
        tx.select().from(floorPlanTables).where(inArray(floorPlanTables.id, masterIds)),
      ),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) => tx.select().from(floorPlans).where(eq(floorPlans.zoneId, zoneId))),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) => tx.select().from(diningTables).where(eq(diningTables.zoneId, zoneId))),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) =>
        tx.select().from(floorResetTables).where(eq(floorResetTables.zoneId, zoneId)),
      ),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) =>
        tx
          .select({
            zoneId: floorZones.id,
            businessDay: floorZones.todayBusinessDay,
            revision: floorZones.todayRevision,
            setId: floorZones.todaySetId,
            layoutRevision: floorZones.todayLayoutRevision,
            occurrence: floorZones.todayOccurrence,
          })
          .from(floorZones)
          .where(and(isNotNull(floorZones.todayBusinessDay), eq(floorZones.id, zoneId))),
      ),
    ).toEqual([]);
  });

  it("deleting a zone removes its placements", async () => {
    const { zoneId } = await plannedZone(
      v,
      [
        { key: "bar", label: "Bar", seats: 4 },
        { key: "t2", label: "T2", seats: 2, place: { x: 20, y: 0 } },
      ],
      NOW,
    );
    const [plan] = await inTx(v, (tx) =>
      tx.select({ id: floorPlans.id }).from(floorPlans).where(eq(floorPlans.zoneId, zoneId)),
    );
    const placementsOf = () =>
      inTx(v, (tx) =>
        tx.select().from(floorPlanPlacements).where(eq(floorPlanPlacements.planId, plan!.id)),
      );
    expect(await placementsOf()).toHaveLength(2);
    await inTx(v, (tx) => seatFor().clear(tx, [zoneId], NOW, null));
    expect(await placementsOf()).toEqual([]);
  });

  it("clears a zone whose layout holds Long table made of three tables", async () => {
    const { zoneId, master } = await plannedZone(
      v,
      [
        { key: "c3", label: "Counter 3", seats: 2, place: null },
        { key: "c4", label: "Counter 4", seats: 6, place: null },
        { key: "c5", label: "Counter 5", seats: 4, place: null },
        { key: "long", label: "Long table", seats: 10, partKeys: ["c3", "c4", "c5"] },
      ],
      NOW,
    );
    const masterIds = Object.values(master);
    const partsOf = () =>
      inTx(v, (tx) =>
        tx.select().from(floorPlanTables).where(inArray(floorPlanTables.partOfTableId, masterIds)),
      );
    const copiedOf = () =>
      inTx(v, (tx) =>
        tx
          .select({ id: floorResetTables.id })
          .from(floorResetTables)

          .where(
            and(
              eq(floorResetTables.zoneId, zoneId),
              isNotNull(floorResetTables.partOfResetTableId),
            ),
          ),
      );
    expect(await partsOf()).toHaveLength(3);
    expect(await copiedOf()).toHaveLength(3);
    await inTx(v, (tx) => seatFor().clear(tx, [zoneId], NOW, null));
    expect(await partsOf()).toEqual([]);
    expect(
      await inTx(v, (tx) =>
        tx.select().from(floorResetTables).where(isNotNull(floorResetTables.partOfResetTableId)),
      ),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) =>
        tx.select().from(floorPlanTables).where(inArray(floorPlanTables.id, masterIds)),
      ),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) => tx.select().from(floorPlans).where(eq(floorPlans.zoneId, zoneId))),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) => tx.select().from(diningTables).where(eq(diningTables.zoneId, zoneId))),
    ).toEqual([]);
    expect(
      await inTx(v, (tx) =>
        tx.select().from(floorResetTables).where(eq(floorResetTables.zoneId, zoneId)),
      ),
    ).toEqual([]);
  });

  it("clears a zone whose Long table was split today", async () => {
    const { zoneId, table } = await plannedZone(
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
    await inTx(v, (tx) =>
      splitOff(tx, v.cfg, [], NOW, {
        tableId: table.c3!,
        partIds: [table.c5!],
        seats: 6,
        expectedParties: [],
      }),
    );
    expect(
      await inTx(v, (tx) =>
        tx
          .select(mergeColumns)
          .from(diningTables)
          .where(and(eq(diningTables.id, table.c3!), isNotNull(diningTables.mergeId))),
      ),
    ).toHaveLength(1);
    await inTx(v, (tx) => seatFor().clear(tx, [zoneId], NOW, null));
    expect(
      await inTx(v, (tx) => tx.select().from(diningTables).where(eq(diningTables.zoneId, zoneId))),
    ).toEqual([]);
  });

  it("keeps orders at the same delivery table in number order across digit lengths", async () => {
    const zoneId = await zone("Same delivery table");
    const table = await v.table("Terrace", zoneId);
    const [later, earlier] = await inTx(v, async (tx) => [
      await seedWorkingOrder(tx, { orderNumber: 1000, deliveryTableId: table, label: "A former" }),
      await seedWorkingOrder(tx, { orderNumber: 999, deliveryTableId: table, label: "B former" }),
    ]);
    const { refusals } = await impact([zoneId]);
    expect(refusals.flatMap((refusal) => refusal.targets)).toEqual([
      { id: earlier.id, name: "#999 · Terrace" },
      { id: later.id, name: "#1000 · Terrace" },
    ]);
  });

  it("empty and unknown zone selections do not change or create floor state", async () => {
    const before = await inTx(v, snapshot);
    expect(await impact([])).toEqual({ refusals: [], removes: [] });
    expect(await impact([randomUUID()])).toEqual({ refusals: [], removes: [] });
    await inTx(v, (tx) => seatFor().clear(tx, [], NOW, null));
    expect(await inTx(v, snapshot)).toEqual(before);
  });
});
