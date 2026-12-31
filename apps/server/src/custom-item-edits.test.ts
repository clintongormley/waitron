import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  activityLog,
  kitchenStations,
  products,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { seedActivityActor } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  departments,
  setDepartmentSalePolicyField,
  setRoutingCell,
  setStationToday,
} from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { createCourse, createStation } from "./kitchen.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { createTable } from "./testing/live-table.js";
import { GIVE_AWAY_REASON, COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { crystallised } from "./testing/bill-discounts.js";
import { offerProducts } from "./testing/zone-offers.js";
import { fireLines } from "./working-order-kitchen-fire.js";
import { readTabLines } from "./stored-order-lines.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

interface Venue {
  venue: BillVenue;
  zoneId: string;
  torte: string;
  stationId: string;
}

async function counterVenue(): Promise<Venue> {
  const venue = await provisionBillVenue(suite.db);
  const made = await inTx(venue, async (tx) => {
    for (const { id } of await tx.select({ id: departments.id }).from(departments))
      await setDepartmentSalePolicyField(tx, id, "dining", "till_choice");
    const [torte] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, TORTE));
    const counter = await offerProducts(tx);
    const station = await createStation(tx, { name: "Pastry" });
    await setBuiltInRoleForTest(tx, venue.operatorId, "supervisor");
    return { zoneId: counter.zoneId, torte: counter.offerFor(torte!.id), stationId: station.id };
  });
  return { venue, ...made };
}

const custom = (name = "Bottle of Albarino", price = "24.50", line: object = {}) => ({
  custom: { name, unitPriceGross: price, takeawayRateBp: null },
  quantity: "1",
  ...line,
});

async function park(v: Venue, lines: unknown[], dining: "eat_in" | "takeaway" = "eat_in") {
  const id = randomUUID();
  const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
    id,
    dining,
    zoneId: v.zoneId,
    lines,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return id;
}

function linesOf(v: Venue, orderId: string) {
  return v.venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(asc(workingOrderLines.lineNo));
}

async function revisionOf(v: Venue, orderId: string): Promise<number> {
  const [order] = await v.venue.db
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return order!.revision;
}

async function save(v: Venue, orderId: string, lines: unknown[]) {
  return send(v.venue.app, v.venue.cookie, "PUT", `/api/working-orders/${orderId}`, {
    dining: "eat_in",
    revision: await revisionOf(v, orderId),
    expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, orderId)),
    lines,
  });
}

async function editLine(v: Venue, orderId: string, lineNo: number, patch: object) {
  return send(
    v.venue.app,
    v.venue.cookie,
    "PUT",
    `/api/working-orders/${orderId}/lines/${lineNo}`,
    {
      revision: await revisionOf(v, orderId),
      expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, orderId)),
      portionLineNos: [],
      ...patch,
    },
  );
}

const resent = (stored: { id: string }, line: object = {}) => ({
  workingOrderLineId: stored.id,
  custom: true,
  quantity: "1",
  ...line,
});

async function fire(v: Venue, orderId: string, lineId: string) {
  const [line] = await v.venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, lineId));
  await inTx(v.venue, (tx) =>
    fireLines(tx, v.venue.cfg, orderId, [
      {
        id: line!.id,
        productId: line!.productId,
        courseId: line!.courseId,
        parentLineId: null,
        note: line!.note,
        quantity: line!.quantity,
        release: true,
      },
    ]),
  );
}

async function adjust(v: Venue, orderId: string, lineId: string, body: object) {
  return send(v.venue.app, v.venue.cookie, "POST", `/api/working-orders/${orderId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(v, orderId),
    expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, orderId)),
    lineId,
    ...body,
  });
}

const pricing = (rows: (typeof workingOrderLines.$inferSelect)[]) =>
  rows.map((row) => ({
    name: row.name,
    productId: row.productId,
    quantity: row.quantity,
    unitPriceGross: row.unitPriceGross,
    lineTotal: row.lineTotal,
    makeAtStationId: row.makeAtStationId,
    note: row.note,
  }));

function customActivities(v: Venue) {
  return v.venue.db
    .select()
    .from(activityLog)
    .where(eq(activityLog.kind, "order.custom_item_added"));
}

describe("raising, lowering and adjusting a stored custom line", () => {
  it("raising an unsent custom line adds portions at the stored price", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(undefined, undefined, { makeAt: v.stationId, note: "Cold" })]);
    const [stored] = await linesOf(v, id);
    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.venue.operatorId, "staff"));

    const saved = await save(v, id, [
      resent(stored!, { quantity: "2", makeAt: v.stationId, note: "Cold" }),
    ]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(pricing(rows)).toEqual(pricing([stored!, stored!]));
    expect(new Set(rows.map((row) => row.cohortId))).toEqual(new Set([stored!.cohortId]));

    const raised = await editLine(v, id, rows[1]!.lineNo, { quantity: "2" });
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    expect(pricing(await linesOf(v, id))).toEqual(pricing([stored!, stored!, stored!]));

    // Lowering: the till sends the rows it keeps.
    const after = await linesOf(v, id);
    const lowered = await save(v, id, [resent(after[0]!, { makeAt: v.stationId, note: "Cold" })]);
    expect(lowered.status, JSON.stringify(lowered.json)).toBe(200);
    expect((await linesOf(v, id)).map((row) => row.id)).toEqual([after[0]!.id]);
    expect(await customActivities(v)).toHaveLength(1);
  });

  it("raising a sent one adds a line at the stored price, no permission needed", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(undefined, undefined, { makeAt: v.stationId })]);
    const [stored] = await linesOf(v, id);
    await fire(v, id, stored!.id);
    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.venue.operatorId, "staff"));

    const raised = await editLine(v, id, stored!.lineNo, { quantity: "2" });
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.id).not.toBe(stored!.id);
    expect(pricing(rows)).toEqual(pricing([stored!, stored!]));
    expect(
      v.venue.db.all<{ station_id: string }>(
        sql`select station_id from ticket_items where working_order_line_id = ${rows[1]!.id}`,
      ),
    ).toEqual([{ station_id: v.stationId }]);
    expect(await customActivities(v)).toHaveLength(1);
  });

  it("raising a comped one charges the extra units in full", async () => {
    const v = await counterVenue();
    // Torte keeps the bill above zero, so the comp does not close it.
    const id = await park(v, [{ menuItemId: v.torte, quantity: "1" }, custom()]);
    const [, stored] = await linesOf(v, id);
    const comped = await adjust(v, id, stored!.id, {
      action: "comp",
      reasonId: await inTx(v.venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
    });
    expect(comped.status, JSON.stringify(comped.json)).toBe(200);
    await crystallised(v.venue, id);
    const [, free] = await linesOf(v, id);
    expect(free).toMatchObject({ unitPriceGross: 0, listUnitPriceGross: 2450 });

    const raised = await editLine(v, id, free!.lineNo, { quantity: "2" });
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({ id: free!.id, unitPriceGross: 0 });
    expect(rows[2]).toMatchObject({
      name: "Bottle of Albarino",
      productId: stored!.productId,
      unitPriceGross: 2450,
      lineTotal: 2450,
      quantity: 1000,
      listUnitPriceGross: null,
    });
  });

  it("a Sent row of two different custom items is refused", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom("Albarino", "24.50"), custom("Cava", "31.00")]);
    const [albarino, cava] = await linesOf(v, id);
    expect(albarino!.productId).toBe(cava!.productId);
    const before = await linesOf(v, id);
    const refused = await editLine(v, id, albarino!.lineNo, {
      quantity: "3",
      portionLineNos: [cava!.lineNo],
    });
    expect(refused.status, JSON.stringify(refused.json)).toBe(400);
    expect(refused.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "portionLineNos" },
    });
    expect(await linesOf(v, id)).toEqual(before);

    // Two portions of one custom item are one row.
    const two = await park(v, [custom("Albarino", "24.50", { quantity: "2" })]);
    const [first, second] = await linesOf(v, two);
    const row = await editLine(v, two, first!.lineNo, {
      quantity: "3",
      portionLineNos: [second!.lineNo],
    });
    expect(row.status, JSON.stringify(row.json)).toBe(200);
    expect(await linesOf(v, two)).toHaveLength(3);
  });

  it("the bill's line read marks custom lines and keeps two items rung apart in different portion groups", async () => {
    const v = await counterVenue();
    const id = await park(v, [
      custom("Albarino", "24.50", { quantity: "2" }),
      custom("Albarino", "24.50"),
    ]);
    const lines = await inTx(v.venue, (tx) => readTabLines(tx, id));
    expect(lines.map((line) => line.custom)).toEqual([true, true, true]);
    const [first, second, other] = lines.map((line) => line.portionGroup);
    expect(first).toEqual(expect.any(String));
    expect(second).toBe(first);
    expect(other).toEqual(expect.any(String));
    expect(other).not.toBe(first);
  });

  it("options or extras on PUT …/lines/:lineNo refuse", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [stored] = await linesOf(v, id);
    const before = await linesOf(v, id);
    for (const [patch, field] of [
      [{ options: [] }, "options"],
      [{ extras: [] }, "extras"],
    ] as const) {
      const refused = await editLine(v, id, stored!.lineNo, patch);
      expect(refused.status, JSON.stringify(refused.json)).toBe(400);
      expect(refused.json).toMatchObject({
        code: "management.request_invalid",
        params: { field },
      });
    }
    expect(await linesOf(v, id)).toEqual(before);
  });

  it("raising a discounted one charges the extra units at the price before the discount", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom("Cava", "31.00")]);
    const [stored] = await linesOf(v, id);
    const discounted = await adjust(v, id, stored!.id, {
      action: "discount_percent",
      percentBp: 1000,
      reasonId: await inTx(v.venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
    });
    expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
    await crystallised(v.venue, id);
    const raised = await editLine(v, id, stored!.lineNo, { quantity: "2" });
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows.map((row) => [row.name, row.unitPriceGross, row.listUnitPriceGross])).toEqual([
      ["Cava", 2790, 3100],
      ["Cava", 3100, null],
    ]);
  });

  it("a sent custom line keeps its own station, switched off since, when raised naming it", async () => {
    const v = await counterVenue();
    const course = await inTx(v.venue, (tx) => createCourse(tx, { name: "Dessert" }));
    for (const route of ["line", "save"] as const) {
      const id = await park(v, [custom(undefined, undefined, { makeAt: v.stationId })]);
      const [stored] = await linesOf(v, id);
      await inTx(v.venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ courseId: course.id })
          .where(eq(workingOrderLines.id, stored!.id)),
      );
      await fire(v, id, stored!.id);
      await deactivatePastry(v);
      const raised =
        route === "line"
          ? await editLine(v, id, stored!.lineNo, { quantity: "2", makeAt: v.stationId })
          : await save(v, id, [resent(stored!, { quantity: "2", makeAt: v.stationId })]);
      expect(raised.status, `${route}: ${JSON.stringify(raised.json)}`).toBe(200);
      expect(pricing(await linesOf(v, id))).toEqual(pricing([stored!, stored!]));
      expect(
        (await linesOf(v, id)).map((line) => line.courseId),
        route,
      ).toEqual([course.id, course.id]);
      await inTx(v.venue, (tx) =>
        tx.update(kitchenStations).set({ active: true }).where(eq(kitchenStations.id, v.stationId)),
      );
    }

    // A station that does not exist is still refused.
    const id = await park(v, [custom(undefined, undefined, { makeAt: v.stationId })]);
    const [stored] = await linesOf(v, id);
    await fire(v, id, stored!.id);
    const fired = await linesOf(v, id);
    const unknown = randomUUID();
    const refused = await editLine(v, id, stored!.lineNo, { quantity: "2", makeAt: unknown });
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toMatchObject({
      code: "route.station_inactive",
      params: { stationId: unknown },
    });
    expect(await linesOf(v, id)).toEqual(fired);
  });

  it("an unsent custom line moves to a station that is switched off, as park allows", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [stored] = await linesOf(v, id);
    await deactivatePastry(v);
    const saved = await save(v, id, [resent(stored!, { makeAt: v.stationId })]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect((await linesOf(v, id))[0]!.makeAtStationId).toBe(v.stationId);
  });

  it("an arrived custom line on a table's bill is raised like any line", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [stored] = await linesOf(v, id);
    const { id: tableId } = await inTx(v.venue, (tx) =>
      createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: v.venue.zoneId }),
    );
    const moved = await send(v.venue.app, v.venue.cookie, "POST", `/api/bills/${id}/move`, {
      to: { tableId },
      partyId: null,
      otherPartyId: null,
      expectedEdits: [await inTx(v.venue, (tx) => readBillEditState(tx, id))],
      submissionId: randomUUID(),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const billId = (moved.json.billId as string | undefined) ?? id;
    const [bill] = await v.venue.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    expect(bill!.partyId).not.toBeNull();
    const [arrived] = await linesOf(v, billId);
    expect(arrived).toMatchObject({ name: stored!.name, unitPriceGross: 2450 });
    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.venue.operatorId, "staff"));
    const raised = await editLine(v, billId, arrived!.lineNo, { quantity: "2" });
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    expect(pricing(await linesOf(v, billId))).toEqual(pricing([arrived!, arrived!]));
    expect(await customActivities(v)).toHaveLength(1);
  });

  it("Cancel item, a comp and a discount work", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(), custom("Cava", "31.00"), custom("Cake", "10.00")]);
    const [albarino, cava, cake] = await linesOf(v, id);
    const comped = await adjust(v, id, albarino!.id, {
      action: "comp",
      reasonId: await inTx(v.venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
    });
    expect(comped.status, JSON.stringify(comped.json)).toBe(200);
    const discounted = await adjust(v, id, cava!.id, {
      action: "discount_percent",
      percentBp: 1000,
      reasonId: await inTx(v.venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
    });
    expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
    await crystallised(v.venue, id);
    const rows = await linesOf(v, id);
    expect(rows.map((row) => [row.name, row.unitPriceGross, row.listUnitPriceGross])).toEqual([
      ["Bottle of Albarino", 0, 2450],
      ["Cava", 2790, 3100],
      ["Cake", 1000, null],
    ]);

    await fire(v, id, cake!.id);
    const cancelled = await cancelItemHttp(
      v.venue.db,
      v.venue.app,
      v.venue.cookie,
      id,
      cake!.lineNo,
    );
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    // An unpaid bill's cancelled dish leaves it; the adjusted custom lines stay as they were.
    expect(pricing(await linesOf(v, id))).toEqual(pricing(rows.slice(0, 2)));
  });
});

async function defaultStation(v: Venue): Promise<string> {
  const [row] = await v.venue.db
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(eq(kitchenStations.isDefault, true));
  return row!.id;
}

/** Every dish of the Counter routed to the default station, which then stops being the default, so a dish sent
 * there has no replacement. */
async function routeAllToDefault(v: Venue): Promise<string> {
  const id = await defaultStation(v);
  await inTx(v.venue, async (tx) => {
    await setRoutingCell(
      tx,
      { row: { kind: "all" }, zoneId: v.zoneId },
      { kind: "station", stationId: id },
    );
    await tx.update(kitchenStations).set({ isDefault: false }).where(eq(kitchenStations.id, id));
  });
  return id;
}

const closeDefault = async (v: Venue) => {
  const id = await routeAllToDefault(v);
  await inTx(v.venue, async (tx) =>
    setStationToday(tx, id, "closed", new Date(), await seedActivityActor(tx)),
  );
  return id;
};

const switchOffDefault = async (v: Venue) => {
  const id = await routeAllToDefault(v);
  await inTx(v.venue, (tx) =>
    tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, id)),
  );
  return id;
};

const deactivatePastry = (v: Venue) =>
  inTx(v.venue, (tx) =>
    tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, v.stationId)),
  );

function deadEndsOfSale(v: Venue, lines: unknown[], workingOrderId?: string) {
  return send(v.venue.app, v.venue.cookie, "POST", "/api/dead-ends/sale", {
    step: "pay",
    zoneId: v.zoneId,
    lines,
    ...(workingOrderId === undefined ? {} : { workingOrderId }),
  });
}

function deadEndsOfOrder(v: Venue, workingOrderId: string) {
  return send(v.venue.app, v.venue.cookie, "POST", "/api/dead-ends/order", { workingOrderId });
}

describe("the kitchen checks and a custom line", () => {
  it("refuse a line of no custom shape, a bad quantity and an id the order does not hold", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [stored] = await linesOf(v, id);
    for (const [line, field] of [
      [{ menuItemId: v.torte, quantity: "1", custom: false }, "lines"],
      [custom(undefined, undefined, { quantity: "1.5", makeAt: v.stationId }), "quantity"],
      [resent({ id: randomUUID() }, { makeAt: v.stationId }), "lines"],
      [resent(stored!, { makeAt: v.stationId, name: "Cheaper" }), "lines"],
      [resent(stored!, { makeAt: v.stationId, unitPriceGross: "1.00" }), "lines"],
      [resent(stored!, { makeAt: v.stationId, menuItemId: v.torte }), "lines"],
    ] as const) {
      const answer = await deadEndsOfSale(v, [line], id);
      expect(answer.status, JSON.stringify(answer.json)).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field },
      });
    }
  });

  it("ask about a stored custom line on its own product, creating none", async () => {
    const v = await counterVenue();
    const id = await park(
      v,
      [
        {
          custom: { name: "Bottle to go", unitPriceGross: "24.50", takeawayRateBp: 2100 },
          quantity: "1",
          makeAt: v.stationId,
        },
      ],
      "takeaway",
    );
    const [stored] = await linesOf(v, id);
    await deactivatePastry(v);
    const fallback = await switchOffDefault(v);
    const hiddenProducts = () =>
      v.venue.db.all<{ key: string }>(
        sql`select custom_item_key as key from products where custom_item_key is not null`,
      );
    const before = hiddenProducts();
    expect(before).toEqual([{ key: "2100" }]);
    const order = await deadEndsOfOrder(v, id);
    expect(order.status, JSON.stringify(order.json)).toBe(200);
    expect(order.json.deadEnds).toEqual([
      expect.objectContaining({ key: stored!.id, name: "Bottle to go", stationId: fallback }),
    ]);
    const sale = await deadEndsOfSale(v, [resent(stored!, { makeAt: v.stationId })], id);
    expect(sale.status, JSON.stringify(sale.json)).toBe(200);
    expect(sale.json.deadEnds).toEqual([
      expect.objectContaining({ key: "0", name: "Bottle to go", stationId: fallback }),
    ]);
    expect(hiddenProducts()).toEqual(before);
  });

  it("ask about a stored custom line only when the order's move to another zone would send it", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom("Stored at Pastry", "5.00", { makeAt: v.stationId })]);
    const [stored] = await linesOf(v, id);
    await deactivatePastry(v);
    const station = await defaultStation(v);
    await inTx(v.venue, (tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "all" }, zoneId: v.venue.zoneId },
        { kind: "station", stationId: station },
      ),
    );
    const fallback = await switchOffDefault(v);
    const toZone = (toZoneId: string) =>
      send(v.venue.app, v.venue.cookie, "POST", "/api/dead-ends/order", {
        workingOrderId: id,
        toZoneId,
      });

    const toTables = await toZone(v.venue.zoneId);
    expect(toTables.status, JSON.stringify(toTables.json)).toBe(200);
    expect(toTables.json.deadEnds).toEqual([
      expect.objectContaining({ key: stored!.id, name: "Stored at Pastry", stationId: fallback }),
    ]);
    const toCounter = await toZone(v.zoneId);
    expect(toCounter.status, JSON.stringify(toCounter.json)).toBe(200);
    expect(toCounter.json.deadEnds).toEqual([]);
  });

  it("skip Nowhere and active-station custom lines", async () => {
    const v = await counterVenue();
    const id = await park(v, [
      custom("Stored nowhere"),
      custom("Stored at Pastry", "5.00", { makeAt: v.stationId }),
    ]);
    const [nowhere, pastry] = await linesOf(v, id);
    const fallback = await closeDefault(v);

    const sale = await deadEndsOfSale(
      v,
      [
        resent(nowhere!),
        { menuItemId: v.torte, quantity: "1" },
        custom("New nowhere"),
        resent(pastry!, { makeAt: v.stationId }),
        custom("New at Pastry", "5.00", { makeAt: v.stationId }),
      ],
      id,
    );
    expect(sale.status, JSON.stringify(sale.json)).toBe(200);
    expect(sale.json.deadEnds).toEqual([
      expect.objectContaining({ key: "1", name: "Torte", stationId: fallback, why: "closed" }),
    ]);

    const order = await deadEndsOfOrder(v, id);
    expect(order.status, JSON.stringify(order.json)).toBe(200);
    expect(order.json.deadEnds).toEqual([]);
  });

  it("the sale's check keeps a stored line's station when the till leaves it out, and Nowhere when it sends null", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom("Stored at Pastry", "5.00", { makeAt: v.stationId })]);
    const [stored] = await linesOf(v, id);
    await deactivatePastry(v);
    const fallback = await switchOffDefault(v);
    const deadEndAt = (key: string) =>
      expect.objectContaining({ key, name: "Stored at Pastry", stationId: fallback });
    const deadEnd = deadEndAt("0");

    const order = await deadEndsOfOrder(v, id);
    expect(order.status, JSON.stringify(order.json)).toBe(200);
    expect(order.json.deadEnds).toEqual([deadEndAt(stored!.id)]);
    for (const [line, expected] of [
      [resent(stored!, { makeAt: v.stationId }), [deadEnd]],
      [resent(stored!), [deadEnd]],
      [resent(stored!, { makeAt: null }), []],
    ] as const) {
      const sale = await deadEndsOfSale(v, [line], id);
      expect(sale.status, JSON.stringify(sale.json)).toBe(200);
      expect(sale.json.deadEnds, JSON.stringify(line)).toEqual(expected);
    }
  });

  it("the sale's check writes no product and looks none up for new custom lines", async () => {
    const v = await counterVenue();
    const other = await inTx(v.venue, (tx) => createStation(tx, { name: "Terrace bar" }));
    await deactivatePastry(v);
    const fallback = await switchOffDefault(v);
    const productRows = () =>
      v.venue.db.all<{ id: string }>(sql`select id from products order by id`);
    const before = productRows();
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    let sale: Awaited<ReturnType<typeof deadEndsOfSale>>;
    try {
      sale = await deadEndsOfSale(v, [
        custom("At the bar", "5.00", { makeAt: other.id }),
        custom("At Pastry", "5.00", { makeAt: v.stationId }),
      ]);
    } finally {
      prepare.mockRestore();
    }
    expect(sale.status, JSON.stringify(sale.json)).toBe(200);
    expect(sale.json.deadEnds).toEqual([
      expect.objectContaining({ key: "1", name: "At Pastry", stationId: fallback }),
    ]);
    expect(productRows()).toEqual(before);
    const lookups = prepare.mock.calls.filter(([text]) => text.includes('"custom_item_key" = ?'));
    expect(lookups).toEqual([]);
  });

  it("checks a custom dish switched to takeaway before asking for its rate", async () => {
    const v = await counterVenue();
    await deactivatePastry(v);
    const fallback = await switchOffDefault(v);
    const basket = {
      zoneId: v.zoneId,
      dining: "takeaway",
      lines: [custom("Soup", "5.00", { makeAt: v.stationId })],
    };
    const check = await send(v.venue.app, v.venue.cookie, "POST", "/api/dead-ends/sale", {
      ...basket,
      step: "pay",
    });
    expect(check.status, JSON.stringify(check.json)).toBe(200);
    expect(check.json.deadEnds).toEqual([
      expect.objectContaining({ name: "Soup", stationId: fallback }),
    ]);
    const save = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
      ...basket,
      id: randomUUID(),
    });
    expect(save.status).toBe(400);
    expect(save.json.params).toEqual({ field: "takeawayRateBp" });
  });

  it("the sale's check refuses a new custom line the send would refuse", async () => {
    const v = await counterVenue();
    for (const [line, field] of [
      [custom(""), "name"],
      [custom("Line\nbreak"), "name"],
      [custom("x".repeat(61)), "name"],
      [custom(undefined, "0.00"), "unitPriceGross"],
      [custom(undefined, "abc"), "unitPriceGross"],
      [custom(undefined, undefined, { makeAt: "pastry" }), "makeAt"],
      [custom(undefined, undefined, { productId: randomUUID() }), "lines"],
      [
        {
          custom: { name: "Rated", unitPriceGross: "5.00", takeawayRateBp: 2100 },
          quantity: "1",
        },
        "takeawayRateBp",
      ],
    ] as const) {
      const answer = await deadEndsOfSale(v, [line]);
      expect(answer.status, JSON.stringify(line)).toBe(400);
      expect(answer.json, JSON.stringify(line)).toEqual({
        code: "management.request_invalid",
        params: { field },
      });
    }
    const named = await deadEndsOfSale(v, [custom("  Two   spaces  ", "5.00", { makeAt: null })]);
    expect(named.status, JSON.stringify(named.json)).toBe(200);
  });

  for (const [how, stop, why] of [
    ["closed", closeDefault, "closed"],
    ["off", switchOffDefault, "switched_off"],
  ] as const) {
    it(`a custom line at a deleted station is asked about like any dish, the default ${how}`, async () => {
      const v = await counterVenue();
      const id = await park(v, [custom("Stored at Pastry", "5.00", { makeAt: v.stationId })]);
      const [stored] = await linesOf(v, id);
      await deactivatePastry(v);
      const fallback = await stop(v);

      const sale = await deadEndsOfSale(
        v,
        [
          resent(stored!, { makeAt: v.stationId }),
          custom("New at Pastry", "5.00", { makeAt: v.stationId }),
        ],
        id,
      );
      expect(sale.status, JSON.stringify(sale.json)).toBe(200);
      expect(sale.json.deadEnds).toEqual([
        expect.objectContaining({
          key: "0",
          name: "Stored at Pastry",
          quantity: "1",
          stationId: fallback,
          why,
        }),
        expect.objectContaining({
          key: "1",
          name: "New at Pastry",
          quantity: "1",
          stationId: fallback,
          why,
        }),
      ]);

      const order = await deadEndsOfOrder(v, id);
      expect(order.status, JSON.stringify(order.json)).toBe(200);
      expect(order.json.deadEnds).toEqual([
        expect.objectContaining({
          key: stored!.id,
          name: "Stored at Pastry",
          stationId: fallback,
          why,
        }),
      ]);
    });
  }
});
