import { TORTE } from "./testing/venue-dessert.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import { clearPartyAllergyForTest, seedZone } from "@waitron/db/testing/seed.js";
import { seedGivenAwayLine } from "./testing/cancel-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedTableActionBody } from "./testing/table-action-fixture.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { getBillBalance } from "./bill-balance.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { issueOrderInvoice, printOrderForTest } from "./testing/issue-order.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  deviceProfiles,
  floorZones,
  kitchenCourses,
  printJobs,
  products,
  refunds as refundRows,
  saleLines,
  sales,
} from "@waitron/db";
import {
  readBusinessDayScheduleRevision,
  replaceZoneClosedWeek,
  setProfileServiceScope,
  setZoneSalePolicyOverride,
} from "@waitron/venue-service";
import { insertTabRound, parkOrder, priceTabRound } from "./working-order-open.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { createTable } from "./testing/live-table.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  inTx,
  paymentRows,
  provisionBillVenue,
  fiscalRecordCount,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import "./errors.js";

// Money through `POST /api/bills/:id/move`. The move
// itself is tested in `party-move-bill.test.ts`.
let venue: BillVenue;
let ticketThenPayZone: string;
/** A counter zone of its own whose orders are paid before they are sent to the kitchen. */
let prepayZone: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name in ('Counter till', 'Cash till')`);
    ticketThenPayZone = (
      await inTx(venue, (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" }))
    ).zoneId;
    prepayZone = await inTx(venue, async (tx) => {
      const [zone] = [await seedZone(tx, { name: "Prepaid counter" })];
      return (await offerProducts(tx, { zone: { zoneId: zone!.id }, orderStart: "counter" }))
        .zoneId;
    });
  },
});

interface Body {
  submissionId?: string;
  kind: "contribution" | "share";
  amount?: string;
  method: "cash" | "card";
  entry?: "manual" | "reader";
  tendered?: string;
  shareOf?: number;
  applied: string;
  tip: string;
}

function pay(billId: string, body: Body, opts: { cookie?: string } = {}) {
  return send(
    venue.app,
    opts.cookie ?? venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    { submissionId: randomUUID(), ...body },
  );
}

function cardContribution(billId: string, amount: string) {
  return pay(billId, {
    kind: "contribution",
    amount,
    method: "card",
    entry: "reader",
    applied: amount,
    tip: "0.00",
  });
}

function cashContribution(billId: string, amount: string) {
  return pay(billId, {
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

async function post(path: string, body: unknown, cookie = venue.cookie) {
  body = await observedTableActionBody(
    venue.db,
    path,
    await observedMoveBillBody(venue.db, path, body),
  );
  const place = /^\/api\/working-orders\/([^/]+)\/place$/.exec(path);
  if (place !== null && body !== null && typeof body === "object")
    body = { expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, place[1]!)), ...body };
  return send(venue.app, cookie, "POST", path, body);
}

function revisionOf(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

function lineIdsAt(billId: string, lineNos: number[]): string[] {
  return lineNos.map(
    (lineNo) =>
      venue.db.all<{ id: string }>(
        sql`select id from working_order_lines
            where working_order_id = ${billId} and line_no = ${lineNo}`,
      )[0]!.id,
  );
}

async function splitAtTwoParties(names: string[], lineNos: number[]) {
  const firstParty = await seatedWith(venue, ...names);
  const secondParty = await seatedWith(venue, "Small beer");
  const split = await post(
    `/api/bills/${firstParty.tabId}/move-dishes`,
    await observedBillActionBody(venue.db, `/api/bills/${firstParty.tabId}/move-dishes`, {
      lineIds: lineIdsAt(firstParty.tabId, lineNos),
      toBillId: null,
      expectedPartyRevision: firstParty.revision,
    }),
  );
  expect(split.status).toBe(200);
  return { firstParty, secondParty, billId: split.json.billId as string };
}

function moveTo(
  billId: string,
  tableId: string,
  extra: Record<string, unknown> = {},
  cookie = venue.cookie,
) {
  const partyOf = venue.db.all<{ party_id: string | null }>(
    sql`select party_id from working_orders where id = ${billId}`,
  )[0]!.party_id;
  const holder = venue.db.all<{ party_id: string }>(
    sql`select party_id from party_tables where table_id = ${tableId} and left_at is null`,
  )[0]?.party_id;
  return post(
    `/api/bills/${billId}/move`,
    {
      to: { tableId },
      ...(partyOf === null ? {} : { expectedPartyRevision: revisionOf(partyOf) }),
      ...(holder === undefined
        ? {}
        : { otherPartyId: holder, expectedOtherPartyRevision: revisionOf(holder) }),
      ...extra,
    },
    cookie,
  );
}

function linesNamed(billId: string): string[] {
  return venue.db
    .all<{ name: string }>(
      sql`select name from working_order_lines where working_order_id = ${billId} order by line_no`,
    )
    .map((row) => row.name);
}

it("keeps an unpaid pay-first round at its seat when moved to ordinary table service", async () => {
  const party = await seatedWith(venue);
  const to = await inTx(venue, async (tx) => {
    const source = await priceTabRound(tx, venue.cfg, party.tabId, [
      {
        menuItemId: venue.offerFor("Croquettes"),
        quantity: "1",
      },
    ]);
    await insertTabRound(tx, venue.cfg, source, source.rows);
    await tx.update(floorZones).set({ tablePayFirst: true }).where(eq(floorZones.id, venue.zoneId));
    const zone = await seedZone(tx, { name: "Ordinary table service" });
    await tx.update(floorZones).set({ orderStart: "table" }).where(eq(floorZones.id, zone.id));
    return createTable(tx, { label: "Move destination", zoneId: zone.id });
  });
  try {
    expect(await moveTo(party.tabId, to.id)).toMatchObject({
      status: 409,
      json: { code: "bill.pay_or_remove_before_move" },
    });
    expect(partyOfBill(party.tabId)).toBe(party.partyId);
    expect(holderOf(to.id)).toBeNull();
  } finally {
    await inTx(venue, (tx) =>
      tx.update(floorZones).set({ tablePayFirst: false }).where(eq(floorZones.id, venue.zoneId)),
    );
  }
});

function partyOfBill(billId: string): string | null {
  return venue.db.all<{ party_id: string | null }>(
    sql`select party_id from working_orders where id = ${billId}`,
  )[0]!.party_id;
}

function holderOf(tableId: string): string | null {
  return (
    venue.db.all<{ party_id: string }>(
      sql`select party_id from party_tables where table_id = ${tableId} and left_at is null`,
    )[0]?.party_id ?? null
  );
}

async function freeTable(): Promise<string> {
  const { id } = await inTx(venue, (tx) =>
    createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
  );
  return id;
}

/** An open counter order in the tables' zone, so its service mode matches the bills of a party seated there. */
async function counterOrder(...names: string[]): Promise<string> {
  const id = randomUUID();
  await parkOrder({ db: venue.db }, venue.cfg, {
    id,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    zoneId: venue.zoneId,
    operatorId: venue.operatorId,
  });
  return id;
}

/** Starts paying the whole bill by card at the reader, and answers once the reader is running. */
async function wholeBillAtReader(billId: string) {
  const calls = venue.card.collectCalls.length;
  const release = venue.card.holdNextCollect();
  const { outstanding } = await getBillBalance(venue, billId, { now: new Date() });
  const paying = cardContribution(billId, outstanding);
  await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
  expect(await paymentRows(venue, billId)).toMatchObject([{ state: "pending" }]);
  return { release, paying };
}

/** The kitchen's items for the bill, and how many of them have been sent. */
function kitchenItems(billId: string): { items: number; fired: number } {
  const [row] = venue.db.all<{ items: number; fired: number }>(
    sql`select count(*) as items, count(fired_at) as fired from ticket_items
        where working_order_line_id in (select id from working_order_lines where working_order_id = ${billId})`,
  );
  return row!;
}

function collectionSlips() {
  return venue.db
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(eq(printJobs.printoutKind, "collection_ticket"));
}

/** Moves the party's bill to the counter, in `zoneId`. */
function toCounter(
  party: { partyId: string; tabId: string },
  zoneId: string,
  cookie = venue.cookie,
) {
  return post(
    `/api/bills/${party.tabId}/move`,
    {
      to: { counter: { zoneId } },
      partyId: party.partyId,
      expectedPartyRevision: revisionOf(party.partyId),
    },
    cookie,
  );
}

/** A counter order of no party in the pay-first zone, one of each dish named. */
async function prepayOrder(...names: string[]): Promise<string> {
  const id = randomUUID();
  await parkOrder({ db: venue.db }, venue.cfg, {
    id,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    zoneId: prepayZone,
    operatorId: venue.operatorId,
  });
  return id;
}

describe("a bill moved between service modes sends each dish to the kitchen once", () => {
  it("moves a printed pay-first table bill and sends its waiting dish on payment", async () => {
    const party = await seatedWith(venue);
    const id = party.tabId;
    await inTx(venue, async (tx) => {
      await tx
        .update(floorZones)
        .set({ tablePayFirst: true })
        .where(eq(floorZones.id, venue.zoneId));
      const round = await priceTabRound(tx, venue.cfg, id, [
        { menuItemId: venue.offerFor("Croquettes"), quantity: "1" },
      ]);
      await insertTabRound(tx, venue.cfg, round, round.rows);
    });
    onTestFinished(async () => {
      await inTx(venue, (tx) =>
        tx.update(floorZones).set({ tablePayFirst: false }).where(eq(floorZones.id, venue.zoneId)),
      );
    });

    const printed = await post(`/api/parties/${party.partyId}/end-meal`, {
      billId: id,
      expectedPartyRevision: revisionOf(party.partyId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, id))],
      submissionId: randomUUID(),
      printAnyway: true,
    });
    expect(printed).toMatchObject({ status: 200, json: { owed: "10.00" } });
    expect(await toCounter(party, prepayZone)).toMatchObject({ status: 200 });
    expect(venue.db.all(sql`select zone_id from working_orders where id = ${id}`)).toEqual([
      { zone_id: venue.zoneId },
    ]);
    expect(
      await send(venue.app, venue.cookie, "GET", "/api/bills?owed=true&counter=true"),
    ).toMatchObject({
      status: 200,
      json: { rows: expect.arrayContaining([expect.objectContaining({ workingOrderId: id })]) },
    });
    expect(kitchenItems(id)).toEqual({ items: 0, fired: 0 });
    expect(await cashContribution(id, "10.00")).toMatchObject({
      status: 200,
      json: { invoice: { invoiceNumber: printed.json.invoiceNumber } },
    });
    expect(kitchenItems(id)).toEqual({ items: 1, fired: 1 });
  });

  it.each([
    { section: "Ready", ready: 2, waiting: 0, slips: 0 },
    { section: "Preparing", ready: 1, waiting: 1, slips: 1 },
  ])(
    "pays a printed table bill from $section at the numbered counter it moved to",
    async ({ ready, waiting, slips }) => {
      const party = await seatedWith(venue, "Octopus", TORTE);
      const id = party.tabId;
      const edit = await inTx(venue, (tx) => readBillEditState(tx, id));
      const printed = await post(`/api/parties/${party.partyId}/end-meal`, {
        billId: id,
        expectedPartyRevision: party.revision,
        expectedEdits: [edit],
        submissionId: randomUUID(),
        printAnyway: true,
      });
      expect(printed).toMatchObject({ status: 200, json: { owed: "38.00" } });
      const saleId = printed.json.saleId as string;
      const invoiceNumber = printed.json.invoiceNumber as string;
      const original = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
      expect(original).toMatchObject([{ receiptCopy: false }]);

      const destination = await inTx(venue, async (tx) => {
        const zone = await seedZone(tx, { name: `Collection ${id}` });
        await offerProducts(tx, { zone: { zoneId: zone.id }, paidWhen: "prepay" });
        await setZoneSalePolicyOverride(tx, zone.id, "collectionNumber", "numbered");
        await replaceZoneClosedWeek(
          tx,
          zone.id,
          Array.from({ length: 7 }, (_, weekday) => ({
            weekday,
            ranges: [{ startsAt: "05:00", endsAt: "05:00" }],
          })),
          await readBusinessDayScheduleRevision(tx),
        );
        const items = await tx.all<{ id: string }>(sql`select t.id from ticket_items t
        join working_order_lines l on l.id = t.working_order_line_id
        where l.working_order_id = ${id} order by l.line_no`);
        for (const item of items.slice(0, ready)) {
          await advanceTicketItem(tx, item.id, "preparing");
          await advanceTicketItem(tx, item.id, "ready");
        }
        return zone;
      });
      expect(await toCounter(party, destination.id)).toMatchObject({ status: 200 });

      const scopes = { orderDepartmentId: null, orderStartingZoneId: null, orderZoneIds: null };
      onTestFinished(async () => {
        await venue.db
          .update(deviceProfiles)
          .set(scopes)
          .where(sql`${deviceProfiles.name} in ('Counter till', 'Cash till')`);
      });
      await inTx(venue, async (tx) => {
        for (const [name, zoneId] of [
          ["Counter till", ticketThenPayZone],
          ["Cash till", destination.id],
        ] as const) {
          const [profile] = await tx
            .select({ id: deviceProfiles.id })
            .from(deviceProfiles)
            .where(eq(deviceProfiles.name, name));
          await setProfileServiceScope(tx, profile!.id, {
            departmentId: destination.departmentId,
            startingZoneId: zoneId,
            allowedZoneIds: [zoneId],
          });
        }
      });
      const waitingRow = async (cookie: string) => {
        const result = await send(venue.app, cookie, "GET", "/api/orders/counter-waiting");
        expect(result.status).toBe(200);
        return (result.json as unknown as { id: string }[]).find((row) => row.id === id);
      };
      expect(await waitingRow(venue.cookieNoCard)).toMatchObject({
        zoneId: destination.id,
        status: "placed",
        total: "38.00",
        invoiceNumber,
        counts: { ordered: 2, held: 0, unsent: 0, ready, waiting },
      });
      expect(await waitingRow(venue.cookie)).toBeUndefined();

      const before = await collectionSlips();
      const payment: Body = {
        kind: "contribution",
        amount: "38.00",
        method: "cash",
        tendered: "38.00",
        applied: "38.00",
        tip: "0.00",
      };
      expect(await pay(id, payment)).toMatchObject({
        status: 403,
        json: { code: "service_zone.not_allowed" },
      });
      expect(await pay(id, payment, { cookie: venue.cookieNoCard })).toMatchObject({
        status: 200,
        json: { invoice: { invoiceNumber, total: "38.00" } },
      });
      expect(await collectionSlips()).toHaveLength(before.length + slips);
      expect(fiscalRecordCount(venue, id)).toBe(1);
      expect(kitchenItems(id)).toEqual({ items: 2, fired: 2 });
      expect(await waitingRow(venue.cookieNoCard)).toMatchObject({
        zoneId: destination.id,
        status: "settled",
        canHandOver: true,
      });
      expect(await waitingRow(venue.cookie)).toBeUndefined();
      if (waiting === 0) {
        const route = `/api/orders/${id}/collect`;
        expect(await post(route, {}, venue.cookie)).toMatchObject({ status: 403 });
        expect(await post(route, {}, venue.cookieNoCard)).toMatchObject({ status: 200 });
        expect(await waitingRow(venue.cookieNoCard)).toBeUndefined();
      }
    },
  );

  it("prints one number slip when a guest pays an invoiced counter order with an unsent dish", async () => {
    await inTx(venue, (tx) =>
      setZoneSalePolicyOverride(tx, prepayZone, "collectionNumber", "numbered"),
    );
    onTestFinished(async () => {
      await inTx(venue, (tx) =>
        setZoneSalePolicyOverride(tx, prepayZone, "collectionNumber", null),
      );
    });
    const id = await prepayOrder("Octopus");
    await printOrderForTest(
      {
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      },
      venue.cfg,
      id,
      venue.operatorId,
    );
    expect(kitchenItems(id)).toEqual({ items: 0, fired: 0 });
    const before = await collectionSlips();
    expect(await cardContribution(id, "20.00")).toMatchObject({ status: 200 });
    expect(await collectionSlips()).toHaveLength(before.length + 1);
  });

  it("settles a table bill whose dish was sent, moved to a pay-first counter while its card is at the reader, with one invoice", async () => {
    const firstParty = await seatedWith(venue, "Octopus");
    expect(kitchenItems(firstParty.tabId)).toEqual({ items: 1, fired: 1 });
    const { release, paying } = await wholeBillAtReader(firstParty.tabId);

    const moved = await toCounter(firstParty, prepayZone, venue.cookie2);
    release();
    const paid = await paying;

    expect(moved.status).toBe(200);
    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(await statusOf(venue, firstParty.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue, firstParty.tabId)).toBe(1);
    expect(kitchenItems(firstParty.tabId)).toEqual({ items: 1, fired: 1 });
  });

  it("settles a table bill whose dish was sent, moved to a pay-first counter, by a cash contribution with one invoice", async () => {
    const firstParty = await seatedWith(venue, "Octopus");

    const moved = await toCounter(firstParty, prepayZone);
    const paid = await cashContribution(firstParty.tabId, "20.00");

    expect(moved.status).toBe(200);
    expect(paid.status).toBe(200);
    expect(await statusOf(venue, firstParty.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue, firstParty.tabId)).toBe(1);
    expect(kitchenItems(firstParty.tabId)).toEqual({ items: 1, fired: 1 });
  });

  it.each(["cash", "card"] as const)(
    "settles a table bill whose dish was sent, moved to a pay-first counter, by a %s sale with one invoice and no second send",
    async (method) => {
      const firstParty = await seatedWith(venue, "Octopus");

      const moved = await toCounter(firstParty, prepayZone);
      const paid = await pay(firstParty.tabId, {
        kind: "share",
        shareOf: 1,
        method,
        applied: "20.00",
        tip: "0.00",
        ...(method === "cash" ? { tendered: "20.00" } : { entry: "manual" }),
      });

      expect(moved.status).toBe(200);
      expect(paid.status).toBe(200);
      expect(await statusOf(venue, firstParty.tabId)).toBe("settled");
      expect(fiscalRecordCount(venue, firstParty.tabId)).toBe(1);
      expect(kitchenItems(firstParty.tabId)).toEqual({ items: 1, fired: 1 });
    },
  );

  it("places a sent table bill moved to a ticket-then-pay counter without filing, then collects its one invoice without sending again", async () => {
    const firstParty = await seatedWith(venue, "Octopus");

    const moved = await toCounter(firstParty, ticketThenPayZone);
    const placed = await post(`/api/working-orders/${firstParty.tabId}/place`, {});

    expect(moved.status).toBe(200);
    expect(placed.status).toBe(200);
    expect(placed.json).toEqual({ id: firstParty.tabId, status: "placed" });
    expect(fiscalRecordCount(venue, firstParty.tabId)).toBe(0);
    expect(
      venue.db.all(sql`select id from sales where working_order_id = ${firstParty.tabId}`),
    ).toEqual([]);
    expect(kitchenItems(firstParty.tabId)).toEqual({ items: 1, fired: 1 });

    const collected = await cashContribution(firstParty.tabId, "20.00");
    expect(collected.status).toBe(200);
    expect(collected.json).toMatchObject({
      invoice: { total: "20.00", invoiceNumber: expect.stringMatching(/^A\/\d+$/) },
    });
    expect(await statusOf(venue, firstParty.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue, firstParty.tabId)).toBe(1);
    expect(kitchenItems(firstParty.tabId)).toEqual({ items: 1, fired: 1 });
  });

  it("sends the dish of a pay-first counter order moved into a party while its card is at the reader, and the card settles it", async () => {
    const seatedParty = await seatedWith(venue, "Small beer");
    const orderId = await prepayOrder("Octopus");
    const { release, paying } = await wholeBillAtReader(orderId);

    const moved = await moveTo(orderId, seatedParty.tableId, {}, venue.cookie2);
    release();
    const paid = await paying;

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: seatedParty.partyId, billId: orderId });
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(await statusOf(venue, orderId)).toBe("settled");
    expect(fiscalRecordCount(venue, orderId)).toBe(1);
    expect(kitchenItems(orderId)).toEqual({ items: 1, fired: 1 });
  });

  it("sends the dish of a pay-first counter order when it moves into a party, and paying in cash sends nothing again", async () => {
    const seatedParty = await seatedWith(venue, "Small beer");
    const orderId = await prepayOrder("Octopus");

    const moved = await moveTo(orderId, seatedParty.tableId);
    const sent = kitchenItems(orderId);
    const paid = await cashContribution(orderId, "20.00");

    expect(moved.status).toBe(200);
    expect(sent).toEqual({ items: 1, fired: 1 });
    expect(paid.status).toBe(200);
    expect(await statusOf(venue, orderId)).toBe("settled");
    expect(fiscalRecordCount(venue, orderId)).toBe(1);
    expect(kitchenItems(orderId)).toEqual({ items: 1, fired: 1 });
  });
});

describe("money on a moved bill", () => {
  it("finishes a card payment still at the reader on the bill it began on, after the bill moved party", async () => {
    const firstParty = await seatedWith(venue, TORTE, "Octopus"); // €18.00 + €20.00
    const secondParty = await seatedWith(venue, "Small beer");
    const split = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/bills/${firstParty.tabId}/move-dishes`,
      await observedBillActionBody(venue.db, `/api/bills/${firstParty.tabId}/move-dishes`, {
        lineIds: lineIdsAt(firstParty.tabId, [2]),
        toBillId: null,
        expectedPartyRevision: firstParty.revision,
      }),
    );
    const billId = split.json.billId as string; // Octopus, €20.00
    const body: Body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "20.00",
      method: "card",
      entry: "reader",
      applied: "20.00",
      tip: "0.00",
    };
    const calls = venue.card.collectCalls.length;
    const release = venue.card.holdNextCollect();
    const first = pay(billId, body);
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));

    const moved = await post(
      `/api/bills/${billId}/move`,
      {
        to: { tableId: secondParty.tableId },
        expectedPartyRevision: firstParty.revision + 1,
        otherPartyId: secondParty.partyId,
        expectedOtherPartyRevision: secondParty.revision,
      },
      venue.cookie2,
    );
    release();
    const answered = await first;
    const retry = await pay(billId, body);

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: secondParty.partyId, billId });
    expect(answered.json).toMatchObject({ outcome: "received", invoice: { total: "20.00" } });
    expect(retry.json).toMatchObject({ outcome: "received", invoice: { total: "20.00" } });
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await paymentRows(venue, billId)).toHaveLength(1);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await statusOf(venue, billId)).toBe("settled");
    const [row] = venue.db.all<{ party_id: string }>(
      sql`select party_id from working_orders where id = ${billId}`,
    );
    expect(row!.party_id).toBe(secondParty.partyId);
  });

  it("keeps a partly paid bill's payments where they were, on the same bill", async () => {
    const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    expect((await cashContribution(billId, "5.00")).status).toBe(200);
    const before = await paymentRows(venue, billId);

    const moved = await moveTo(billId, secondParty.tableId);

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: secondParty.partyId, billId });
    expect(await paymentRows(venue, billId)).toEqual(before);
    expect(before.map((p) => [p.workingOrderId, p.applied, p.state])).toEqual([
      [billId, 500, "received"],
    ]);
  });

  it("refunds an earlier payment after the move, through the same bill", async () => {
    const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const card = await cardContribution(billId, "5.00");
    const paymentId = (card.json.payment as { id: string }).id;
    expect((await moveTo(billId, secondParty.tableId)).status).toBe(200);

    const refund = await post(`/api/working-orders/${billId}/payments/${paymentId}/refunds`, {
      submissionId: randomUUID(),
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Wrong bill",
      override: { personId: venue.adminId, pin: "1234" },
    });

    expect(refund.status).toBe(200);
    expect(refund.json).toMatchObject({
      refund: { state: "completed", appliedAmount: "5.00" },
      balance: { received: "0.00", outstanding: "20.00" },
    });
    const refunds = await inTx(venue, (tx) =>
      tx
        .select({ state: refundRows.state })
        .from(refundRows)
        .where(eq(refundRows.billPaymentId, paymentId)),
    );
    expect(refunds).toEqual([{ state: "completed" }]);
  });

  it("keeps a part payment taken before the move, and settles the rest in one invoice of both dishes", async () => {
    const { secondParty, billId } = await splitAtTwoParties(
      [TORTE, "Octopus", "Croquettes"],
      [2, 3],
    );
    const paid = await cashContribution(billId, "20.00");
    expect(paid.status).toBe(200);

    expect((await moveTo(billId, secondParty.tableId)).status).toBe(200);
    const rest = await cashContribution(billId, "10.00");

    expect(rest.json).toMatchObject({ outcome: "received", invoice: { total: "30.00" } });
    expect(await statusOf(venue, billId)).toBe("settled");
    const invoiced = await inTx(venue, (tx) =>
      tx
        .select({ name: saleLines.name })
        .from(saleLines)
        .innerJoin(sales, eq(sales.id, saleLines.saleId))
        .where(eq(sales.workingOrderId, billId))
        .orderBy(saleLines.lineNo),
    );
    expect(invoiced).toEqual([{ name: "Octopus" }, { name: "Croquettes" }]);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it("collects a presented counter bill moved into a party in another zone by settling its one invoice", async () => {
    const firstParty = await seatedWith(venue, "Small beer");
    const id = randomUUID();
    const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
    await parkOrder(deps, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      zoneId: ticketThenPayZone,
      operatorId: venue.operatorId,
    });
    await placeOrder(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    await issueOrderInvoice(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    const issued = venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${id}`,
    );
    expect(issued).toHaveLength(1);

    const moved = await moveTo(id, firstParty.tableId);
    const collected = await cashContribution(id, "18.00");

    expect(moved.json).toEqual({ partyId: firstParty.partyId, billId: id });
    expect(collected.status).toBe(200);
    expect(venue.db.all(sql`select id from sales where working_order_id = ${id}`)).toEqual(issued);
    expect(fiscalRecordCount(venue, id)).toBe(1);
    expect(await statusOf(venue, id)).toBe("settled");
  });
});

describe("the counter's held list after a move", () => {
  type HeldRow = {
    id: string;
    partyId: string | null;
    total: string;
    outstanding: string;
    hasPayments: boolean;
  };
  async function heldRow(id: string): Promise<HeldRow | undefined> {
    const listed = await send(venue.app, venue.cookie, "GET", "/api/working-orders");
    expect(listed.status).toBe(200);
    return (listed.json as unknown as HeldRow[]).find((row) => row.id === id);
  }

  it("lists a partly paid bill taken to the counter with no party, what it still owes, and that it holds a payment", async () => {
    const firstParty = await seatedWith(venue, "Octopus"); // €20.00, the party's only bill
    expect((await cashContribution(firstParty.tabId, "5.00")).status).toBe(200);

    const moved = await toCounter(firstParty, venue.zoneId);

    expect(moved.status).toBe(200);
    expect(partyOfBill(firstParty.tabId)).toBeNull();
    expect(await heldRow(firstParty.tabId)).toMatchObject({
      partyId: null,
      total: "20.00",
      outstanding: "15.00",
      hasPayments: true,
    });
  });

  it("lists a party's bill still at its table with that party, owing its whole total and holding no payment", async () => {
    const seatedParty = await seatedWith(venue, "Small beer");

    expect(await heldRow(seatedParty.tabId)).toMatchObject({
      partyId: seatedParty.partyId,
      total: "3.00",
      outstanding: "3.00",
      hasPayments: false,
    });
  });

  it("counts a card payment still at the reader as a payment, though nothing has been received yet", async () => {
    const orderId = await counterOrder(TORTE);
    const calls = venue.card.collectCalls.length;
    const release = venue.card.holdNextCollect();
    const paying = cardContribution(orderId, "18.00");
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));

    const row = await heldRow(orderId);
    release();
    await paying;

    expect(row).toMatchObject({
      partyId: null,
      total: "18.00",
      outstanding: "18.00",
      hasPayments: true,
    });
  });
});

describe("paying a moved bill, by its state", () => {
  it("refuses replacing the basket of a partly paid bill taken to the counter, and takes the rest as a bill payment with one invoice", async () => {
    const firstParty = await seatedWith(venue, "Octopus"); // €20.00
    expect((await cashContribution(firstParty.tabId, "5.00")).status).toBe(200);
    expect((await toCounter(firstParty, venue.zoneId)).status).toBe(200);

    const sold = await post(`/api/working-orders/${firstParty.tabId}/payments`, {
      dining: "eat_in",
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "15.00",
      basket: { lines: [] },
    });
    const refusedPayments = await paymentRows(venue, firstParty.tabId);
    const rest = await cashContribution(firstParty.tabId, "15.00");

    expect([sold.status, sold.json.code]).toEqual([409, "bill.payments_received"]);
    expect(refusedPayments.map((p) => [p.applied, p.state])).toEqual([[500, "received"]]);
    expect(rest.status).toBe(200);
    expect(rest.json).toMatchObject({ outcome: "received", invoice: { total: "20.00" } });
    expect(await statusOf(venue, firstParty.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue, firstParty.tabId)).toBe(1);
  });

  it("takes a bill payment on a presented bill moved into a party, settling its one sale, and the party then finishes", async () => {
    const firstParty = await seatedWith(venue, "Small beer");
    const beerPayment = await post(`/api/working-orders/${firstParty.tabId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "3.00",
      method: "cash",
      tendered: "3.00",
      applied: "3.00",
      tip: "0.00",
    });
    expect(beerPayment.status).toBe(200);
    const id = randomUUID();
    const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
    await parkOrder(deps, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      zoneId: ticketThenPayZone,
      operatorId: venue.operatorId,
    });
    await placeOrder(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    await issueOrderInvoice(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    const issued = venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${id}`,
    );
    expect(issued).toHaveLength(1);
    expect((await moveTo(id, firstParty.tableId)).status).toBe(200);

    const refusedFinish = await post(`/api/parties/${firstParty.partyId}/finish`, {
      expectedPartyRevision: revisionOf(firstParty.partyId),
    });
    const asPayment = await cashContribution(id, "18.00");
    const unserved = await post(`/api/parties/${firstParty.partyId}/finish`, {
      expectedPartyRevision: revisionOf(firstParty.partyId),
    });
    expect([unserved.status, unserved.json.code]).toEqual([409, "party.unserved_dishes"]);
    const dishes = (unserved.json.params as { dishes: { lineId: string; quantity: string }[] })
      .dishes;
    expect(dishes).toHaveLength(2);
    const served = await post(`/api/parties/${firstParty.partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(firstParty.partyId),
      items: dishes.map(({ lineId, quantity }) => ({ lineId, quantity })),
    });
    expect(served.status, JSON.stringify(served.json)).toBe(200);
    const finished = await post(`/api/parties/${firstParty.partyId}/finish`, {
      expectedPartyRevision: revisionOf(firstParty.partyId),
    });

    expect(asPayment.status, JSON.stringify(asPayment.json)).toBe(200);
    expect(await paymentRows(venue, id)).toEqual([
      expect.objectContaining({ applied: 1800, state: "received" }),
    ]);
    expect([refusedFinish.status, refusedFinish.json.code]).toEqual([
      409,
      "party.bill_outstanding",
    ]);
    expect(venue.db.all(sql`select id from sales where working_order_id = ${id}`)).toEqual(issued);
    expect(fiscalRecordCount(venue, id)).toBe(1);
    expect(await statusOf(venue, id)).toBe("settled");
    expect(finished.status).toBe(200);
    const [party] = venue.db.all<{ state: string }>(
      sql`select state from parties where id = ${firstParty.partyId}`,
    );
    expect(party!.state).toBe("closed");
  });
});

describe("a move while a whole bill is being paid by card at the reader", () => {
  it("keeps the moved bill separate from the receiving table's bill made at seating, being paid in full, and both complete", async () => {
    const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const { release, paying } = await wholeBillAtReader(secondParty.tabId);

    const moved = await moveTo(billId, secondParty.tableId, {}, venue.cookie2);
    release();
    const paid = await paying;

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: secondParty.partyId, billId });
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(await statusOf(venue, secondParty.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue, secondParty.tabId)).toBe(1);
    expect(linesNamed(secondParty.tabId)).toEqual(["Small beer"]);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(partyOfBill(billId)).toBe(secondParty.partyId);
    expect(linesNamed(billId)).toEqual(["Octopus"]);
  });

  it("keeps a counter order being paid in full separate from the party's bill made at seating, and its card completes on it", async () => {
    const seatedParty = await seatedWith(venue, "Small beer");
    const orderId = await counterOrder(TORTE);
    const { release, paying } = await wholeBillAtReader(orderId);

    const moved = await moveTo(orderId, seatedParty.tableId, {}, venue.cookie2);
    release();
    const paid = await paying;

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: seatedParty.partyId, billId: orderId });
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(await statusOf(venue, orderId)).toBe("settled");
    expect(fiscalRecordCount(venue, orderId)).toBe(1);
    expect(partyOfBill(orderId)).toBe(seatedParty.partyId);
    expect(linesNamed(orderId)).toEqual(["Torte"]);
    expect(await statusOf(venue, seatedParty.tabId)).toBe("open");
    expect(linesNamed(seatedParty.tabId)).toEqual(["Small beer"]);
  });

  it("keeps the moved bill separate from the receiving table's bill made at seating, with a card refund in progress", async () => {
    const firstParty = await seatedWith(venue, TORTE, "Octopus");
    const secondParty = await seatedWith(venue, "Croquettes");
    const split = await post(
      `/api/bills/${firstParty.tabId}/move-dishes`,
      await observedBillActionBody(venue.db, `/api/bills/${firstParty.tabId}/move-dishes`, {
        lineIds: lineIdsAt(firstParty.tabId, [2]),
        toBillId: null,
        expectedPartyRevision: firstParty.revision,
      }),
    );
    const billId = split.json.billId as string;
    const card = await cardContribution(secondParty.tabId, "3.00");
    const paymentId = (card.json.payment as { id: string }).id;
    const release = venue.card.holdNextRefund();
    const refunding = post(
      `/api/working-orders/${secondParty.tabId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "3.00",
        tipAmount: "0.00",
        reason: "Wrong bill",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    await vi.waitFor(() =>
      expect(
        venue.db.all(
          sql`select id from refunds where bill_payment_id = ${paymentId} and state = 'pending'`,
        ),
      ).toHaveLength(1),
    );

    const moved = await moveTo(billId, secondParty.tableId, {}, venue.cookie2);
    release();
    const refunded = await refunding;

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: secondParty.partyId, billId });
    expect(refunded.status).toBe(200);
    expect(linesNamed(secondParty.tabId)).toEqual(["Croquettes"]);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(partyOfBill(billId)).toBe(secondParty.partyId);
  });
});

describe("two tills moving one counter order", () => {
  for (const first of ["A", "B"] as const) {
    it(`refuses the second till's move, read with no party, as party.out_of_date (till ${first} first)`, async () => {
      const firstParty = await seatedWith(venue, "Small beer");
      const secondParty = await seatedWith(venue, "Small beer");
      const orderId = await counterOrder(TORTE);
      // Each till read the order at the counter, with no party.
      const tillA = () =>
        post(
          `/api/bills/${orderId}/move`,
          {
            to: { tableId: firstParty.tableId },
            partyId: null,
            otherPartyId: firstParty.partyId,
            expectedOtherPartyRevision: firstParty.revision,
          },
          venue.cookie,
        );
      const tillB = () =>
        post(
          `/api/bills/${orderId}/move`,
          {
            to: { tableId: secondParty.tableId },
            partyId: null,
            otherPartyId: secondParty.partyId,
            expectedOtherPartyRevision: secondParty.revision,
          },
          venue.cookie2,
        );
      const [winner, loser] = first === "A" ? [tillA, tillB] : [tillB, tillA];
      const winnerParty = first === "A" ? firstParty : secondParty;

      const won = await winner();
      const revisions = [revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)];
      const lost = await loser();

      expect(won.status).toBe(200);
      expect(won.json).toEqual({ partyId: winnerParty.partyId, billId: orderId });
      expect(lost.status).toBe(409);
      expect(lost.json).toMatchObject({
        code: "party.out_of_date",
        params: { partyId: winnerParty.partyId, revision: revisionOf(winnerParty.partyId) },
      });
      expect([revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)]).toEqual(revisions);
      expect(partyOfBill(orderId)).toBe(winnerParty.partyId);
    });
  }

  it("refuses a move naming a party for a bill another till has taken to the counter", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const read = revisionOf(firstParty.partyId);
    const toCounter = await post(
      `/api/bills/${billId}/move`,
      {
        to: { counter: { zoneId: null } },
        partyId: firstParty.partyId,
        expectedPartyRevision: read,
      },
      venue.cookie,
    );

    const lost = await post(
      `/api/bills/${billId}/move`,
      {
        to: { tableId: secondParty.tableId },
        partyId: firstParty.partyId,
        expectedPartyRevision: read,
        otherPartyId: secondParty.partyId,
        expectedOtherPartyRevision: revisionOf(secondParty.partyId),
      },
      venue.cookie2,
    );

    expect(toCounter.status).toBe(200);
    expect(lost.status).toBe(409);
    expect(lost.json).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: firstParty.partyId, revision: revisionOf(firstParty.partyId) },
    });
    expect(partyOfBill(billId)).toBeNull();
  });

  it("still refuses a party's bill sent with neither a party nor its revision", async () => {
    const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
      otherPartyId: secondParty.partyId,
      expectedOtherPartyRevision: revisionOf(secondParty.partyId),
    });

    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "expectedPartyRevision" },
    });
  });
});

describe("the move route", () => {
  it("refuses a paid bill with 409 bill.paid, changing nothing", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    expect((await cashContribution(billId, "20.00")).status).toBe(200);
    const revisions = [revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)];

    const answer = await moveTo(billId, secondParty.tableId);

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "bill.paid", params: { workingOrderId: billId } });
    expect([revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)]).toEqual(revisions);
    expect(await statusOf(venue, billId)).toBe("settled");
  });

  it("answers 401 without a session", async () => {
    const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);

    const answer = await send(venue.app, "", "POST", `/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
    });

    expect(answer.status).toBe(401);
    expect(answer.json).toMatchObject({ code: "session.required" });
  });

  it("answers a malformed bill id with 409 tab.not_open", async () => {
    const answer = await post(`/api/bills/not-a-uuid/move`, { to: { counter: { zoneId: null } } });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "tab.not_open", params: { tabId: "not-a-uuid" } });
  });

  const BAD_TARGETS: unknown[] = [
    undefined,
    null,
    "counter",
    [],
    {},
    { tableId: 7 },
    { counter: null },
    { counter: {} },
    { counter: { zoneId: 7 } },
    { counter: { zoneId: null, extra: 1 } },
    { tableId: randomUUID(), counter: { zoneId: null } },
    { tableId: randomUUID(), extra: 1 },
  ];

  it.each(BAD_TARGETS.map((to) => ({ to })))(
    "answers the target $to with 400 management.request_invalid, changing nothing",
    async ({ to }) => {
      const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
      const revision = revisionOf(firstParty.partyId);

      const answer = await post(`/api/bills/${billId}/move`, {
        to,
        expectedPartyRevision: revision,
      });

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "to" },
      });
      expect(revisionOf(firstParty.partyId)).toBe(revision);
    },
  );

  it("answers a malformed table id as the seat and tab routes do, with 404 table.not_found", async () => {
    const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const revision = revisionOf(firstParty.partyId);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: "not-a-uuid" },
      expectedPartyRevision: revision,
    });

    expect(answer.status).toBe(404);
    expect(answer.json).toMatchObject({
      code: "table.not_found",
      params: { tableId: "not-a-uuid" },
    });
    expect(revisionOf(firstParty.partyId)).toBe(revision);
  });

  it("answers a malformed counter zone id as the sale route does, with 400 shared.invalid_id", async () => {
    const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const revision = revisionOf(firstParty.partyId);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { counter: { zoneId: "not-a-uuid" } },
      expectedPartyRevision: revision,
    });

    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({
      code: "shared.invalid_id",
      params: { kind: "ServiceZoneId", value: "not-a-uuid" },
    });
    expect(revisionOf(firstParty.partyId)).toBe(revision);
  });

  it.each([["merge"], ["separate"], ["together"], [null], [1]])(
    "A803 no merge flag: a bills key of any value, including an invalid one, is ignored (%j)",
    async (bills) => {
      const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);

      const answer = await moveTo(billId, secondParty.tableId, { bills });

      expect(answer.status).toBe(200);
      expect(answer.json).toEqual({ partyId: secondParty.partyId, billId });
      expect(partyOfBill(billId)).toBe(secondParty.partyId);
      expect(await statusOf(venue, billId)).toBe("open");
      expect(await statusOf(venue, secondParty.tabId)).toBe("open");
    },
  );

  it.each([
    ["expectedPartyRevision", -1],
    ["expectedOtherPartyRevision", "3"],
    ["otherPartyId", "not-a-uuid"],
    ["closedZoneId", "not-a-uuid"],
  ])("answers a malformed %s with 400 management.request_invalid", async (field, value) => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
      expectedPartyRevision: revisionOf(firstParty.partyId),
      otherPartyId: secondParty.partyId,
      expectedOtherPartyRevision: revisionOf(secondParty.partyId),
      [field]: value,
    });

    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({ code: "management.request_invalid", params: { field } });
  });

  it("answers a move sent with the target read free (otherPartyId null) to a table a party now holds with 409 party.out_of_date, changing nothing", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const revisions = [revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)];

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
      expectedPartyRevision: revisions[0],
      partyId: firstParty.partyId,
      otherPartyId: null,
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: secondParty.partyId, revision: revisions[1] },
    });
    expect([revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)]).toEqual(revisions);
    expect(partyOfBill(billId)).toBe(firstParty.partyId);
  });

  it("refuses a move to a table taken off today with 409 table.taken_off, changing nothing", async () => {
    const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const off = await freeTable();
    venue.db.run(sql`update dining_tables set taken_off = 1 where id = ${off}`);
    const revision = revisionOf(firstParty.partyId);

    const answer = await moveTo(billId, off, { otherPartyId: null });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "table.taken_off", params: { tableId: off } },
    });
    expect(revisionOf(firstParty.partyId)).toBe(revision);
    expect(partyOfBill(billId)).toBe(firstParty.partyId);
    expect(holderOf(off)).toBeNull();
  });

  it("takes a move sent with the target read free (otherPartyId null) to a table still free, opening a new party there", async () => {
    const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const to = await freeTable();

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: to },
      expectedPartyRevision: revisionOf(firstParty.partyId),
      partyId: firstParty.partyId,
      otherPartyId: null,
    });

    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ partyId: expect.any(String), billId });
    expect(answer.json.partyId).not.toBe(firstParty.partyId);
    expect(partyOfBill(billId)).toBe(answer.json.partyId);
    expect(holderOf(to)).toBe(answer.json.partyId);
  });

  it("A803 waiting copy: moves a bill holding a held dish to a free table, where the new party's Current orders lists it in a held group", async () => {
    const firstParty = await seatedWith(venue);
    const placed = await post(`/api/parties/${firstParty.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, firstParty.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(firstParty.partyId),
      groups: [
        { lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }], release: "fire" },
        { lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }], release: "hold" },
      ],
    });
    expect(placed.status).toBe(200);
    const [cakeLine] = venue.db.all<{ id: string }>(
      sql`select id from working_order_lines where working_order_id = ${firstParty.tabId} and name = ${TORTE}`,
    );
    const to = await freeTable();

    const answer = await moveTo(firstParty.tabId, to, {
      partyId: firstParty.partyId,
      otherPartyId: null,
    });

    expect(answer.status).toBe(200);
    const partyId = answer.json.partyId as string;
    expect(partyId).not.toBe(firstParty.partyId);
    const read = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/parties/${partyId}/current-orders`,
    );
    expect(read.status).toBe(200);
    const groups = read.json.groups as { state: string; rows: { lineId: string }[] }[];
    expect(
      groups.filter((group) => group.rows.some((row) => row.lineId === cakeLine!.id)),
    ).toMatchObject([{ state: "held" }]);
  });

  it("answers a move sent with the target read free to its own party's table with 409 table.already_in_party, changing nothing", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const revisions = [revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)];

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: firstParty.tableId },
      expectedPartyRevision: revisions[0],
      partyId: firstParty.partyId,
      otherPartyId: null,
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "table.already_in_party",
      params: { tableId: firstParty.tableId },
    });
    expect([revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)]).toEqual(revisions);
    expect(partyOfBill(billId)).toBe(firstParty.partyId);
  });

  it("answers a move sent with the target read free and another party's revision with 400, changing nothing", async () => {
    const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const revision = revisionOf(firstParty.partyId);
    const to = await freeTable();

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: to },
      expectedPartyRevision: revision,
      partyId: firstParty.partyId,
      otherPartyId: null,
      expectedOtherPartyRevision: 3,
    });

    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "otherPartyId" },
    });
    expect(revisionOf(firstParty.partyId)).toBe(revision);
    expect(partyOfBill(billId)).toBe(firstParty.partyId);
    expect(holderOf(to)).toBeNull();
  });

  it("answers the other party's revision sent without its id with 400, changing nothing", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const revisions = [revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)];

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
      expectedPartyRevision: revisions[0],
      expectedOtherPartyRevision: revisions[1],
    });

    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "otherPartyId" },
    });
    expect([revisionOf(firstParty.partyId), revisionOf(secondParty.partyId)]).toEqual(revisions);
    expect(partyOfBill(billId)).toBe(firstParty.partyId);
  });

  it("takes the other party's id in upper case as in lower", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
      expectedPartyRevision: revisionOf(firstParty.partyId),
      otherPartyId: secondParty.partyId.toUpperCase(),
      expectedOtherPartyRevision: revisionOf(secondParty.partyId),
    });

    expect(answer.status).toBe(200);
    expect(partyOfBill(billId)).toBe(secondParty.partyId);
  });

  it("answers a move to a table the party it read there has left with 409 party.out_of_date", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const read = {
      expectedPartyRevision: revisionOf(firstParty.partyId),
      otherPartyId: secondParty.partyId,
      expectedOtherPartyRevision: revisionOf(secondParty.partyId),
    };
    const left = await post(`/api/parties/${secondParty.partyId}/move`, {
      toTableId: await freeTable(),
      expectedPartyRevision: read.expectedOtherPartyRevision,
    });
    expect(left.status).toBe(200);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { tableId: secondParty.tableId },
      ...read,
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "party.out_of_date",
      params: { partyId: secondParty.partyId, revision: revisionOf(secondParty.partyId) },
    });
    expect(partyOfBill(billId)).toBe(firstParty.partyId);
  });

  it("keeps the bill separate by default, moves a party's first bill while it holds another, and answers the new codes with 409", async () => {
    const { firstParty, secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const own = await moveTo(billId, firstParty.tableId);
    const first = await post(`/api/bills/${firstParty.tabId}/move`, {
      to: { counter: { zoneId: null } },
      expectedPartyRevision: revisionOf(firstParty.partyId),
    });

    const moved = await moveTo(billId, secondParty.tableId);

    expect(own.status).toBe(409);
    expect(own.json).toMatchObject({
      code: "table.already_in_party",
      params: { tableId: firstParty.tableId },
    });
    expect(first.status).toBe(200);
    expect(first.json).toEqual({ partyId: null, billId: firstParty.tabId });
    expect(partyOfBill(firstParty.tabId)).toBeNull();
    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: secondParty.partyId, billId });
    expect(await statusOf(venue, billId)).toBe("open");
    expect(partyOfBill(billId)).toBe(secondParty.partyId);
  });

  it("moving Bill 1 onto a party with a Bill 1 numbers the incoming bill 2", async () => {
    const firstParty = await seatedWith(venue, TORTE);
    const secondParty = await seatedWith(venue, "Small beer");
    const numberOf = (billId: string) =>
      venue.db.all(sql`select bill_number from working_orders where id = ${billId}`);
    expect(numberOf(firstParty.tabId)).toEqual([{ bill_number: 1 }]);
    expect(numberOf(secondParty.tabId)).toEqual([{ bill_number: 1 }]);

    const answer = await moveTo(firstParty.tabId, secondParty.tableId);

    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ partyId: secondParty.partyId, billId: firstParty.tabId });
    expect(numberOf(firstParty.tabId)).toEqual([{ bill_number: 2 }]);
    expect(numberOf(secondParty.tabId)).toEqual([{ bill_number: 1 }]);
  });

  it("A803 no main bill (move): a bill moved onto a table held by another party stays its own open bill, beside the open bill already there", async () => {
    const { secondParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);

    const answer = await moveTo(billId, secondParty.tableId);

    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ partyId: secondParty.partyId, billId });
    expect(await statusOf(venue, billId)).toBe("open");
    expect(partyOfBill(billId)).toBe(secondParty.partyId);
    expect(await statusOf(venue, secondParty.tabId)).toBe("open");
  });

  it("moves a bill to the counter in the requested zone and clears its party and number", async () => {
    const { firstParty, billId } = await splitAtTwoParties([TORTE, "Octopus"], [2]);
    const identity = () =>
      venue.db.all(sql`select party_id, bill_number from working_orders where id = ${billId}`);
    expect(identity()).toEqual([{ party_id: firstParty.partyId, bill_number: 2 }]);

    const answer = await post(`/api/bills/${billId}/move`, {
      to: { counter: { zoneId: ticketThenPayZone.toUpperCase() } },
      partyId: firstParty.partyId,
      expectedPartyRevision: revisionOf(firstParty.partyId),
    });

    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ partyId: null, billId });
    expect(identity()).toEqual([{ party_id: null, bill_number: null }]);
    const [context] = venue.db.all<{ zone_id: string }>(
      sql`select zone_id from working_orders where id = ${billId}`,
    );
    expect(context!.zone_id).toBe(ticketThenPayZone);
  });
});

it("sends a saved Counter addition when moving the order to a table", async () => {
  await inTx(venue, (tx) =>
    setZoneSalePolicyOverride(tx, ticketThenPayZone, "paidWhen", "ticket_then_pay"),
  );
  onTestFinished(() =>
    inTx(venue, (tx) => setZoneSalePolicyOverride(tx, ticketThenPayZone, "paidWhen", null)),
  );
  const party = await seatedWith(venue, "Small beer");
  const id = randomUUID();
  const deps = {
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
  };
  await parkOrder(deps, venue.cfg, {
    id,
    zoneId: ticketThenPayZone,
    operatorId: venue.operatorId,
    lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
  });
  await placeOrder(deps, venue.cfg, id, venue.operatorId);
  await inTx(venue, (tx) =>
    saveCounterAddition(tx, venue, venue.operatorId, id, venue.offerFor("Croquettes")),
  );
  const stamps = () =>
    venue.db.all(
      sql`select sent_at from working_order_lines where working_order_id=${id} and line_no=2`,
    );
  expect(stamps()).toEqual([{ sent_at: null }]);
  expect((await moveTo(id, party.tableId)).json).toMatchObject({
    partyId: party.partyId,
    billId: id,
  });
  expect(stamps()).toEqual([{ sent_at: expect.any(String) }]);
});

describe("moving dishes where the table pays before sending", () => {
  /** The venue, seating in a zone that takes payment afterwards. */
  let payLater: BillVenue;
  const setOctopusCourse = (courseId: string | null) =>
    inTx(venue, (tx) => tx.update(products).set({ courseId }).where(eq(products.name, "Octopus")));
  const setPayFirst = (tablePayFirst: boolean) =>
    inTx(venue, (tx) =>
      tx.update(floorZones).set({ tablePayFirst }).where(eq(floorZones.id, venue.zoneId)),
    );
  beforeAll(async () => {
    const { id: zoneId } = await seedZone(venue.db, { name: "Pays afterwards" });
    await inTx(venue, (tx) => offerProducts(tx, { zone: { zoneId }, orderStart: "table" }));
    payLater = { ...venue, zoneId };
    // An arriving dish is grouped by its course: Octopus has one, Croquettes none.
    const course = { id: randomUUID(), name: "Moved starters", displayOrder: 90 };
    await venue.db.insert(kitchenCourses).values(course);
    await setOctopusCourse(course.id);
    await setPayFirst(true);
  });
  afterAll(async () => {
    await setPayFirst(false);
    await setOctopusCourse(null);
  });

  async function ok(path: string, body: unknown, method = "POST") {
    body = await observedDraftCommandBody(venue.db, method, path, body);
    body = await observedBillActionBody(venue.db, path, body);
    body = await observedTableActionBody(venue.db, path, body);
    const answer = await send(venue.app, venue.cookie, method, path, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer.json;
  }

  /** Octopus and Croquettes, saved by Pay and send with no money taken. */
  async function savedRound() {
    const party = await seatedWith(venue);
    const drafts = `/api/parties/${party.partyId}/drafts`;
    const lines = ["Octopus", "Croquettes"].map((name) => ({
      menuItemId: venue.offerFor(name),
      quantity: "1",
    }));
    const save = { billId: party.tabId, draftId: null, revision: 0, lines };
    const saved = await ok(drafts, save, "PUT");
    const draft = saved.draft as { id: string; revision: number; lines: { id: string }[] };
    await ok(`${drafts}/${draft.id}/submit`, {
      intent: "pay-and-send",
      dining: "eat_in",
      submissionId: randomUUID(),
      draftRevision: draft.revision,
      expectedPartyRevision: revisionOf(party.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lineIds: draft.lines.map(({ id }) => id), release: "fire" }],
    });
    return party;
  }

  /** Moves the bill's dish on line `lineNo` to the table, and returns its new bill's id. */
  async function moveDish(
    from: { partyId: string; tabId: string },
    lineNo: number,
    toTableId: string,
    extra: Record<string, unknown> = {},
  ) {
    const moved = await ok(`/api/bills/${from.tabId}/move-dishes`, {
      lineIds: lineIdsAt(from.tabId, [lineNo]),
      toTableId,
      expectedPartyRevision: revisionOf(from.partyId),
      ...extra,
    });
    return moved.billId as string;
  }

  /** The bill's kitchen items, and whether the kitchen was asked to make each. */
  const kitchenRows = (billId: string) =>
    venue.db.all<{ name: string; id: string; fired: number }>(
      sql`select l.name, t.id, t.fired_at is not null as fired from ticket_items t
          join working_order_lines l on l.id = t.working_order_line_id
          where l.working_order_id = ${billId} order by l.line_no`,
    );
  const ungrouped = async (billId: string) => {
    const path = `/api/parties/${partyOfBill(billId)}/current-orders`;
    const { json } = await send(venue.app, venue.cookie, "GET", path);
    return json.ungrouped;
  };
  async function payInFull(billId: string) {
    const { outstanding } = await getBillBalance(venue, billId, { now: new Date() });
    const body = {
      submissionId: randomUUID(),
      kind: "contribution" as const,
      amount: outstanding,
      method: "cash" as const,
      tendered: outstanding,
      applied: outstanding,
      tip: "0.00",
    };
    // The second is the same press sent again.
    for (let press = 0; press < 2; press++)
      expect(await pay(billId, body)).toMatchObject({ status: 200 });
    expect(await statusOf(venue, billId)).toBe("settled");
  }

  /** Pays for a bill whose dishes wait for payment, and finds each sent once. */
  async function expectSentByPayment(billId: string, ...names: string[]) {
    expect(kitchenRows(billId)).toEqual([]);
    expect(await ungrouped(billId)).toMatchObject(
      names.map((name) => ({ name, billStatus: "open", released: false, kitchen: null })),
    );
    await payInFull(billId);
    expect(kitchenRows(billId)).toMatchObject(names.map((name) => ({ name, fired: 1 })));
  }

  it.each([
    { name: "Octopus", lineNo: 1 },
    { name: "Croquettes", lineNo: 2 },
  ])("one dish moved to a free table: $name", async ({ name, lineNo }) => {
    const party = await savedRound();
    const moved = await moveDish(party, lineNo, await freeTable());
    await expectSentByPayment(moved, name);
    await expectSentByPayment(party.tabId, name === "Octopus" ? "Croquettes" : "Octopus");
  });

  it("one dish moved to a table with guests", async () => {
    const guests = await seatedWith(venue);
    const party = await savedRound();
    const moved = await moveDish(party, 2, guests.tableId, {
      otherPartyId: guests.partyId,
      expectedOtherPartyRevision: revisionOf(guests.partyId),
      expectedEdits: await inTx(venue, async (tx) =>
        [await readBillEditState(tx, party.tabId), await readBillEditState(tx, guests.tabId)].sort(
          (a, b) => (a.billId < b.billId ? -1 : 1),
        ),
      ),
    });
    expect(partyOfBill(moved)).toBe(guests.partyId);
    await expectSentByPayment(moved, "Croquettes");
  });

  it.each([
    ["is sent as it arrives at a free table", true],
    ["waits, with an alert, when neither table was asked about allergies", false],
  ])("a free dish %s", async (_, answered) => {
    const party = await savedRound();
    await seedGivenAwayLine(venue, party.tabId, 2);
    if (!answered) await clearPartyAllergyForTest(venue.db, party.partyId);

    const moved = await moveDish(party, 2, await freeTable());

    expect(await statusOf(venue, moved)).toBe("open");
    expect(kitchenRows(moved)).toMatchObject(answered ? [{ name: "Croquettes", fired: 1 }] : []);
    expect(
      venue.db.all(sql`select json_extract(params, '$.dishes') as dishes from incidents
        where code = 'route.dish_not_sent'
        and json_extract(params, '$.workingOrderId') = ${moved}`),
    ).toEqual(answered ? [] : [{ dishes: "Croquettes" }]);
    expect(kitchenRows(party.tabId)).toEqual([]);
  });

  it.each(["once", "again and back"])("a whole bill moved to a free table, %s", async (moves) => {
    const { tabId, tableId } = await savedRound();
    const tables = [await freeTable()];
    if (moves !== "once") tables.push(await freeTable(), tableId);
    for (const to of tables) expect(await moveTo(tabId, to)).toMatchObject({ status: 200 });
    expect(holderOf(tables.at(-1)!)).toBe(partyOfBill(tabId));
    await expectSentByPayment(tabId, "Octopus", "Croquettes");
  });

  it("joined tables split", async () => {
    const { partyId, tabId } = await savedRound();
    const tableId = await freeTable();
    await ok(`/api/parties/${partyId}/join`, {
      tableId,
      expectedPartyRevision: revisionOf(partyId),
    });
    const split = await ok(`/api/parties/${partyId}/split-table`, {
      tableId,
      selection: { wholeBillIds: [], loose: [{ billId: tabId, lineIds: lineIdsAt(tabId, [2]) }] },
      expectedPartyRevision: revisionOf(partyId),
    });
    await expectSentByPayment((split.billIds as string[]).at(-1)!, "Croquettes");
    await expectSentByPayment(tabId, "Octopus");
  });

  it("a whole bill moved to guests never asked about allergies leaves them unanswered", async () => {
    const { tabId } = await savedRound();
    const tableId = await freeTable();
    await ok(`/api/tables/${tableId}/seat`, {});
    const partyId = holderOf(tableId);
    expect(await moveTo(tabId, tableId)).toMatchObject({ status: 200 });
    expect(partyOfBill(tabId)).toBe(partyId);
    expect(
      venue.db.all(sql`select allergy_answer as answer from parties where id = ${partyId}`),
    ).toEqual([{ answer: null }]);
  });

  it("leaves a dish already sent as it is when its bill is paid", async () => {
    const { tabId } = await seatedWith(payLater, "Octopus", "Croquettes");
    const before = kitchenRows(tabId);
    expect(before).toMatchObject([
      { name: "Octopus", fired: 1 },
      { name: "Croquettes", fired: 1 },
    ]);
    expect(await moveTo(tabId, await freeTable())).toMatchObject({ status: 200 });
    expect(await ungrouped(tabId)).toEqual([]);
    await payInFull(tabId);
    expect(kitchenRows(tabId)).toEqual(before);
  });
});
