import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  activityLog,
  kitchenStations,
  printJobs,
  products,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { CUSTOM_ITEMS_CLASSIFICATION_ID, type Dining } from "@waitron/shared";
import { departments, setDepartmentSalePolicyField } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { createStation } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { attachPrinterToStation } from "./station-printers.js";
import {
  cashPayment,
  inTx,
  provisionBillVenue,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { printedLines } from "./testing/decode-ticket.js";
import { createTable } from "./testing/live-table.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

interface CounterVenue {
  venue: BillVenue;
  counter: ZoneOffers;
  tarta: string;
  stationId: string;
  stationPrinterId: string;
}

/** A Counter whose departments let the till choose eaten here or taken away, with a printing
 * station; the operator is a supervisor unless `role` says otherwise. */
async function counterVenue(role: "supervisor" | "staff" = "supervisor"): Promise<CounterVenue> {
  const venue = await provisionBillVenue(suite.db);
  const made = await inTx(venue, async (tx) => {
    for (const { id } of await tx.select({ id: departments.id }).from(departments))
      await setDepartmentSalePolicyField(tx, id, "dining", "till_choice");
    const counter = await offerProducts(tx);
    const [tarta] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, "Tarta"));
    const station = await createStation(tx, { name: "Pastry" });
    const printer = await createPrinter(tx, {
      name: "Pastry paper",
      transport: "cloud_poll",
      pollId: `pastry-${randomUUID()}`,
    });
    await attachPrinterToStation(tx, { stationId: station.id, printerId: printer.id });
    await setBuiltInRoleForTest(tx, venue.operatorId, role);
    return {
      counter,
      tarta: counter.offerFor(tarta!.id),
      stationId: station.id,
      stationPrinterId: printer.id,
    };
  });
  return { venue, ...made };
}

type CustomWire = {
  custom: { name: unknown; unitPriceGross: unknown; takeawayRateBp: unknown };
  quantity: unknown;
  makeAt?: unknown;
  note?: unknown;
  [key: string]: unknown;
};

const custom = (overrides: Partial<CustomWire["custom"]> = {}, line: Partial<CustomWire> = {}) => ({
  custom: {
    name: "Bottle of Albariño",
    unitPriceGross: "24.50",
    takeawayRateBp: null,
    ...overrides,
  },
  quantity: "1",
  ...line,
});

async function park(v: CounterVenue, lines: unknown[], dining: Dining = "eat_in") {
  const id = randomUUID();
  const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
    id,
    dining,
    zoneId: v.counter.zoneId,
    lines,
  });
  return { id, answer };
}

function linesOf(v: CounterVenue, orderId: string) {
  return v.venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(asc(workingOrderLines.lineNo));
}

async function customProduct(v: CounterVenue, key: string) {
  const [row] = await inTx(v.venue, (tx: Transaction) =>
    tx.select({ id: products.id }).from(products).where(eq(products.customItemKey, key)),
  );
  return row?.id;
}

function activities(v: CounterVenue) {
  return v.venue.db
    .select()
    .from(activityLog)
    .where(eq(activityLog.kind, "order.custom_item_added"));
}

function orderCount(v: CounterVenue): number {
  return v.venue.db.all<{ n: number }>(sql`select count(*) as n from working_orders`)[0]!.n;
}

describe("a custom item parked on the Counter", () => {
  it("a supervisor adds a custom line", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [
      custom(
        { name: "  Bottle   of  Albariño " },
        { quantity: "2", makeAt: v.stationId, note: "Chill it" },
      ),
    ]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [line, ...rest] = await linesOf(v, id);
    expect(rest).toHaveLength(1);
    const unchosen = await customProduct(v, "unchosen");
    expect(unchosen).toEqual(expect.any(String));
    expect(line).toMatchObject({
      name: "Bottle of Albariño",
      descriptions: { "es-ES": "Bottle of Albariño" },
      unitPriceGross: 2450,
      lineTotal: 2450,
      quantity: 1000,
      unitName: null,
      unitPrecision: 0,
      productId: unchosen,
      menuItemId: null,
      menuId: null,
      menuName: null,
      menuVersionId: null,
      offerDepartmentId: null,
      departmentName: null,
      offerCategoryName: null,
      offerUnitName: null,
      offerUnitPrecision: null,
      unitId: null,
      soldInEach: null,
      makeAtStationId: v.stationId,
      note: "Chill it",
      parentLineId: null,
      classification: { reporting: [{ id: CUSTOM_ITEMS_CLASSIFICATION_ID, name: "" }] },
    });
    const logged = await activities(v);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      subjectKind: "working_order",
      subjectId: id,
      personId: v.venue.operatorId,
      data: { lineId: line!.id, unitPriceGross: "24.50", authorizedBy: null },
    });
    expect(JSON.stringify(logged[0]!.data)).not.toContain("Albariño");

    const before = new Set((await v.venue.db.select().from(printJobs)).map((job) => job.id));
    const paid = await cashPayment(v.venue, v.venue.cookie, id, "49.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    v.venue.db.run(
      sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
          where name = 'Counter till'`,
    );
    const printed = await send(v.venue.app, v.venue.cookie, "POST", `/api/sales/${id}/receipt`, {});
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    const jobs = (await v.venue.db.select().from(printJobs)).filter((job) => !before.has(job.id));
    const ticket = jobs
      .filter((job) => job.printerId === v.stationPrinterId)
      .flatMap((job) => printedLines(job.payload));
    const receipt = jobs
      .filter((job) => job.printerId !== v.stationPrinterId && job.kind !== "drawer")
      .flatMap((job) => printedLines(job.payload));
    for (const paper of [ticket, receipt]) {
      const named = paper.filter((printed) => printed.includes("Bottle of Albariño"));
      expect(named, paper.join("\n")).not.toEqual([]);
      for (const printed of named) expect(printed).not.toMatch(/\b(each|ud\.?|uds\.?)\b/i);
    }
    expect(ticket.join("\n")).toMatch(/2\s*(x\s*)?Bottle of Albariño/);
  });

  it("three of one custom item are three portions of one cohort", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [custom({}, { quantity: "3" })]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows.map((row) => [row.quantity, row.lineTotal, row.cohortOrdinal])).toEqual([
      [1000, 2450, 1],
      [1000, 2450, 2],
      [1000, 2450, 3],
    ]);
    expect(new Set(rows.map((row) => row.cohortId)).size).toBe(1);
    expect(rows.every((row) => row.wholePortion)).toBe(true);
    expect(await activities(v)).toHaveLength(1);

    const many = await park(v, [custom({}, { quantity: "100" })]);
    expect(many.answer.status).toBe(400);
    expect(many.answer.json.code).toBe("tab.portions_too_many");
  });

  it("a takeaway custom line lands on its rate's product", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [custom({ takeawayRateBp: 2100 })], "takeaway");
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [line] = await linesOf(v, id);
    expect(line!.productId).toBe(await customProduct(v, "2100"));
    const rates = v.venue.db.all<{ rate: number }>(
      sql`select rate from product_takeaway_vat_rates where product_id = ${line!.productId}`,
    );
    expect(rates).toEqual([{ rate: 2100 }]);

    for (const [rate, dining] of [
      [null, "takeaway"],
      [2100, "eat_in"],
      [1234, "takeaway"],
      ["2100", "takeaway"],
    ] as const) {
      const refused = await park(v, [custom({ takeawayRateBp: rate })], dining);
      expect(refused.answer.status, `${rate} ${dining}`).toBe(400);
      expect(refused.answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "takeawayRateBp" },
      });
    }
  });

  it("a custom line and a menu dish in one basket", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [
      { menuItemId: v.tarta, quantity: "1" },
      custom({ unitPriceGross: "5" }),
    ]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [dish, own] = await linesOf(v, id);
    expect(dish).toMatchObject({
      lineNo: 1,
      name: "Tarta",
      unitPriceGross: 1800,
      lineTotal: 1800,
      menuItemId: v.tarta,
      menuId: expect.any(String),
      offerDepartmentId: expect.any(String),
      soldInEach: true,
    });
    expect(own).toMatchObject({
      lineNo: 2,
      name: "Bottle of Albariño",
      unitPriceGross: 500,
      menuItemId: null,
      menuId: null,
      soldInEach: null,
    });
  });

  it("staff without the permission refuses", async () => {
    const v = await counterVenue("staff");
    const before = orderCount(v);
    const { answer } = await park(v, [custom()]);
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "order.custom_item" },
    });
    expect(orderCount(v)).toBe(before);
    expect(await activities(v)).toEqual([]);
    expect(await customProduct(v, "unchosen")).toBeUndefined();
  });

  it("a table round refuses", async () => {
    const v = await counterVenue();
    const { id: tableId } = await inTx(v.venue, (tx) =>
      createTable(tx, { label: `Mesa ${randomUUID().slice(0, 8)}`, zoneId: v.venue.zoneId }),
    );
    const seated = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/tables/${tableId}/seat`,
      {},
    );
    expect(seated.status).toBe(200);
    const tabId = seated.json.tabId as string;
    await inTx(v.venue, (tx) =>
      VENUE_SERVICE.writePartyAllergy(
        tx,
        seated.json.partyId as string,
        { answer: "none", guests: [] },
        v.venue.operatorId,
      ),
    );
    const ordered = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/parties/${seated.json.partyId as string}/groups`,
      {
        expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, tabId)),
        submissionId: randomUUID(),
        expectedPartyRevision: seated.json.revision,
        groups: [{ lines: [custom()], release: "fire" }],
      },
    );
    expect(ordered.status, JSON.stringify(ordered.json)).toBe(400);
    expect(ordered.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lines" },
    });
    expect(await linesOf(v, tabId)).toEqual([]);
  });

  it("bad fields refuse", async () => {
    const v = await counterVenue();
    const before = orderCount(v);
    const cases: [unknown, string][] = [
      [custom({ name: "   " }), "name"],
      [custom({ name: "x".repeat(61) }), "name"],
      [custom({ name: "Two\nlines" }), "name"],
      [custom({ name: 7 }), "name"],
      [custom({ unitPriceGross: "0" }), "unitPriceGross"],
      [custom({ unitPriceGross: "-1" }), "unitPriceGross"],
      [custom({ unitPriceGross: "1.234" }), "unitPriceGross"],
      [custom({ unitPriceGross: "abc" }), "unitPriceGross"],
      [custom({}, { quantity: "1.5" }), "quantity"],
      [custom({}, { makeAt: randomUUID() }), "makeAt"],
      [custom({}, { extras: [] }), "lines"],
      [custom({}, { options: [] }), "lines"],
      [custom({}, { courseId: null }), "lines"],
      [custom({}, { variantId: randomUUID() }), "lines"],
      [custom({}, { menuVersionId: randomUUID() }), "lines"],
      [custom({}, { menuItemId: v.tarta }), "lines"],
    ];
    for (const [line, field] of cases) {
      const { answer } = await park(v, [line]);
      expect(answer.status, JSON.stringify(line)).toBe(400);
      expect(answer.json, JSON.stringify(line)).toMatchObject({
        code: "management.request_invalid",
        params: { field },
      });
    }
    const sixty = await park(v, [custom({ name: "x".repeat(60) })]);
    expect(sixty.answer.status, JSON.stringify(sixty.answer.json)).toBe(200);
    expect(orderCount(v)).toBe(before + 1);
  });

  it("a custom line naming a station that is no longer active is kept when parked", async () => {
    const v = await counterVenue();
    await inTx(v.venue, (tx) =>
      tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, v.stationId)),
    );
    const { id, answer } = await park(v, [custom({}, { makeAt: v.stationId })]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [line] = await linesOf(v, id);
    expect(line!.makeAtStationId).toBe(v.stationId);

    const menu = await park(v, [
      custom({}, { makeAt: v.stationId }),
      { menuItemId: v.tarta, quantity: "1", makeAt: v.stationId },
    ]);
    expect(menu.answer.status).toBe(409);
    expect(menu.answer.json).toMatchObject({
      code: "route.station_inactive",
      params: { stationId: v.stationId },
    });
    expect(
      await v.venue.db.select().from(workingOrders).where(eq(workingOrders.id, menu.id)),
    ).toEqual([]);
  });
});
