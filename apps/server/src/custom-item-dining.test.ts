import { setDining } from "./testing/takeaway-menu.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { products, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { customItemProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Dining } from "@waitron/shared";
import {
  createDepartment,
  departments,
  setDepartmentSalePolicyField,
  writePartyAllergy,
} from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { chooseCustomItemRates } from "./custom-item.js";
import { stringifyMasked } from "./log-personal-data.js";
import { seatTable } from "./parties.js";
import { billActionBody } from "./testing/bill-action-fixture.js";
import { writeGroupedLines } from "./testing/grouped-counter-order.js";
import {
  cashPayment,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { createTable } from "./testing/live-table.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

interface Venue {
  venue: BillVenue;
  counter: ZoneOffers;
  torte: string;
  torteProduct: string;
}

/** A Counter whose departments let the till choose eaten here or taken away; the operator is a
 * supervisor. */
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
    await setBuiltInRoleForTest(tx, venue.operatorId, "supervisor");
    return { counter, torte: counter.offerFor(torte!.id), torteProduct: torte!.id };
  });
  return { venue, ...made };
}

const custom = (name = "Bottle of Albarino") => ({
  custom: { name, unitPriceGross: "24.50", takeawayRateBp: null },
  quantity: "1",
});

async function park(v: Venue, lines: unknown[]): Promise<string> {
  const id = randomUUID();
  const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
    id,
    dining: "eat_in",
    zoneId: v.counter.zoneId,
    lines,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return id;
}

async function orderOf(v: Venue, id: string): Promise<{ dining: Dining; revision: number }> {
  const [row] = await v.venue.db
    .select({ dining: workingOrders.dining, revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, id));
  return row!;
}

function linesOf(v: Venue, id: string) {
  return v.venue.db
    .select({ id: workingOrderLines.id, productId: workingOrderLines.productId })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id))
    .orderBy(asc(workingOrderLines.lineNo));
}

/** The order and its lines' products, read after a request has finished. */
async function stored(v: Venue, id: string) {
  return { order: await orderOf(v, id), lines: await linesOf(v, id) };
}

async function customProduct(v: Venue, key: string): Promise<string | undefined> {
  const [row] = await v.venue.db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.customItemKey, key));
  return row?.id;
}

async function switchTo(
  v: Venue,
  id: string,
  dining: Dining,
  customItemRates?: { lineId: string; takeawayRateBp: unknown }[],
) {
  return send(v.venue.app, v.venue.cookie, "PUT", `/api/working-orders/${id}/dining`, {
    dining,
    revision: (await orderOf(v, id)).revision,
    expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, id)),
    ...(customItemRates === undefined ? {} : { customItemRates }),
  });
}

function partyOf(v: Venue, id: string): string {
  return v.venue.db.all<{ party_id: string }>(
    sql`select party_id from working_orders where id = ${id}`,
  )[0]!.party_id;
}

function filedLines(v: Venue, workingOrderId: string) {
  return v.venue.db.all<{ product_id: string; vat_rate: number }>(
    sql`select sl.product_id, sl.vat_rate from sale_lines sl
        join sales s on s.id = sl.sale_id
        where s.working_order_id = ${workingOrderId}
        order by sl.line_no`,
  );
}

function filedBands(v: Venue, workingOrderId: string) {
  const [sale] = v.venue.db.all<{ vat_breakdown: string }>(
    sql`select vat_breakdown from sales where working_order_id = ${workingOrderId}`,
  );
  return (JSON.parse(sale!.vat_breakdown) as { rate: string; base: string; tax: string }[]).map(
    ({ rate, base, tax }) => ({ rate, base, tax }),
  );
}

const refusedField = { code: "management.request_invalid", params: { field: "customItemRates" } };

describe("switching an order with custom items to takeaway", () => {
  it("asks for the rate of an unsent custom item moved from a table to Counter", async () => {
    const v = await counterVenue();
    const { app, cookie, db, cfg, operatorId } = v.venue;
    const { partyId, tabId } = await inTx(v.venue, async (tx) => {
      const tables = await offerProducts(tx, { zone: "tables" });
      const table = await createTable(tx, { label: "Lunch", zoneId: tables.zoneId });
      return seatTable(tx, cfg, { tableId: table.id, guestCount: null, operatorId });
    });
    const added = await send(app, cookie, "POST", `/api/parties/${partyId}/drafts/custom-item`, {
      billId: tabId,
      submissionId: randomUUID(),
      expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, tabId)),
      custom: custom().custom,
      makeAt: null,
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    const lineId = (added.json.draft as { lines: { id: string }[] }).lines[0]!.id;
    const path = `/api/bills/${tabId}/move`;
    const moved = await send(
      app,
      cookie,
      "POST",
      path,
      await observedMoveBillBody(db, path, {
        partyId,
        expectedPartyRevision: await partyRevisionOf(v.venue, tabId),
        to: { counter: { zoneId: v.counter.zoneId } },
      }),
    );
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const asked = await switchTo(v, tabId, "takeaway");
    expect(stringifyMasked(asked.json)).not.toContain("Bottle of Albarino");
    expect(asked.json).toMatchObject({
      code: "order.custom_item_rate_required",
      params: {
        lineIds: [lineId],
        draftItems: [{ lineId, displayName: "Bottle of Albarino", price: "24.50" }],
      },
    });
    const rated = await switchTo(v, tabId, "takeaway", [{ lineId, takeawayRateBp: 2100 }]);
    expect(rated.status, JSON.stringify(rated.json)).toBe(200);
    expect(
      db.all(sql`select custom_product_id from order_draft_lines where id = ${lineId}`),
    ).toEqual([{ custom_product_id: await customProduct(v, "2100") }]);
  });

  it("switching asks for the unchosen items", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(), { menuItemId: v.torte, quantity: "1" }, custom("Cava")]);
    const [bottle, torte, cava] = await linesOf(v, id);
    const unchosen = await customProduct(v, "unchosen");
    expect([bottle!.productId, cava!.productId]).toEqual([unchosen, unchosen]);
    const before = await stored(v, id);

    const asked = await switchTo(v, id, "takeaway");
    expect(asked.status).toBe(409);
    expect(asked.json).toEqual({
      code: "order.custom_item_rate_required",
      params: { workingOrderId: id, lineIds: [bottle!.id, cava!.id] },
    });
    expect(await stored(v, id)).toEqual(before);

    const halfAnswered = await switchTo(v, id, "takeaway", [
      { lineId: bottle!.id, takeawayRateBp: 2100 },
    ]);
    expect(halfAnswered.status).toBe(409);
    expect(halfAnswered.json).toEqual({
      code: "order.custom_item_rate_required",
      params: { workingOrderId: id, lineIds: [cava!.id] },
    });
    expect(await stored(v, id)).toEqual(before);

    const other = await park(v, [custom()]);
    const [otherLine] = await linesOf(v, other);
    const both = [
      { lineId: bottle!.id, takeawayRateBp: 2100 },
      { lineId: cava!.id, takeawayRateBp: 2100 },
    ];
    for (const wrong of [
      [...both, { lineId: torte!.id, takeawayRateBp: 2100 }],
      [...both, { lineId: otherLine!.id, takeawayRateBp: 2100 }],
      [both[0]!, { lineId: cava!.id, takeawayRateBp: 500 }],
      [both[0]!, { lineId: cava!.id, takeawayRateBp: "2100" }],
      [...both, both[0]!],
    ]) {
      const refused = await switchTo(v, id, "takeaway", wrong);
      expect(refused.status, JSON.stringify(wrong)).toBe(400);
      expect(refused.json).toEqual(refusedField);
      expect(await stored(v, id)).toEqual(before);
    }
    expect(await customProduct(v, "500")).toBeUndefined();

    const answered = await switchTo(v, id, "takeaway", both);
    expect(answered.status, JSON.stringify(answered.json)).toBe(200);
    expect(answered.json).toEqual({ revision: before.order.revision + 1 });
    const rated = await customProduct(v, "2100");
    expect(await stored(v, id)).toEqual({
      order: { dining: "takeaway", revision: before.order.revision + 1 },
      lines: [
        { id: bottle!.id, productId: rated },
        { id: torte!.id, productId: torte!.productId },
        { id: cava!.id, productId: rated },
      ],
    });

    expect((await switchTo(v, id, "eat_in")).status).toBe(200);
    const again = await switchTo(v, id, "takeaway");
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect((await orderOf(v, id)).dining).toBe("takeaway");
    expect(await linesOf(v, other)).toEqual([{ id: otherLine!.id, productId: unchosen }]);
  });

  it("an order with no custom items switches as today", async () => {
    const v = await counterVenue();
    const id = await park(v, [{ menuItemId: v.torte, quantity: "1" }]);
    const before = await stored(v, id);
    const switched = await switchTo(v, id, "takeaway");
    expect(switched.status, JSON.stringify(switched.json)).toBe(200);
    expect(await stored(v, id)).toEqual({
      order: { dining: "takeaway", revision: before.order.revision + 1 },
      lines: before.lines,
    });
  });

  it("a line already on the rate sent passes; with a different rate it is refused", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [line] = await linesOf(v, id);
    expect(
      (await switchTo(v, id, "takeaway", [{ lineId: line!.id, takeawayRateBp: 2100 }])).status,
    ).toBe(200);
    expect((await switchTo(v, id, "eat_in")).status).toBe(200);
    const before = await stored(v, id);

    const different = await switchTo(v, id, "takeaway", [
      { lineId: line!.id, takeawayRateBp: 1000 },
    ]);
    expect(different.status).toBe(400);
    expect(different.json).toEqual(refusedField);
    expect(await stored(v, id)).toEqual(before);

    const same = await switchTo(v, id, "takeaway", [{ lineId: line!.id, takeawayRateBp: 2100 }]);
    expect(same.status, JSON.stringify(same.json)).toBe(200);
    expect(await stored(v, id)).toEqual({
      order: { dining: "takeaway", revision: before.order.revision + 1 },
      lines: [{ id: line!.id, productId: await customProduct(v, "2100") }],
    });
  });

  it("rates sent with a switch to eaten here are refused", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [line] = await linesOf(v, id);
    expect(
      (await switchTo(v, id, "takeaway", [{ lineId: line!.id, takeawayRateBp: 2100 }])).status,
    ).toBe(200);
    const before = await stored(v, id);
    const refused = await switchTo(v, id, "eat_in", [{ lineId: line!.id, takeawayRateBp: 2100 }]);
    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusedField);
    expect(await stored(v, id)).toEqual(before);
  });

  it("an order already taken away refuses rates it would not take, and changes nothing", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [line] = await linesOf(v, id);
    expect(
      (await switchTo(v, id, "takeaway", [{ lineId: line!.id, takeawayRateBp: 2100 }])).status,
    ).toBe(200);
    const before = await stored(v, id);
    for (const wrong of [
      [{ lineId: randomUUID(), takeawayRateBp: 777 }],
      [{ lineId: line!.id, takeawayRateBp: 1000 }],
    ]) {
      const refused = await switchTo(v, id, "takeaway", wrong);
      expect(refused.status, JSON.stringify(wrong)).toBe(400);
      expect(refused.json).toEqual(refusedField);
      expect(await stored(v, id)).toEqual(before);
    }
    const same = await switchTo(v, id, "takeaway", [{ lineId: line!.id, takeawayRateBp: 2100 }]);
    expect([same.status, same.json]).toEqual([200, { revision: before.order.revision }]);
    expect(await stored(v, id)).toEqual(before);
  });

  it("the portions of one custom item take one rate", async () => {
    const v = await counterVenue();
    const id = await park(v, [{ ...custom(), quantity: "2" }]);
    const [first, second] = await linesOf(v, id);
    const before = await stored(v, id);
    const split = await switchTo(v, id, "takeaway", [
      { lineId: first!.id, takeawayRateBp: 2100 },
      { lineId: second!.id, takeawayRateBp: 1000 },
    ]);
    expect(split.status, JSON.stringify(split.json)).toBe(400);
    expect(split.json).toEqual(refusedField);
    expect(await stored(v, id)).toEqual(before);

    const one = await switchTo(v, id, "takeaway", [
      { lineId: first!.id, takeawayRateBp: 2100 },
      { lineId: second!.id, takeawayRateBp: 2100 },
    ]);
    expect(one.status, JSON.stringify(one.json)).toBe(200);
    const rated = await customProduct(v, "2100");
    expect((await linesOf(v, id)).map((row) => row.productId)).toEqual([rated, rated]);
  });

  it.each([
    ["not a list", { lineId: "x" }],
    ["a null entry", [null]],
    ["an entry with an extra key", [{ lineId: "LINE", takeawayRateBp: 2100, note: "x" }]],
    ["a line id that is not a uuid", [{ lineId: "line-1", takeawayRateBp: 2100 }]],
    ["a rate that is not a whole number", [{ lineId: "LINE", takeawayRateBp: 21.5 }]],
  ])("rates as %s are refused", async (_, sent) => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [line] = await linesOf(v, id);
    const before = await stored(v, id);
    const body = JSON.parse(JSON.stringify(sent).replaceAll('"LINE"', JSON.stringify(line!.id)));
    const refused = await send(
      v.venue.app,
      v.venue.cookie,
      "PUT",
      `/api/working-orders/${id}/dining`,
      {
        dining: "takeaway",
        revision: before.order.revision,
        expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, id)),
        customItemRates: body,
      },
    );
    expect(refused.status, JSON.stringify(refused.json)).toBe(400);
    expect(refused.json).toEqual(refusedField);
    expect(await stored(v, id)).toEqual(before);
  });

  it("a chosen rate on an order still eaten in files the dine-in rate", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const [line] = await linesOf(v, id);
    expect(
      (await switchTo(v, id, "takeaway", [{ lineId: line!.id, takeawayRateBp: 2100 }])).status,
    ).toBe(200);
    expect((await switchTo(v, id, "eat_in")).status).toBe(200);
    expect((await orderOf(v, id)).dining).toBe("eat_in");

    const paid = await cashPayment(v.venue, v.venue.cookie, id, "100.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(filedLines(v, id)).toEqual([
      { product_id: await customProduct(v, "2100"), vat_rate: 1000 },
    ]);
    expect(filedBands(v, id)).toEqual([{ rate: "10.00", base: "22.27", tax: "2.23" }]);
  });
});

describe("a custom item nobody chose a rate for, moved between bills", () => {
  async function moveToTable(v: Venue, id: string, zoneId = v.venue.zoneId): Promise<string> {
    const { id: tableId } = await inTx(v.venue, (tx) =>
      createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId }),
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
    return (moved.json.billId as string | undefined) ?? id;
  }

  it("an item nobody chose cannot join a takeaway bill holding a part payment", async () => {
    const v = await counterVenue();
    const tables = await inTx(v.venue, (tx) => offerProducts(tx, { zone: "tables" }));
    const { tableId, tabId: second } = await inTx(v.venue, async (tx) => {
      const table = await createTable(tx, {
        label: `T-${randomUUID().slice(0, 8)}`,
        zoneId: tables.zoneId,
      });
      const seated = await seatTable(tx, v.venue.cfg, {
        tableId: table.id,
        guestCount: null,
        operatorId: v.venue.operatorId,
      });
      await writePartyAllergy(
        tx,
        seated.partyId,
        { answer: "none", guests: [] },
        v.venue.operatorId,
      );
      await writeGroupedLines(tx, v.venue.cfg, seated.tabId, [
        { menuItemId: tables.offerFor(v.torteProduct), quantity: "1" },
      ]);
      return { tableId: table.id, tabId: seated.tabId };
    });
    await inTx(v.venue, (tx) => setDining(tx, second, "takeaway"));
    const part = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/working-orders/${second}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
        tip: "0.00",
      },
    );
    expect(part.status, JSON.stringify(part.json)).toBe(200);

    const id = await park(v, [custom()]);
    const holder = partyOf(v, second);
    const path = `/api/bills/${id}/move`;
    const joined = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      path,
      await observedMoveBillBody(v.venue.db, path, {
        to: { tableId },
        partyId: null,
        otherPartyId: holder,
        expectedOtherPartyRevision: await partyRevisionOf(v.venue, second),
        submissionId: randomUUID(),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      }),
    );
    expect(joined.status, JSON.stringify(joined.json)).toBe(200);
    const main = (joined.json.billId as string | undefined) ?? id;
    expect(partyOf(v, main)).toBe(holder);
    expect(await orderOf(v, main)).toMatchObject({ dining: "eat_in" });
    const [customLine] = await linesOf(v, main);

    const post = async (path: string, body: Record<string, unknown>) => {
      const expectedPartyRevision = await partyRevisionOf(v.venue, main);
      return send(
        v.venue.app,
        v.venue.cookie,
        "POST",
        path,
        await inTx(v.venue, (tx) => billActionBody(tx, path, { expectedPartyRevision, ...body })),
      );
    };
    const moved = await post(`/api/bills/${main}/move-dishes`, {
      toBillId: second,
      lineIds: [customLine!.id],
    });
    expect(moved.status).toBe(409);
    expect(moved.json).toEqual({
      code: "order.dining_differs",
      params: { fromOrderId: main, toOrderId: second },
    });
    const merged = await post(`/api/bills/${second}/merge`, { fromBillId: main });
    expect(merged.status).toBe(409);
    expect(merged.json).toEqual({
      code: "order.dining_differs",
      params: { fromOrderId: main, toOrderId: second },
    });
    expect((await orderOf(v, second)).dining).toBe("takeaway");
    expect(await linesOf(v, main)).toEqual([
      { id: customLine!.id, productId: await customProduct(v, "unchosen") },
    ]);
  });

  it("an unchosen custom item on a bill moved to a table of a takeaway-only department files the dine-in rate, and nothing asks", async () => {
    const v = await counterVenue();
    const deliTables = await inTx(v.venue, async (tx) => {
      const deli = (await createDepartment(tx, { name: "Deli" })).id;
      const zone = await seedZone(tx, { name: "Deli tables", departmentId: deli });
      const offered = await offerProducts(tx, { zone: { zoneId: zone.id }, orderStart: "table" });
      await setDepartmentSalePolicyField(tx, deli, "dining", "takeaway");
      return offered.zoneId;
    });
    const id = await park(v, [custom()]);
    const billId = await moveToTable(v, id, deliTables);
    expect((await orderOf(v, billId)).dining).toBe("eat_in");

    const paid = await cashPayment(v.venue, v.venue.cookie, billId, "100.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(filedLines(v, billId)).toEqual([
      { product_id: await customProduct(v, "unchosen"), vat_rate: 1000 },
    ]);
    expect(filedBands(v, billId)).toEqual([{ rate: "10.00", base: "22.27", tax: "2.23" }]);
  });

  it("choosing two rates reads the area's rates once", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(), custom("Cava")]);
    const [bottle, cava] = await linesOf(v, id);
    await inTx(v.venue, async (tx) => {
      await customItemProduct(tx, 2100);
      await customItemProduct(tx, 1000);
    });
    await inTx(v.venue, async (tx: Transaction) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (query: { sql: string }) => unknown } }
      ).session;
      const prepared = vi.spyOn(session, "prepareQuery");
      await chooseCustomItemRates(tx, id, [
        { lineId: bottle!.id, takeawayRateBp: 2100 },
        { lineId: cava!.id, takeawayRateBp: 1000 },
      ]);
      const reads = prepared.mock.calls.filter(([query]) => query.sql.includes('from "taxpayer"'));
      prepared.mockRestore();
      expect(reads).toHaveLength(1);
    });
    expect(await linesOf(v, id)).toEqual([
      { id: bottle!.id, productId: await customProduct(v, "2100") },
      { id: cava!.id, productId: await customProduct(v, "1000") },
    ]);
  });
});
