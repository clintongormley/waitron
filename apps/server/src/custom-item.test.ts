import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activityLog,
  floorZones,
  kitchenStations,
  printJobs,
  products,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import {
  createExtraList,
  customItemProduct,
  setTakeawayVatRate,
  writeProductModifiers,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { CUSTOM_ITEMS_CLASSIFICATION_ID, type Dining } from "@waitron/shared";
import {
  departments,
  menuPeriods,
  replaceMenuWeek,
  replaceZoneClosedWeek,
  setDepartmentSalePolicyField,
} from "@waitron/venue-service";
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
import { routingOnce } from "./working-order-kitchen-fire.js";
import { priceOrderLines } from "./working-order-pricing.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
afterEach(() => vi.useRealTimers());

interface CounterVenue {
  venue: BillVenue;
  counter: ZoneOffers;
  torte: string;
  /** Croquettes, offered as an extra on Torte. */
  garnish: { listId: string; productId: string };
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
    const [torte] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, TORTE));
    const [croquettes] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, "Croquettes"));
    const list = await createExtraList(
      tx,
      {
        name: "Garnish",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId: croquettes!.id, maxQuantity: 1, preselected: false, price: "1.00" }],
      },
      venue.cfg.locale,
    );
    await writeProductModifiers(tx, torte!.id, [{ kind: "extras", id: list.id }]);
    const counter = await offerProducts(tx);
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
      torte: counter.offerFor(torte!.id),
      garnish: { listId: list.id, productId: croquettes!.id },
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
    name: "Bottle of Albarino",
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

/** Closes the Counter from 23:30 each night; the clock reads 23:00 until `closeNow` is called. */
async function closingCounter(): Promise<{ v: CounterVenue; closeNow: () => void }> {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-05T23:00:00+02:00") });
  const v = await counterVenue();
  await inTx(v.venue, async (tx) => {
    await seedBusinessDay(tx, { dayCutover: "06:00" });
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, v.counter.zoneId));
    const [period] = await tx
      .select()
      .from(menuPeriods)
      .where(and(eq(menuPeriods.departmentId, zone!.departmentId), eq(menuPeriods.name, "Always")));
    await replaceMenuWeek(
      tx,
      zone!.departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [{ periodId: period!.id, startsAt: "06:00", endsAt: "06:00" }],
      })),
      new Date(),
      1,
    );
    await replaceZoneClosedWeek(
      tx,
      v.counter.zoneId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: [{ startsAt: "23:30", endsAt: "06:00" }],
      })),
      1,
      new Date(),
    );
  });
  return { v, closeNow: () => vi.setSystemTime(new Date("2026-10-05T23:45:00+02:00")) };
}

describe("a custom item parked on the Counter", () => {
  it("a supervisor adds a custom line", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [
      custom(
        { name: "  Bottle   of  Albarino " },
        { quantity: "2", makeAt: v.stationId, note: "Chill it" },
      ),
    ]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [line, ...rest] = await linesOf(v, id);
    expect(rest).toHaveLength(1);
    const unchosen = await customProduct(v, "unchosen");
    expect(unchosen).toEqual(expect.any(String));
    expect(line).toMatchObject({
      name: "Bottle of Albarino",
      descriptions: { "es-ES": "Bottle of Albarino" },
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
    expect(JSON.stringify(logged[0]!.data)).not.toContain("Albarino");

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
    // A stored unit word prints on the ticket ("1 ud x …"); the receipt prints none whether or not
    // the line stores one, so only the ticket can show it is absent.
    expect(ticket, ticket.join("\n")).toContain("Bottle of Albarino × 2");
    expect(receipt, receipt.join("\n")).toContain("Bottle of Albarino × 2               49,00");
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

  it("a basket of custom lines on two rates reads the area's rates no more than one rate does", async () => {
    const v = await counterVenue();
    await inTx(v.venue, async (tx) => {
      await customItemProduct(tx, 2100);
      await customItemProduct(tx, 1000);
    });
    const taxpayerReads = async (lines: unknown[]) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        const { answer } = await park(v, lines, "takeaway");
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        return prepare.mock.calls.filter(([text]) => text.includes('from "taxpayer"')).length;
      } finally {
        prepare.mockRestore();
      }
    };
    const one = await taxpayerReads([custom({ takeawayRateBp: 2100 })]);
    const two = await taxpayerReads([
      custom({ takeawayRateBp: 2100 }),
      custom({ name: "Cava", takeawayRateBp: 1000 }),
    ]);
    expect(one).toBeGreaterThan(0);
    expect(two).toBe(one);
  });

  it("a custom line beside a menu dish reads the area, the receipt languages and the classification no more often than the dish alone", async () => {
    const v = await counterVenue();
    await inTx(v.venue, (tx) => customItemProduct(tx, null));
    const dish = { menuItemId: v.torte, quantity: "1" };
    const reads = (basket: unknown[]) =>
      inTx(v.venue, async (tx: Transaction) => {
        const session = (
          tx as unknown as { session: { prepareQuery: (query: { sql: string }) => unknown } }
        ).session;
        const prepared = vi.spyOn(session, "prepareQuery");
        try {
          await priceOrderLines(
            tx,
            v.venue.cfg,
            randomUUID(),
            basket as Parameters<typeof priceOrderLines>[3],
            v.counter.zoneId,
            undefined,
            "refuse",
            "added",
            undefined,
            routingOnce(tx, new Date()),
            undefined,
            { dining: "eat_in", confirmation: { confirm: () => Promise.resolve(null) } },
          );
          const texts = prepared.mock.calls.map(([query]) => query.sql);
          return {
            area: texts.filter((text) => text.includes('"floor_zones"."paid_when"')).length,
            settings: texts.filter((text) => text.includes('from "settings"')).length,
            categories: texts.filter((text) => text.includes('from "categories"')).length,
          };
        } finally {
          prepared.mockRestore();
        }
      });
    const alone = await reads([dish]);
    expect(alone.area).toBeGreaterThan(0);
    expect(alone.settings).toBeGreaterThan(0);
    expect(alone.categories).toBe(1);
    expect(await reads([dish, custom()])).toEqual(alone);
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
      { menuItemId: v.torte, quantity: "1" },
      custom({ unitPriceGross: "5" }),
    ]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [dish, own] = await linesOf(v, id);
    expect(dish).toMatchObject({
      lineNo: 1,
      name: "Torte",
      unitPriceGross: 1800,
      lineTotal: 1800,
      menuItemId: v.torte,
      menuId: expect.any(String),
      offerDepartmentId: expect.any(String),
      soldInEach: true,
    });
    expect(own).toMatchObject({
      lineNo: 2,
      name: "Bottle of Albarino",
      unitPriceGross: 500,
      menuItemId: null,
      menuId: null,
      soldInEach: null,
    });
  });

  it("lines keep the order the till sent them in, an extra under its dish", async () => {
    const v = await counterVenue();
    const extra = [
      { listId: v.garnish.listId, picks: [{ productId: v.garnish.productId, quantity: 1 }] },
    ];
    const basket = [
      custom({ unitPriceGross: "5" }),
      { menuItemId: v.torte, quantity: "1", extras: extra },
      custom({ name: "Second", unitPriceGross: "2" }),
    ];
    const { id, answer } = await park(v, basket);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows.map((row) => [row.lineNo, row.name])).toEqual([
      [1, "Bottle of Albarino"],
      [2, "Torte"],
      [3, "Croquettes"],
      [4, "Second"],
    ]);
    expect(rows[2]!.parentLineId).toBe(rows[1]!.id);

    const priced = await inTx(v.venue, (tx) =>
      priceOrderLines(
        tx,
        v.venue.cfg,
        randomUUID(),
        basket as Parameters<typeof priceOrderLines>[3],
        v.counter.zoneId,
        undefined,
        "refuse",
        "added",
        undefined,
        routingOnce(tx, new Date()),
        undefined,
        { dining: "eat_in", confirmation: { confirm: () => Promise.resolve(null) } },
      ),
    );
    expect(priced.gross.lines.map((line) => [line.lineNo, line.name, line.parentLineNo])).toEqual([
      [1, "Bottle of Albarino", null],
      [2, "Torte", null],
      [3, "Croquettes", 2],
      [4, "Second", null],
    ]);
    expect(priced.lineRows.map((row) => row.lineNo)).toEqual([1, 2, 3, 4]);
    expect(priced.gross.total).toBe("26.00");
  });

  it.each(["supervisor", "staff"] as const)(
    "a custom line is refused outside a Counter, whoever asks (%s)",
    async (role) => {
      const v = await counterVenue(role);
      const id = randomUUID();
      const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
        id,
        dining: "eat_in",
        zoneId: v.venue.zoneId,
        lines: [custom()],
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "lines" },
      });
      expect(await v.venue.db.select().from(workingOrders).where(eq(workingOrders.id, id))).toEqual(
        [],
      );
    },
  );

  it("a basket of custom lines alone is refused while the Counter is closed, as a menu dish is", async () => {
    const { v, closeNow } = await closingCounter();
    closeNow();
    const confirmations = () =>
      v.venue.db
        .select()
        .from(activityLog)
        .where(eq(activityLog.kind, "zone.closed_action_confirmed"));
    const answers = async (lines: unknown[]) => {
      const seen: unknown[] = [];
      for (const closedZoneId of [undefined, v.venue.zoneId, v.counter.zoneId]) {
        const id = randomUUID();
        const before = (await confirmations()).length;
        const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
          id,
          dining: "eat_in",
          zoneId: v.counter.zoneId,
          lines,
          ...(closedZoneId === undefined ? {} : { closedZoneId }),
        });
        const stored = await v.venue.db
          .select()
          .from(workingOrders)
          .where(eq(workingOrders.id, id));
        seen.push([
          answer.status,
          answer.json.code ?? null,
          stored.length,
          (await confirmations()).length - before,
        ]);
      }
      return seen;
    };
    const expected = [
      [409, "service_zone.closed", 0, 0],
      [409, "service_zone.closed", 0, 0],
      [200, null, 1, 1],
    ];
    expect(await answers([custom()])).toEqual(expected);
    expect(await activities(v)).toHaveLength(1);
    expect(await answers([{ menuItemId: v.torte, quantity: "1" }])).toEqual(expected);
  });

  it("a custom line saved beside extras added to a stored dish is refused while the Counter is closed, as a new dish is", async () => {
    const { v, closeNow } = await closingCounter();
    const { id, answer } = await park(v, [{ menuItemId: v.torte, quantity: "1" }]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [torte] = await linesOf(v, id);
    closeNow();
    const withExtra = {
      workingOrderLineId: torte!.id,
      menuItemId: v.torte,
      quantity: "1",
      extras: [
        { listId: v.garnish.listId, picks: [{ productId: v.garnish.productId, quantity: 1 }] },
      ],
    };
    for (const added of [custom(), { menuItemId: v.torte, quantity: "1" }]) {
      const refused = await save(v, id, [withExtra, added]);
      expect(refused.status, JSON.stringify(refused.json)).toBe(409);
      expect(refused.json.code).toBe("service_zone.closed");
      expect(await linesOf(v, id)).toHaveLength(1);
    }
    expect(await activities(v)).toEqual([]);
    const extraOnly = await save(v, id, [withExtra]);
    expect(extraOnly.status, JSON.stringify(extraOnly.json)).toBe(200);
    expect(await linesOf(v, id)).toHaveLength(2);
  });

  it("raising an unsent custom line is refused while the Counter is closed, as raising a menu dish is", async () => {
    const { v, closeNow } = await closingCounter();
    // Two of one custom item park as two portion rows.
    const parked = async () => {
      const { id, answer } = await park(v, [
        { menuItemId: v.torte, quantity: "1" },
        custom({}, { quantity: "2" }),
      ]);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [torte, first, second] = await linesOf(v, id);
      return { id, torte: torte!, first: first!, second: second! };
    };
    type Parked = Awaited<ReturnType<typeof parked>>;
    const withExtra = (torte: { id: string }) => ({
      ...keepTorte(torte, v),
      extras: [
        { listId: v.garnish.listId, picks: [{ productId: v.garnish.productId, quantity: 1 }] },
      ],
    });
    const shapes: Record<string, (o: Parked) => unknown[]> = {
      customRaised: (o) => [
        keepTorte(o.torte, v),
        resent(o.first, { quantity: "2" }),
        resent(o.second),
      ],
      extrasAndCustomRaised: (o) => [
        withExtra(o.torte),
        resent(o.first, { quantity: "2" }),
        resent(o.second),
      ],
      dishRaised: (o) => [
        { ...keepTorte(o.torte, v), quantity: "2" },
        resent(o.first),
        resent(o.second),
      ],
    };
    const raising = new Map<string, Parked>();
    for (const name of Object.keys(shapes)) raising.set(name, await parked());
    const lowered = await parked();
    const extrasOnly = await parked();
    closeNow();

    const answers: Record<string, unknown[]> = {};
    for (const [name, shape] of Object.entries(shapes)) {
      const order = raising.get(name)!;
      const before = await linesOf(v, order.id);
      const seen: unknown[] = [];
      for (const closedZoneId of [undefined, v.venue.zoneId, v.counter.zoneId]) {
        const answer = await save(
          v,
          order.id,
          shape(order),
          "eat_in",
          closedZoneId === undefined ? {} : { closedZoneId },
        );
        const unchanged = JSON.stringify(await linesOf(v, order.id)) === JSON.stringify(before);
        seen.push([answer.status, answer.json.code ?? null, unchanged]);
      }
      answers[name] = seen;
    }
    const expected = [
      [409, "service_zone.closed", true],
      [409, "service_zone.closed", true],
      [200, null, false],
    ];
    expect(answers).toEqual({
      customRaised: expected,
      extrasAndCustomRaised: expected,
      dishRaised: expected,
    });

    const lower = await save(v, lowered.id, [keepTorte(lowered.torte, v), resent(lowered.first)]);
    expect(lower.status, JSON.stringify(lower.json)).toBe(200);
    expect(await linesOf(v, lowered.id)).toHaveLength(2);
    const extras = await save(v, extrasOnly.id, [
      withExtra(extrasOnly.torte),
      resent(extrasOnly.first),
      resent(extrasOnly.second),
    ]);
    expect(extras.status, JSON.stringify(extras.json)).toBe(200);
    expect(await linesOf(v, extrasOnly.id)).toHaveLength(4);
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
      createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: v.venue.zoneId }),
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
      [custom({}, { extras: [] }), "lines"],
      [custom({}, { options: [] }), "lines"],
      [custom({}, { courseId: null }), "lines"],
      [custom({}, { variantId: randomUUID() }), "lines"],
      [custom({}, { menuVersionId: randomUUID() }), "lines"],
      [custom({}, { menuItemId: v.torte }), "lines"],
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

  it("a station that does not exist is refused as it is for a menu dish", async () => {
    const v = await counterVenue();
    const before = orderCount(v);
    const unknown = randomUUID();
    for (const line of [
      { menuItemId: v.torte, quantity: "1", makeAt: unknown },
      custom({}, { makeAt: unknown }),
    ]) {
      const { answer } = await park(v, [line]);
      expect(answer.status, JSON.stringify(line)).toBe(409);
      expect(answer.json, JSON.stringify(line)).toMatchObject({
        code: "route.station_inactive",
        params: { stationId: unknown },
      });
    }
    expect(orderCount(v)).toBe(before);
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
      { menuItemId: v.torte, quantity: "1", makeAt: v.stationId },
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

/** The custom line's default typed name. */
const bottle = custom().custom.name;

async function save(
  v: CounterVenue,
  orderId: string,
  lines: unknown[],
  dining: Dining = "eat_in",
  body: Record<string, unknown> = {},
) {
  const [order] = await v.venue.db
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return send(v.venue.app, v.venue.cookie, "PUT", `/api/working-orders/${orderId}`, {
    dining,
    revision: order!.revision,
    expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, orderId)),
    lines,
    ...body,
  });
}

function payWalkUp(
  v: CounterVenue,
  id: string,
  lines: unknown[],
  dining: Dining,
  tendered: string,
) {
  return send(v.venue.app, v.venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered,
    dining,
    basket: { zoneId: v.counter.zoneId, lines },
  });
}

function filedLines(v: CounterVenue, workingOrderId: string) {
  return v.venue.db.all<{
    name: string;
    line_gross: number;
    product_id: string;
    vat_rate: number;
  }>(
    sql`select sl.name, sl.line_gross, sl.product_id, sl.vat_rate from sale_lines sl
        join sales s on s.id = sl.sale_id
        where s.working_order_id = ${workingOrderId}
        order by sl.line_no`,
  );
}

function filedBands(v: CounterVenue, workingOrderId: string) {
  const [sale] = v.venue.db.all<{ vat_breakdown: string }>(
    sql`select vat_breakdown from sales where working_order_id = ${workingOrderId}`,
  );
  return (JSON.parse(sale!.vat_breakdown) as { rate: string; base: string; tax: string }[])
    .map(({ rate, base, tax }) => ({ rate, base, tax }))
    .sort((a, b) => a.rate.localeCompare(b.rate));
}

async function defaultStation(v: CounterVenue): Promise<string> {
  const [row] = await v.venue.db
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(eq(kitchenStations.isDefault, true));
  return row!.id;
}

function ticketStations(v: CounterVenue, workingOrderId: string) {
  return v.venue.db.all<{ station_id: string }>(
    sql`select ti.station_id from ticket_items ti
        join working_order_lines l on l.id = ti.working_order_line_id
        where l.working_order_id = ${workingOrderId}`,
  );
}

const deactivate = (v: CounterVenue) =>
  inTx(v.venue, (tx) =>
    tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, v.stationId)),
  );

describe("a custom item saved onto an order or rung up at the Counter's payment", () => {
  it("saving a parked order adds one", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [{ menuItemId: v.torte, quantity: "1" }]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [torte] = await linesOf(v, id);

    const named = await save(v, id, [custom({}, { workingOrderLineId: torte!.id })]);
    expect(named.status, JSON.stringify(named.json)).toBe(400);
    expect(named.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lines" },
    });
    expect(await linesOf(v, id)).toHaveLength(1);

    const saved = await save(v, id, [
      { workingOrderLineId: torte!.id, menuItemId: v.torte, quantity: "1" },
      custom({}, { quantity: "2", note: "Chill it" }),
    ]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows.map((row) => [row.name, row.unitPriceGross, row.productId])).toEqual([
      ["Torte", torte!.unitPriceGross, torte!.productId],
      [bottle, 2450, await customProduct(v, "unchosen")],
      [bottle, 2450, await customProduct(v, "unchosen")],
    ]);
    expect(rows[1]).toMatchObject({ menuItemId: null, note: "Chill it", unitName: null });
    const logged = await activities(v);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      subjectId: id,
      personId: v.venue.operatorId,
      data: { lineId: rows[1]!.id, unitPriceGross: "24.50", authorizedBy: null },
    });
  });

  it("saving onto a parked takeaway order asks the custom line's rate", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [{ menuItemId: v.torte, quantity: "1" }], "takeaway");
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [torte] = await linesOf(v, id);
    const keep = { workingOrderLineId: torte!.id, menuItemId: v.torte, quantity: "1" };

    const unasked = await save(v, id, [keep, custom()], "takeaway");
    expect(unasked.status, JSON.stringify(unasked.json)).toBe(400);
    expect(unasked.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "takeawayRateBp" },
    });
    expect(await linesOf(v, id)).toHaveLength(1);

    const rated = await save(v, id, [keep, custom({ takeawayRateBp: 2100 })], "takeaway");
    expect(rated.status, JSON.stringify(rated.json)).toBe(200);
    const [, added] = await linesOf(v, id);
    expect(added).toMatchObject({ name: bottle, productId: await customProduct(v, "2100") });
  });

  it("saving one onto an order without the permission refuses", async () => {
    const v = await counterVenue("staff");
    const { id, answer } = await park(v, [{ menuItemId: v.torte, quantity: "1" }]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [torte] = await linesOf(v, id);
    const saved = await save(v, id, [
      { workingOrderLineId: torte!.id, menuItemId: v.torte, quantity: "1" },
      custom(),
    ]);
    expect(saved.status).toBe(403);
    expect(saved.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "order.custom_item" },
    });
    expect(await linesOf(v, id)).toHaveLength(1);
  });

  it("a custom line saved onto a table's bill is refused", async () => {
    const v = await counterVenue();
    const { id: tableId } = await inTx(v.venue, (tx) =>
      createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: v.venue.zoneId }),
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
    const saved = await save(v, tabId, [custom()]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(400);
    expect(saved.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lines" },
    });
    expect(await linesOf(v, tabId)).toEqual([]);
    expect(await activities(v)).toEqual([]);
  });

  it("the Counter's pay files it", async () => {
    const v = await counterVenue();
    await inTx(v.venue, async (tx) => {
      const [row] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.name, TORTE));
      await setTakeawayVatRate(tx, row!.id, "10.00");
    });

    const eaten = randomUUID();
    const here = await payWalkUp(
      v,
      eaten,
      [custom(), { menuItemId: v.torte, quantity: "1" }],
      "eat_in",
      "100.00",
    );
    expect(here.status, JSON.stringify(here.json)).toBe(200);
    const [hereBottle, hereTorte] = filedLines(v, eaten);
    expect(hereBottle).toEqual({
      name: bottle,
      line_gross: 2450,
      product_id: await customProduct(v, "unchosen"),
      vat_rate: 1000,
    });
    expect(hereTorte).toMatchObject({ name: "Torte", line_gross: 1800, vat_rate: 1000 });
    expect(filedBands(v, eaten)).toEqual([{ rate: "10.00", base: "38.63", tax: "3.87" }]);
    expect(await activities(v)).toHaveLength(1);

    const away = randomUUID();
    const taken = await payWalkUp(
      v,
      away,
      [custom({ takeawayRateBp: 2100 }), { menuItemId: v.torte, quantity: "1" }],
      "takeaway",
      "100.00",
    );
    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    const [filedBottle, filedTorte] = filedLines(v, away);
    expect(filedBottle).toEqual({
      name: bottle,
      line_gross: 2450,
      product_id: await customProduct(v, "2100"),
      vat_rate: 2100,
    });
    expect(filedTorte).toMatchObject({ name: "Torte", line_gross: 1800, vat_rate: 1000 });
    expect(filedBands(v, away)).toEqual([
      { rate: "10.00", base: "16.36", tax: "1.64" },
      { rate: "21.00", base: "20.25", tax: "4.25" },
    ]);
  });

  it("the Counter's pay onto a parked order files one added there", async () => {
    const v = await counterVenue();
    const { id, answer } = await park(v, [{ menuItemId: v.torte, quantity: "1" }]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [torte] = await linesOf(v, id);
    const [order] = await v.venue.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, id));
    const paid = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "100.00",
        dining: "eat_in",
        expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, id)),
        basket: {
          zoneId: v.counter.zoneId,
          revision: order!.revision,
          lines: [{ workingOrderLineId: torte!.id, menuItemId: v.torte, quantity: "1" }, custom()],
        },
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(filedLines(v, id).map((line) => [line.name, line.vat_rate])).toEqual([
      ["Torte", 1000],
      [bottle, 1000],
    ]);
    expect(await activities(v)).toHaveLength(1);
  });

  it("a custom line naming a station that is no longer active is kept and follows normal routing", async () => {
    const v = await counterVenue();
    await deactivate(v);
    const fallback = await defaultStation(v);
    expect(fallback).not.toBe(v.stationId);

    // On a save, then on Place.
    const { id, answer } = await park(v, [{ menuItemId: v.torte, quantity: "1" }]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [torte] = await linesOf(v, id);
    const saved = await save(v, id, [
      { workingOrderLineId: torte!.id, menuItemId: v.torte, quantity: "1" },
      custom({}, { makeAt: v.stationId }),
    ]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const [, kept] = await linesOf(v, id);
    expect(kept!.makeAtStationId).toBe(v.stationId);
    const placed = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/working-orders/${id}/place`,
      {
        expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, id)),
      },
    );
    expect(placed.status, JSON.stringify(placed.json)).toBe(200);
    const [, afterPlace] = await linesOf(v, id);
    expect(afterPlace!.makeAtStationId).toBe(v.stationId);
    expect(
      v.venue.db.all<{ station_id: string }>(
        sql`select station_id from ticket_items where working_order_line_id = ${kept!.id}`,
      ),
    ).toEqual([{ station_id: fallback }]);

    // On the payment, whose `invalidMakeAt: "ignore"` must not turn it into Nowhere.
    const walkUp = randomUUID();
    const paid = await payWalkUp(
      v,
      walkUp,
      [custom({}, { makeAt: v.stationId })],
      "eat_in",
      "24.50",
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [line] = await linesOf(v, walkUp);
    expect(line!.makeAtStationId).toBe(v.stationId);
    expect(ticketStations(v, walkUp)).toEqual([{ station_id: fallback }]);
  });
});

/** A Counter order parked with Torte and one custom line made at the Pastry station. */
async function parkedWithCustom(v: CounterVenue, dining: Dining = "eat_in") {
  const takeawayRateBp = dining === "takeaway" ? 2100 : null;
  const { id, answer } = await park(
    v,
    [
      { menuItemId: v.torte, quantity: "1" },
      custom({ takeawayRateBp }, { makeAt: v.stationId, note: "Chill it" }),
    ],
    dining,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const [torte, stored] = await linesOf(v, id);
  return { id, torte: torte!, stored: stored! };
}

async function revisionOf(v: CounterVenue, orderId: string): Promise<number> {
  const [order] = await v.venue.db
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return order!.revision;
}

const keepTorte = (torte: { id: string }, v: CounterVenue) => ({
  workingOrderLineId: torte.id,
  menuItemId: v.torte,
  quantity: "1",
});

const resent = (stored: { id: string }, line: Record<string, unknown> = {}) => ({
  workingOrderLineId: stored.id,
  custom: true,
  quantity: "1",
  ...line,
});

describe("a stored custom line reopened and saved again", () => {
  it("a parked order with a custom line reopens", async () => {
    const v = await counterVenue();
    const { id, stored } = await parkedWithCustom(v);
    const read = await send(v.venue.app, v.venue.cookie, "GET", `/api/working-orders/${id}`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const lines = read.json.lines as Record<string, unknown>[];
    expect(lines[0]).toMatchObject({ menuItemId: v.torte });
    expect(lines[1]).toEqual({
      workingOrderLineId: stored.id,
      custom: true,
      productId: await customProduct(v, "unchosen"),
      name: bottle,
      unitPriceGross: "24.50",
      quantity: "1.000",
      makeAt: v.stationId,
      note: "Chill it",
    });

    // Taken away on its rate's product, the answer still carries no rate.
    const away = await park(v, [custom({ takeawayRateBp: 2100 })], "takeaway");
    expect(away.answer.status, JSON.stringify(away.answer.json)).toBe(200);
    const [awayLine] = await linesOf(v, away.id);
    const awayRead = await send(
      v.venue.app,
      v.venue.cookie,
      "GET",
      `/api/working-orders/${away.id}`,
    );
    expect(awayRead.status, JSON.stringify(awayRead.json)).toBe(200);
    expect(awayRead.json.lines).toEqual([
      {
        workingOrderLineId: awayLine!.id,
        custom: true,
        productId: await customProduct(v, "2100"),
        name: bottle,
        unitPriceGross: "24.50",
        quantity: "1.000",
        makeAt: null,
      },
    ]);
  });

  it("one sent unpaid reopens through /placed", async () => {
    const v = await counterVenue();
    const { id, stored } = await parkedWithCustom(v);
    const placed = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/working-orders/${id}/place`,
      { expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, id)) },
    );
    expect(placed.status, JSON.stringify(placed.json)).toBe(200);
    const read = await send(v.venue.app, v.venue.cookie, "GET", `/api/working-orders/${id}/placed`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect((read.json.lines as unknown[])[1]).toEqual({
      workingOrderLineId: stored.id,
      custom: true,
      productId: await customProduct(v, "unchosen"),
      name: bottle,
      unitPriceGross: "24.50",
      quantity: "1.000",
      makeAt: v.stationId,
      note: "Chill it",
    });
  });

  it("re-sent with the new-line shape beside its id, or with a changed name or price, refuses", async () => {
    const v = await counterVenue();
    const { id, torte, stored } = await parkedWithCustom(v);
    const before = await linesOf(v, id);
    const revision = await revisionOf(v, id);
    for (const line of [
      custom({ name: "Cheaper", unitPriceGross: "1.00" }, { workingOrderLineId: stored.id }),
      resent(stored, { unitPriceGross: "1.00" }),
      resent(stored, { name: "Cheaper" }),
      resent(stored, { takeawayRateBp: 2100 }),
      resent(stored, { menuItemId: v.torte }),
    ]) {
      const saved = await save(v, id, [keepTorte(torte, v), line]);
      expect(saved.status, JSON.stringify(saved.json)).toBe(400);
      expect(saved.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "lines" },
      });
    }
    expect(await linesOf(v, id)).toEqual(before);
    expect(await revisionOf(v, id)).toBe(revision);
  });

  it("without its id it is new and needs the permission", async () => {
    const v = await counterVenue();
    const { id, torte, stored } = await parkedWithCustom(v);
    const before = await linesOf(v, id);

    // The stored shape without its id names nothing to keep, and carries no price to add.
    const unnamed = await save(v, id, [
      keepTorte(torte, v),
      { custom: true, quantity: "1", makeAt: v.stationId, note: "Chill it" },
    ]);
    expect(unnamed.status, JSON.stringify(unnamed.json)).toBe(400);
    expect(unnamed.json).toMatchObject({ params: { field: "lines" } });

    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.venue.operatorId, "staff"));
    const asNew = custom({}, { makeAt: v.stationId, note: "Chill it" });
    const refused = await save(v, id, [keepTorte(torte, v), asNew]);
    expect(refused.status, JSON.stringify(refused.json)).toBe(403);
    expect(refused.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "order.custom_item" },
    });
    expect(await linesOf(v, id)).toEqual(before);

    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.venue.operatorId, "supervisor"));
    const added = await save(v, id, [keepTorte(torte, v), asNew]);
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.id).not.toBe(stored.id);
    expect(await activities(v)).toHaveLength(2);
  });

  it("custom: true naming a menu dish's id, or a menu line naming a custom line's id, refuses", async () => {
    const v = await counterVenue();
    const { id, torte, stored } = await parkedWithCustom(v);
    const before = await linesOf(v, id);
    for (const lines of [
      [resent(torte), resent(stored, { makeAt: v.stationId, note: "Chill it" })],
      [keepTorte(torte, v), { workingOrderLineId: stored.id, menuItemId: v.torte, quantity: "1" }],
      [keepTorte(torte, v), resent({ id: randomUUID() })],
      [keepTorte(torte, v), resent(stored), resent(stored)],
    ]) {
      const saved = await save(v, id, lines);
      expect(saved.status, JSON.stringify(saved.json)).toBe(400);
      expect(saved.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "lines" },
      });
    }
    expect(await linesOf(v, id)).toEqual(before);
  });

  it("a note and a station change save", async () => {
    const v = await counterVenue();
    const { id, torte, stored } = await parkedWithCustom(v);
    const saved = await save(v, id, [
      keepTorte(torte, v),
      resent(stored, { makeAt: null, note: "No ice" }),
    ]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const [, line, ...rest] = await linesOf(v, id);
    expect(rest).toEqual([]);
    expect(line).toEqual({ ...stored, note: "No ice", makeAtStationId: null });
    expect(await activities(v)).toHaveLength(1);
  });

  it("leaving it out removes it", async () => {
    const v = await counterVenue();
    const { id, torte } = await parkedWithCustom(v);
    const saved = await save(v, id, [keepTorte(torte, v)]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect((await linesOf(v, id)).map((row) => row.id)).toEqual([torte.id]);
  });

  it("an unchanged save writes nothing", async () => {
    const v = await counterVenue();
    const { id, torte, stored } = await parkedWithCustom(v);
    const before = await linesOf(v, id);
    const revision = await revisionOf(v, id);
    const saved = await save(v, id, [
      keepTorte(torte, v),
      resent(stored, { makeAt: v.stationId, note: "Chill it" }),
    ]);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json).toEqual({ revision });
    expect(await revisionOf(v, id)).toBe(revision);
    expect(await linesOf(v, id)).toEqual(before);
  });

  it("a walk-up payment naming a stored custom line refuses and writes nothing", async () => {
    const v = await counterVenue();
    const { stored } = await parkedWithCustom(v);
    const before = orderCount(v);
    const walkUp = randomUUID();
    const refused = await payWalkUp(v, walkUp, [resent(stored)], "eat_in", "100.00");
    expect(refused.status, JSON.stringify(refused.json)).toBe(400);
    expect(refused.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lines" },
    });
    expect(orderCount(v)).toBe(before);
    expect(await linesOf(v, walkUp)).toEqual([]);
  });

  it.each([
    ["eat_in", 1000],
    ["takeaway", 2100],
  ] as const)(
    "paying a reopened %s order files the stored price and rate",
    async (dining, rate) => {
      const v = await counterVenue();
      const { id, torte, stored } = await parkedWithCustom(v, dining);
      const paid = await send(
        v.venue.app,
        v.venue.cookie,
        "POST",
        `/api/working-orders/${id}/payments`,
        {
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "100.00",
          dining,
          expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, id)),
          basket: {
            zoneId: v.counter.zoneId,
            revision: await revisionOf(v, id),
            lines: [keepTorte(torte, v), resent(stored, { makeAt: v.stationId, note: "Chill it" })],
          },
        },
      );
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(filedLines(v, id).map((line) => [line.name, line.line_gross, line.vat_rate])).toEqual([
        ["Torte", torte.unitPriceGross, 1000],
        [bottle, 2450, rate],
      ]);
      expect(await activities(v)).toHaveLength(1);
    },
  );
});
