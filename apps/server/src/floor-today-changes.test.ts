import { isNotNull } from "drizzle-orm";
import { mergeOf as mergeColumns } from "@waitron/db";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { and, asc, eq, getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  diningTables,
  floorPlanPlacements,
  floorPlanTables,
  floorResetTables,
  tableMerges,
  workingOrders,
  todayColumns,
  todaySet,
} from "@waitron/db";
import { foodOnItsWay } from "./delivery-release.js";
import { saveLayout, type ZonePlanSave } from "./floor-plan.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { resetZone } from "./floor-today-store.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { handOverOrder } from "./working-order-counter.js";
import {
  backToSaved,
  moveToday,
  placeSpareToday,
  putBackToday,
  rotateToday,
  seatsToday,
  takeOffToday,
} from "./floor-today-edits.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import {
  counterOrder,
  inTx,
  pay,
  seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { mergeOf, plannedZone, todayRow } from "./testing/floor-today-venue.js";
import "./errors.js";

let v: PartyVenue;

const NOW = new Date("2026-10-10T12:00:00Z");
const REMOVALS = enabledTableRemovals(ALL_MODULES);

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});

const takeOff = (tableId: string) => inTx(v, (tx) => takeOffToday(tx, tableId, REMOVALS, NOW));
const putBack = (tableId: string) => inTx(v, (tx) => putBackToday(tx, tableId));
const seats = (tableId: string, n: number) => inTx(v, (tx) => seatsToday(tx, tableId, n));
const back = (tableId: string) => inTx(v, (tx) => backToSaved(tx, v.cfg, REMOVALS, tableId, NOW));
const reset = (zoneId: string) => inTx(v, (tx) => resetZone(tx, REMOVALS, zoneId, NOW, "due"));

async function setToday(
  tableId: string,
  values: Partial<import("@waitron/db").TodayRow>,
): Promise<void> {
  await inTx(v, (tx) =>
    tx.update(diningTables).set(todaySet(values)).where(eq(diningTables.id, tableId)),
  );
}

async function merge(
  zoneId: string,
  members: { tableId: string; beforeX: number; beforeY: number }[],
): Promise<void> {
  await inTx(v, async (tx) => {
    const [join] = await tx
      .insert(tableMerges)
      .values({ zoneId, seats: 8 })
      .returning({ id: tableMerges.id });
    for (const member of members) {
      await tx
        .update(diningTables)
        .set({
          mergeId: join!.id,
          mergeBeforeX: member.beforeX,
          mergeBeforeY: member.beforeY,
          mergeBeforeRotation: 0,
        })
        .where(eq(diningTables.id, member.tableId));
    }
  });
}

/** The master table, with its place on the zone's plan. */
async function masterRow(id: string) {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({
        ...getTableColumns(floorPlanTables),
        x: floorPlanPlacements.x,
        y: floorPlanPlacements.y,
        width: floorPlanPlacements.width,
        height: floorPlanPlacements.height,
        shape: floorPlanPlacements.shape,
        rotation: floorPlanPlacements.rotation,
      })
      .from(floorPlanTables)
      .leftJoin(floorPlanPlacements, eq(floorPlanPlacements.planTableId, floorPlanTables.id))
      .where(eq(floorPlanTables.id, id)),
  );
  return row;
}

async function resetRow(tableId: string) {
  const [row] = await inTx(v, (tx) =>
    tx.select().from(floorResetTables).where(eq(floorResetTables.tableId, tableId)),
  );
  return row;
}

async function labelOf(tableId: string): Promise<string | undefined> {
  const [row] = await inTx(v, (tx) =>
    tx.select({ label: diningTables.label }).from(diningTables).where(eq(diningTables.id, tableId)),
  );
  return row?.label;
}

function save(zoneId: string, revision: number, tables: ZonePlanSave["tables"]) {
  return inTx(v, async (tx) =>
    saveLayout(tx, REMOVALS, await defaultLayout(tx, zoneId), { revision, tables }, NOW),
  );
}

function place(x: number, y: number) {
  return { x, y, width: 8, height: 8, shape: "rect" as const, rotation: 0 };
}

/** Every today's row and merge, to show a refusal wrote nothing. */
async function everything() {
  return inTx(v, async (tx) => ({
    today: await tx
      .select(todayColumns)
      .from(diningTables)
      .where(eq(diningTables.onFloor, true))
      .orderBy(asc(diningTables.id)),
    joins: await tx.select().from(tableMerges).orderBy(asc(tableMerges.id)),
    joinTables: await tx
      .select(mergeColumns)
      .from(diningTables)
      .where(isNotNull(diningTables.mergeId))
      .orderBy(asc(diningTables.id)),
  }));
}

describe("today's changes", () => {
  it("takes a free table off for today, keeping its place, and puts it back there", async () => {
    const { table } = await plannedZone(v, [{ key: "a", place: { x: 12, y: 7 } }], NOW);

    await takeOff(table.a!);
    expect(await todayRow(v, table.a!)).toMatchObject({ takenOff: true, x: 12, y: 7 });

    await putBack(table.a!);
    expect(await todayRow(v, table.a!)).toMatchObject({ takenOff: false, x: 12, y: 7 });
  });

  it("taking off twice, or putting back a table on the plan, changes nothing", async () => {
    const { table } = await plannedZone(
      v,
      [
        { key: "off", place: { x: 1, y: 2 } },
        { key: "on", place: { x: 3, y: 4 } },
      ],
      NOW,
    );
    await takeOff(table.off!);
    const off = await todayRow(v, table.off!);
    const on = await todayRow(v, table.on!);

    await takeOff(table.off!);
    await putBack(table.on!);

    expect(await todayRow(v, table.off!)).toEqual(off);
    expect(await todayRow(v, table.on!)).toEqual(on);

    await seat(v, table.off!);
    await takeOff(table.off!);
    expect(await todayRow(v, table.off!)).toEqual(off);
  });

  it("refuses to take off a table or joined group with guests, clearing or a pending delivery", async () => {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "seated", place: { x: 0, y: 0 } },
        { key: "clearing", place: { x: 10, y: 0 } },
        { key: "food", place: { x: 20, y: 0 } },
        { key: "seatedPartner", place: { x: 0, y: 10 } },
        { key: "clearingPartner", place: { x: 10, y: 10 } },
        { key: "foodPartner", place: { x: 20, y: 10 } },
      ],
      NOW,
    );
    await seat(v, table.seated!);
    await inTx(v, (tx) =>
      tx
        .update(diningTables)
        .set({ needsClearingSince: NOW.toISOString() })
        .where(eq(diningTables.id, table.clearing!)),
    );
    const order = await counterOrder(v, "Paella");
    await inTx(v, (tx) =>
      tx
        .update(workingOrders)
        .set({ deliveryTableId: table.food! })
        .where(eq(workingOrders.id, order)),
    );
    await pay(v, order, "20.00");
    const onItsWay = await inTx(v, (tx) =>
      tx
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(and(eq(workingOrders.id, order), foodOnItsWay())),
    );
    expect(onItsWay).toHaveLength(1);
    for (const [key, partner, beforeX, code] of [
      ["seated", "seatedPartner", 0, "tab.already_open"],
      ["clearing", "clearingPartner", 10, "table.needs_clearing"],
      ["food", "foodPartner", 20, "table.delivery_pending"],
    ] as const) {
      await expect(takeOff(table[key]!)).rejects.toMatchObject({
        code,
        params: { tableId: table[key] },
      });
      expect(await todayRow(v, table[key]!)).toMatchObject({ takenOff: false });

      await merge(zoneId, [
        { tableId: table[key]!, beforeX, beforeY: 0 },
        { tableId: table[partner]!, beforeX, beforeY: 10 },
      ]);
      const before = await everything();
      await expect(takeOff(table[partner]!)).rejects.toMatchObject({
        code,
        params: { tableId: table[key] },
      });
      expect(await everything()).toEqual(before);
    }
  });

  it("sets a table's seats for today, and a merge's for a member", async () => {
    const { zoneId, table, master } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "b", place: { x: 10, y: 0 } },
        { key: "c", place: { x: 18, y: 0 } },
      ],
      NOW,
    );

    await seats(table.a!, 6);
    expect(await todayRow(v, table.a!)).toMatchObject({ seats: 6 });
    expect(await masterRow(master.a!)).toMatchObject({ seats: 4 });

    await merge(zoneId, [
      { tableId: table.b!, beforeX: 10, beforeY: 0 },
      { tableId: table.c!, beforeX: 18, beforeY: 0 },
    ]);
    await seats(table.b!, 11);
    expect(await mergeOf(v, table.b!)).toMatchObject({ seats: 11 });
    expect(await todayRow(v, table.b!)).toMatchObject({ seats: 4 });
  });

  it("refuses seats for a taken-off table", async () => {
    const { table } = await plannedZone(v, [{ key: "a", place: { x: 0, y: 0 } }], NOW);
    await takeOff(table.a!);

    await expect(seats(table.a!, 6)).rejects.toMatchObject({
      code: "table.taken_off",
      params: { tableId: table.a },
    });
    expect(await todayRow(v, table.a!)).toMatchObject({ seats: 4 });
  });

  it("puts a table back as the last reset copied it, not as the master is now", async () => {
    const { zoneId, table, master, revision } = await plannedZone(
      v,
      [{ key: "a", seats: 4, place: { x: 10, y: 10 } }],
      NOW,
    );
    const movedFromSaved = async () =>
      (await inTx(v, (tx) => listTablesWithState(tx))).find(({ id }) => id === table.a)?.today
        .movedFromSaved;
    expect(await movedFromSaved()).toBeUndefined();
    await inTx(v, (tx) => rotateToday(tx, table.a!));
    expect(await movedFromSaved()).toBe(true);
    await back(table.a!);
    expect(await movedFromSaved()).toBeUndefined();
    await inTx(v, (tx) => moveToday(tx, table.a!, { x: 30, y: 30 }));
    expect(await movedFromSaved()).toBe(true);
    await inTx(v, (tx) => rotateToday(tx, table.a!));
    await seats(table.a!, 9);
    await takeOff(table.a!);
    expect(await movedFromSaved()).toBeUndefined();
    await setToday(table.a!, { fixed: true });
    const label = await labelOf(table.a!);
    await save(zoneId, revision, [
      {
        key: "a",
        id: master.a!,
        label: label!,
        seats: 2,
        fixed: false,
        placement: place(50, 50),
        partKeys: [],
      },
    ]);
    expect(await masterRow(master.a!)).toMatchObject({ x: 50, seats: 2 });

    await back(table.a!);

    expect(await movedFromSaved()).toBeUndefined();

    expect(await todayRow(v, table.a!)).toMatchObject({
      x: 10,
      y: 10,
      width: 8,
      height: 8,
      shape: "rect",
      rotation: 0,
      seats: 4,
      fixed: false,
      takenOff: false,
    });
  });

  it("takes a table out of its merge when it goes back, and puts its partner back too", async () => {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "b", place: { x: 20, y: 0 } },
      ],
      NOW,
    );
    await setToday(table.b!, { x: 8 });
    await merge(zoneId, [
      { tableId: table.a!, beforeX: 0, beforeY: 0 },
      { tableId: table.b!, beforeX: 20, beforeY: 0 },
    ]);

    await back(table.a!);

    expect(await mergeOf(v, table.a!)).toBeNull();
    expect(await mergeOf(v, table.b!)).toBeNull();
    expect(await todayRow(v, table.a!)).toMatchObject({ x: 0, y: 0 });
    expect(await todayRow(v, table.b!)).toMatchObject({ x: 20, y: 0 });
  });

  it("Back restores every table to its saved place and ends the join", async () => {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "b", place: { x: 40, y: 0 } },
        { key: "c", place: { x: 60, y: 0 } },
      ],
      NOW,
    );
    await setToday(table.a!, { x: 10 });
    await setToday(table.b!, { x: 2 });
    await setToday(table.c!, { x: 18 });
    await merge(zoneId, [
      { tableId: table.a!, beforeX: 0, beforeY: 0 },
      { tableId: table.b!, beforeX: 30, beforeY: 0 },
      { tableId: table.c!, beforeX: 50, beforeY: 0 },
    ]);
    const before = await everything();

    await back(table.a!);

    const after = await everything();
    const saved = new Map([
      [table.a!, 0],
      [table.b!, 40],
      [table.c!, 60],
    ]);
    expect(after.today).toEqual(
      before.today.map((row) =>
        saved.has(row.tableId) ? { ...row, x: saved.get(row.tableId) } : row,
      ),
    );
    const joinId = before.joinTables.find((row) => row.tableId === table.a)!.mergeId;
    expect(after.joins).toEqual(before.joins.filter((row) => row.id !== joinId));
    expect(after.joinTables).toEqual(before.joinTables.filter((row) => row.mergeId !== joinId));
  });

  it("Back restores both partners to their saved places when the pre-join places overlap", async () => {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "b", place: { x: 40, y: 0 } },
      ],
      NOW,
    );
    await setToday(table.a!, { x: 30 });
    await setToday(table.b!, { x: 38 });
    await merge(zoneId, [
      { tableId: table.a!, beforeX: 0, beforeY: 0 },
      { tableId: table.b!, beforeX: 2, beforeY: 0 },
    ]);
    const before = await everything();

    await back(table.a!);

    const after = await everything();
    expect(after.today).toEqual(
      before.today.map((row) =>
        row.tableId === table.a
          ? { ...row, x: 0 }
          : row.tableId === table.b
            ? { ...row, x: 40 }
            : row,
      ),
    );
    const joinId = before.joinTables.find((row) => row.tableId === table.a)!.mergeId;
    expect(after.joins).toEqual(before.joins.filter((row) => row.id !== joinId));
    expect(after.joinTables).toEqual(before.joinTables.filter((row) => row.mergeId !== joinId));
    expect(await mergeOf(v, table.a!)).toBeNull();
    expect(await mergeOf(v, table.b!)).toBeNull();
  });

  it("refuses to return a joined table with guests to the spare tray", async () => {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "s", place: null },
      ],
      NOW,
    );
    await inTx(v, (tx) => placeSpareToday(tx, table.s!, { x: 8, y: 0 }));
    await merge(zoneId, [
      { tableId: table.a!, beforeX: 0, beforeY: 0 },
      { tableId: table.s!, beforeX: 20, beforeY: 0 },
    ]);
    await seat(v, table.s!);
    const before = await everything();

    await expect(back(table.a!)).rejects.toMatchObject({
      code: "tab.already_open",
      params: { tableId: table.s },
    });
    expect(await everything()).toEqual(before);
  });

  it("Back keeps a joined spare with food on its way where it stands, even at an occupied saved place", async () => {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "delivery", place: null },
        { key: "handedOver", place: null },
      ],
      NOW,
    );
    const name = `Window ${floorLabelSuffix()}`;
    const placement = { x: 2, y: 1, width: 7, height: 6, shape: "rect", rotation: 15 } as const;
    await setToday(table.a!, { x: 10 });
    await setToday(table.delivery!, { ...placement, name, seats: 2 });
    await inTx(v, (tx) => placeSpareToday(tx, table.handedOver!, { x: 18, y: 0 }));
    await merge(zoneId, [
      { tableId: table.a!, beforeX: 0, beforeY: 0 },
      { tableId: table.delivery!, beforeX: 30, beforeY: 0 },
      { tableId: table.handedOver!, beforeX: 40, beforeY: 0 },
    ]);
    const bill = await counterOrder(v, "Paella");
    await inTx(v, (tx) =>
      tx
        .update(workingOrders)
        .set({ deliveryTableId: table.delivery! })
        .where(eq(workingOrders.id, bill)),
    );
    await pay(v, bill, "20.00");
    const collected = await counterOrder(v, "Paella");
    await inTx(v, (tx) =>
      tx
        .update(workingOrders)
        .set({ deliveryTableId: table.handedOver! })
        .where(eq(workingOrders.id, collected)),
    );
    await pay(v, collected, "20.00");
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, collected));

    await back(table.a!);

    const floor = await inTx(v, (tx) => listTablesWithState(tx));
    expect(floor.find(({ id }) => id === table.delivery)).toMatchObject({
      state: "delivery-pending",
      today: { placement, seats: 2, name, joinId: null },
    });
    expect(floor.find(({ id }) => id === table.a)?.today).toMatchObject({
      placement: place(0, 0),
      joinId: null,
    });
    expect(floor.find(({ id }) => id === table.handedOver)?.today).toMatchObject({
      placement: null,
      joinId: null,
    });
    const [order] = await inTx(v, (tx) =>
      tx
        .select({ deliveryTableId: workingOrders.deliveryTableId })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill)),
    );
    expect(order?.deliveryTableId).toBe(table.delivery);
  });

  it("sends a table the last reset copied as a spare back to the spares", async () => {
    const { table } = await plannedZone(v, [{ key: "spare", place: null }], NOW);
    await inTx(v, (tx) => placeSpareToday(tx, table.spare!, { x: 20, y: 10 }));
    expect(await todayRow(v, table.spare!)).toMatchObject({ x: 20 });

    await back(table.spare!);

    expect(await todayRow(v, table.spare!)).toMatchObject({
      x: null,
      y: null,
      width: null,
      height: null,
      shape: null,
      rotation: null,
      takenOff: false,
    });
  });

  it("refuses a table whose master table was deleted, and one never on a plan", async () => {
    const { zoneId, table, revision } = await plannedZone(
      v,
      [{ key: "a", place: { x: 0, y: 0 } }],
      NOW,
    );
    await inTx(v, (tx) => moveToday(tx, table.a!, { x: 10, y: 10 }));
    await seat(v, table.a!);
    await save(zoneId, revision, []);
    await reset(zoneId);
    expect(await resetRow(table.a!)).toMatchObject({ remove: true, x: null, y: null });
    expect(await todayRow(v, table.a!)).toBeDefined();
    const retired = (await inTx(v, (tx) => listTablesWithState(tx))).find(
      ({ id }) => id === table.a,
    );
    expect(retired!.today.movedFromSaved).toBeUndefined();

    await expect(back(table.a!)).rejects.toMatchObject({
      code: "table.not_on_today_plan",
      params: { tableId: table.a },
    });

    const never = await v.table(`Never ${floorLabelSuffix()}`, zoneId, { today: false });
    await inTx(v, (tx) =>
      tx
        .update(diningTables)
        .set(todaySet({ seats: 4, ...place(40, 0) }))
        .where(eq(diningTables.id, never)),
    );
    expect(await resetRow(never)).toBeUndefined();
    await expect(back(never)).rejects.toMatchObject({
      code: "table.not_on_today_plan",
      params: { tableId: never },
    });
  });

  it("does not rename a table going back to its saved place", async () => {
    const { table } = await plannedZone(v, [{ key: "a", place: { x: 0, y: 0 } }], NOW);
    const label = await labelOf(table.a!);
    const renamed = `Renamed ${floorLabelSuffix()}`;
    await inTx(v, (tx) =>
      tx
        .update(floorResetTables)
        .set({ label: renamed, pending: true })
        .where(eq(floorResetTables.tableId, table.a!)),
    );

    await back(table.a!);

    expect(await labelOf(table.a!)).toBe(label);
  });
});
