import { canTransferPaidCounter, checkPaidCounter } from "./move-paid-bill.js";
import { TORTE } from "./testing/venue-dessert.js";
import { closeZeroBill } from "./bill-payments.js";
import { getBillBalance } from "./bill-balance.js";
import { addFixtureExtra } from "./testing/portion-bill.js";
import { seedZone } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { departmentOf } from "./testing/party-venue.js";
import {
  readProfileServiceAccess,
  setProfileServiceAccess,
  setRoutingCell,
} from "@waitron/venue-service";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  billPayments,
  collectionSchedule,
  refunds,
  tenders,
  devices,
  invoiceSeries,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { recordCorrection } from "@waitron/core";
import { loginWithPin } from "@waitron/identity";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { readBillEditState } from "./bill-editing.js";
import { VENUE_SERVICE } from "./modules.js";
import { listCounterWaiting, markCollected } from "./working-order-counter.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { createStation } from "./kitchen.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { parkOrder } from "./working-order-open.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import {
  inTx,
  provisionBillVenue,
  fiscalRecordCount,
  seedHandOverBeforePayment,
  send,
  tabWith,
} from "./testing/bill-venue.js";
import {
  billRefundFields,
  payFreshCounterInCash,
  paySavedBillInCash,
  takeBillPayment,
} from "./testing/bill-payment-fixture.js";
import { runServiceCommand } from "./parties.js";
import type { BillVenue } from "./testing/bill-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { openTillSession } from "./testing/session-device.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { closeRevision } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

let venue: BillVenue;
/** The operator's open session on `venue.cfg`'s device, which a bill payment is taken under. */
let operator: { personId: string; sessionId: string };
type CounterFixture = "ticket_then_pay" | "issued" | "prepay";
const zones = {} as Record<"ticket_then_pay" | "prepay", string>;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    operator = {
      personId: venue.operatorId,
      sessionId: await openTillSession(db, {
        deviceId: venue.cfg.origin.deviceId,
        personId: venue.operatorId,
      }),
    };
    for (const mode of ["ticket_then_pay", "prepay"] as const) {
      zones[mode] = await inTx(venue, async (tx) => {
        const [zone] = [await seedZone(tx, { name: `Counter ${mode}` })];
        await offerProducts(tx, {
          zone: { zoneId: zone!.id },
          orderStart: "counter",
        });
        if (mode === "ticket_then_pay") {
          await tx.execute(sql`
            update floor_zones set paid_when = 'ticket_then_pay'
            where id = ${zone!.id}`);
        }
        return zone!.id;
      });
    }
    // Small beer is poured at the bar: it goes to no station, so an order of it alone has no kitchen
    // ticket.
    await inTx(venue, async (tx) => {
      const [item] = (
        await tx.execute<{ product_id: string }>(
          sql`select product_id from menu_items where id = ${venue.offerFor("Small beer")}`,
        )
      ).rows;
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: item!.product_id }, zoneId: null },
        { kind: "no_preparation" },
      );
    });
  },
});

const deps = () => ({ db: venue.db, backend: venue.backend, clock: venue.clock });

/** A counter order of one of each named dish in the zone of `mode`, parked and still open. */
async function parked(mode: CounterFixture, ...names: string[]): Promise<string> {
  const id = randomUUID();
  await parkOrder(deps(), venue.cfg, {
    id,
    zoneId: zones[mode === "issued" ? "ticket_then_pay" : mode],
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    operatorId: venue.operatorId,
  });
  return id;
}

/** A counter order sent to the kitchen without payment. */
async function placed(mode: CounterFixture, ...names: string[]): Promise<string> {
  const id = await parked(mode, ...names);
  await placeOrder(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
  if (mode === "issued")
    await issueOrderInvoice(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
  return id;
}

async function orderRow(id: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, id)),
  );
  return row!;
}

function ticketItemCount(id: string): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from ticket_items where working_order_line_id in (select id from working_order_lines where working_order_id = ${id})`,
  );
  return Number(row!.count);
}

function saleCount(id: string): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from sales where working_order_id = ${id}`,
  );
  return Number(row!.count);
}

describe("handing over a counter order sent without payment", () => {
  it("saves an F1 recipient on a placed ticket before any invoice exists", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    const before = await orderRow(id);
    expect(before.status).toBe("placed");
    expect(saleCount(id)).toBe(0);

    const saved = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/working-orders/${id}/invoice-choice`,
      {
        revision: before.revision,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer Ltd",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(saved).toEqual({ status: 200, json: { revision: before.revision + 1 } });
    const after = await orderRow(id);
    expect(after.status).toBe("placed");
    expect(after.invoiceType).toBe("F1");
    expect(after.recipientTaxId).toBe("B12345674");
    expect(after.recipientLegalName).toBe("Customer Ltd");
    expect(after.recipientAddress).toBe("2 Main Street, 28013 Madrid, Madrid");
    expect(after.recipientCountryCode).toBe("ES");
    expect(saleCount(id)).toBe(0);
  });

  it("refuses to change a placed order after its simplified invoice was issued", async () => {
    const id = await placed("issued", TORTE);
    const before = await orderRow(id);
    expect(before.status).toBe("placed");
    expect(saleCount(id)).toBe(1);

    const refused = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/working-orders/${id}/invoice-choice`,
      {
        revision: before.revision,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer Ltd",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(refused).toEqual({
      status: 409,
      json: { code: "invoice.choice_locked", params: {} },
    });
    expect(await orderRow(id)).toEqual(before);
    expect(saleCount(id)).toBe(1);
  });

  it.each(["ticket_then_pay", "issued"] as const)(
    "refuses to hand over a placed, fired %s order",
    async (mode) => {
      const id = await placed(mode, TORTE);
      const before = await orderRow(id);
      expect(before.status).toBe("placed");
      expect(before.collectedAt).toBeNull();

      const refused = await send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`);

      expect(refused).toEqual({
        status: 409,
        json: { code: "working_order.not_settled", params: { workingOrderId: id } },
      });
      expect(await orderRow(id)).toEqual(before);
    },
  );

  it("refuses counter handover while a paid table bill still has kitchen food to serve", async () => {
    const id = await tabWith(venue, "Seafood rice");
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    await collectCash(id);
    const before = await orderRow(id);
    expect(before.status).toBe("settled");
    expect(before.partyId).not.toBeNull();
    expect(ticketItemCount(id)).toBeGreaterThan(0);
    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.not_settled",
    });
    expect(await orderRow(id)).toEqual(before);
  });

  it("refuses a second handover of a settled order (working_order.already_collected)", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    await markCollected({ db: venue.db }, venue.cfg, id);
    const first = (await orderRow(id)).collectedAt;

    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.already_collected",
      params: { workingOrderId: id },
    });
    expect((await orderRow(id)).collectedAt).toBe(first);
  });

  it("refuses an open counter order (working_order.not_settled)", async () => {
    const id = await parked("ticket_then_pay", TORTE);
    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.not_settled",
      params: { workingOrderId: id },
    });
    expect((await orderRow(id)).collectedAt).toBeNull();
  });

  it("refuses a placed order with no kitchen ticket (working_order.not_settled)", async () => {
    const id = await placed("ticket_then_pay", "Small beer");
    expect(ticketItemCount(id)).toBe(0);
    const before = await orderRow(id);

    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.not_settled",
      params: { workingOrderId: id },
    });
    expect(await orderRow(id)).toEqual(before);
  });

  it("refuses a presented table bill, even in a mode that takes payment after sending (working_order.not_settled)", async () => {
    const id = await tabWith(venue, "Seafood rice");
    await inTx(venue, (tx) => VENUE_SERVICE.retargetOrderContext(tx, id, zones.ticket_then_pay));
    const context = await inTx(venue, (tx) => VENUE_SERVICE.findOrderContext(tx, id));
    expect(context?.serviceMode).toBe("ticket_then_pay");
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    const before = await orderRow(id);
    expect(before.status).toBe("placed");
    expect(before.partyId).not.toBeNull();
    expect(ticketItemCount(id)).toBeGreaterThan(0);

    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.not_settled",
      params: { workingOrderId: id },
    });
    expect(await orderRow(id)).toEqual(before);
  });

  it("refuses a placed order whose service mode takes payment first (working_order.not_settled)", async () => {
    const id = await placed("prepay", TORTE);
    expect(ticketItemCount(id)).toBeGreaterThan(0);

    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.not_settled",
      params: { workingOrderId: id },
    });
    expect((await orderRow(id)).collectedAt).toBeNull();
  });

  it("files nothing when it refuses handover of a placed order", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "working_order.not_settled",
    });
    expect(saleCount(id)).toBe(0);
    expect(fiscalRecordCount(venue, id)).toBe(0);
  });
});

/** Long enough that two writes a case compares land on different milliseconds. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function collectCash(id: string, amount = "50.00") {
  return paySavedBillInCash(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    operator,
    id,
    amount,
  );
}

async function closeCreditedBill(id: string) {
  const { invoice } = await closeZeroBill(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    id,
    {
      expectedEdit: await readBillEditState(venue.db, id),
      ...closeRevision(venue, id),
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "0.00",
      method: "cash",
      tendered: "50.00",
      applied: "0.00",
      tip: "0.00",
    },
    operator,
  );
  return invoice;
}

function collectByCardRequest(id: string, outstanding: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: id,
    kind: "share",
    shareOf: 1,
    method: "card",
    entry: "reader",
    applied: outstanding,
    tip: "0.00",
  });
}

async function collectByCard(id: string): Promise<void> {
  const { outstanding } = await getBillBalance(deps(), id, { now: new Date() });
  const out = await collectByCardRequest(id, outstanding);
  expect(out.status, JSON.stringify(out.json)).toBe(200);
  expect(out.json.outcome).toBe("received");
}

async function collectByCardAfterLostReply(id: string): Promise<void> {
  const { outstanding } = await getBillBalance(deps(), id, { now: new Date() });
  const before = venue.card.collectCalls.length;
  venue.card.crashNextCollect("captured");
  expect((await collectByCardRequest(id, outstanding)).status).toBe(500);
  const recovered = await collectByCardRequest(id, outstanding);
  expect(recovered.status, JSON.stringify(recovered.json)).toBe(200);
  expect(recovered.json.outcome).toBe("received");
  expect(venue.card.collectCalls).toHaveLength(before + 1);
}

/** Records a corrective for the bill's whole issued invoice, so it owes nothing. */
async function creditWholeInvoice(billId: string): Promise<void> {
  const [issued] = venue.db.all<{ id: string }>(
    sql`select id from sales where working_order_id = ${billId}`,
  );
  await inTx(venue, async (tx) => {
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
      );
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurant",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: brandSaleId(issued!.id),
      total: "-18.00",
      lines: [
        {
          lineNo: 1,
          name: "Discount",
          descriptions: { [venue.cfg.locale]: "Discount" },
          quantity: "-1",
          unitPrice: "14.88",
          vatRate: "21.00",
          lineTotal: "-14.88",
        },
      ],
      clock: venue.clock,
      authz: { sessionId: session.id },
    });
  });
}

describe("paying a counter order that was handed over before payment", () => {
  it.each([
    ["ticket_then_pay", "cash", collectCash],
    ["ticket_then_pay", "card", collectByCard],
    ["issued", "cash", collectCash],
    ["issued", "card", collectByCard],
    ["ticket_then_pay", "card, its reply lost,", collectByCardAfterLostReply],
    ["issued", "card, its reply lost,", collectByCardAfterLostReply],
  ] as const)(
    "a %s order paid by %s settles once, keeps its handover time and fires nothing again",
    async (mode, _method, pay) => {
      const id = await placed(mode, TORTE);
      const tickets = ticketItemCount(id);
      expect(tickets).toBeGreaterThan(0);
      const salesBefore = saleCount(id);
      const handedOverAt = await seedHandOverBeforePayment(venue, id);
      await tick();

      await pay(id);

      const after = await orderRow(id);
      expect(after.status).toBe("settled");
      expect(after.settledAt).not.toBe(handedOverAt);
      expect(after.collectedAt).toBe(handedOverAt);
      expect(saleCount(id)).toBe(1);
      expect(salesBefore).toBe(mode === "issued" ? 1 : 0);
      expect(fiscalRecordCount(venue, id)).toBe(1);
      expect(ticketItemCount(id)).toBe(tickets);
    },
  );

  it("an already-issued order that owes nothing once corrected keeps its handover time", async () => {
    const id = await placed("issued", TORTE);
    const handedOverAt = await seedHandOverBeforePayment(venue, id);
    await creditWholeInvoice(id);
    await tick();

    const ticket = await closeCreditedBill(id);

    expect(ticket.tender).toEqual({ method: "unpaid" });
    const after = await orderRow(id);
    expect(after.status).toBe("settled");
    expect(after.settledAt).not.toBe(handedOverAt);
    expect(after.collectedAt).toBe(handedOverAt);
  });

  it("a placed order paid without a handover is not handed over by the payment", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    const after = await orderRow(id);
    expect(after.status).toBe("settled");
    expect(after.collectedAt).toBeNull();
  });
});

/** The counter waiting list's row for this order, if it lists it. */
async function waitingRow(id: string): Promise<Record<string, unknown> | undefined> {
  const answer = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
  expect(answer.status).toBe(200);
  return (answer.json as unknown as Record<string, unknown>[]).find((row) => row.id === id);
}

/** How many of the stations this order's dishes went to list it on their queue, of how many. */
async function stationQueuesListing(id: string): Promise<{ listing: number; stations: number }> {
  const stations = venue.db.all<{ stationId: string }>(
    sql`select distinct station_id as stationId from ticket_items where working_order_line_id in (select id from working_order_lines where working_order_id = ${id})`,
  );
  let listing = 0;
  for (const { stationId } of stations) {
    const queue = await inTx(venue, (tx) => listStationQueue(tx, stationId));
    if (queue.some((group) => group.orderId === id)) listing++;
  }
  return { listing, stations: stations.length };
}

/** Pays a placed already-issued order whose corrective leaves nothing owed. */
async function collectOwingNothing(id: string): Promise<void> {
  await creditWholeInvoice(id);
  expect((await closeCreditedBill(id)).tender).toEqual({ method: "unpaid" });
}

describe("paying a counter order sent without payment, before it is handed over", () => {
  it.each([
    ["ticket_then_pay", "cash", collectCash],
    ["ticket_then_pay", "card", collectByCard],
    ["issued", "cash", collectCash],
    ["issued", "card", collectByCard],
    ["ticket_then_pay", "card, its reply lost,", collectByCardAfterLostReply],
    ["issued", "card, its reply lost,", collectByCardAfterLostReply],
    ["issued", "a corrective owing nothing", collectOwingNothing],
  ] as const)(
    "a %s order paid by %s records no handover, and stays waiting and on its station queue",
    async (mode, _method, pay) => {
      const id = await placed(mode, TORTE);

      await pay(id);

      const after = await orderRow(id);
      expect(after.status).toBe("settled");
      expect(after.collectedAt).toBeNull();
      expect(await waitingRow(id)).toMatchObject({
        status: "settled",
        settledAt: after.settledAt,
        collectedAt: null,
        canHandOver: true,
      });
      expect(await stationQueuesListing(id)).toEqual({ listing: 1, stations: 1 });
    },
  );

  it.each([
    ["ticket_then_pay", "cash", collectCash],
    ["issued", "card", collectByCard],
  ] as const)(
    "a %s order paid by %s, then handed over, records the handover's own time and leaves the waiting list and its station queue",
    async (mode, _method, pay) => {
      const id = await placed(mode, TORTE);
      await pay(id);
      const paidAt = (await orderRow(id)).settledAt!;
      await tick();

      const handedOver = await send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`);

      expect(handedOver.status).toBe(200);
      const after = await orderRow(id);
      expect(after.settledAt).toBe(paidAt);
      expect(after.collectedAt).not.toBeNull();
      expect(Date.parse(after.collectedAt!)).toBeGreaterThan(Date.parse(paidAt));
      expect(await waitingRow(id)).toBeUndefined();
      expect(await stationQueuesListing(id)).toEqual({ listing: 0, stations: 1 });
    },
  );
});

describe("paying a pay-first counter order", () => {
  it("a pay-first order paid by card before it was sent records no handover, and stays waiting and on its station queue", async () => {
    const id = randomUUID();
    const out = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: id,
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      dining: "eat_in",
      basket: {
        zoneId: zones.prepay,
        lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      },
    });
    expect(out.status, JSON.stringify(out.json)).toBe(200);
    expect(out.json.outcome).toBe("received");

    expect((await orderRow(id)).collectedAt).toBeNull();
    expect(await waitingRow(id)).toMatchObject({ status: "settled", canHandOver: true });
    expect(await stationQueuesListing(id)).toEqual({ listing: 1, stations: 1 });
  });
});

describe("paying a counter order never sent, in a mode that sends before payment", () => {
  async function payInFull(id: string, submissionId: string, amount: string) {
    return takeBillPayment(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      {
        submissionId,
        kind: "contribution",
        amount,
        method: "cash",
        tendered: amount,
        applied: amount,
        tip: "0.00",
      },
      operator,
    );
  }

  it.each(["ticket_then_pay", "issued"] as const)(
    "%s: an order paid off by a bill payment sends its dish, and the same payment sent again sends nothing more",
    async (mode) => {
      const id = await parked(mode, TORTE);
      const submissionId = randomUUID();

      await payInFull(id, submissionId, "18.00");

      expect((await orderRow(id)).status).toBe("settled");
      expect(saleCount(id)).toBe(1);
      expect(ticketItemCount(id)).toBe(1);

      await payInFull(id, submissionId, "18.00");

      expect(saleCount(id)).toBe(1);
      expect(ticketItemCount(id)).toBe(1);
    },
  );

  it("can hand over a paid ticket_then_pay walk-up once its dish has been sent", async () => {
    const id = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      operator,
      id,
      {
        zoneId: zones.ticket_then_pay,
        lines: [
          { menuItemId: venue.offerFor(TORTE), quantity: "1" },
          { menuItemId: venue.offerFor("Small beer"), quantity: "1" },
        ],
      },
      "50.00",
    );

    await markCollected({ db: venue.db }, venue.cfg, id);

    expect((await orderRow(id)).collectedAt).not.toBeNull();
  });

  it("still refuses to hand over a paid walk-up whose only dish goes to no station (ticket.not_fired)", async () => {
    const id = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      operator,
      id,
      {
        zoneId: zones.ticket_then_pay,
        lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
      },
      "50.00",
    );
    expect(ticketItemCount(id)).toBe(0);

    await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
      code: "ticket.not_fired",
      params: { workingOrderId: id },
    });
  });
});

describe("paid-first and paid-afterwards orders end with the same facts", () => {
  async function facts(id: string) {
    const row = await orderRow(id);
    return {
      status: row.status,
      handedOver: row.collectedAt !== null,
      sales: saleCount(id),
      fiscalRecords: fiscalRecordCount(venue, id),
      tickets: ticketItemCount(id),
    };
  }

  it("handing over after payment records no extra sales, fiscal records or tickets", async () => {
    const paidFirst = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      operator,
      paidFirst,
      { zoneId: zones.prepay, lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }] },
      "50.00",
    );
    expect((await orderRow(paidFirst)).collectedAt).toBeNull();
    await markCollected({ db: venue.db }, venue.cfg, paidFirst);

    const paidAfterwards = await placed("ticket_then_pay", TORTE);
    await collectCash(paidAfterwards);
    await markCollected({ db: venue.db }, venue.cfg, paidAfterwards);

    const expected = {
      status: "settled",
      handedOver: true,
      sales: 1,
      fiscalRecords: 1,
      tickets: 1,
    };
    expect(await facts(paidFirst)).toEqual(expected);
    expect(await facts(paidAfterwards)).toEqual(expected);
  });
});

describe("POST /api/orders/:id/collect with a submission id (retry-safe)", () => {
  const handOverRoute = (id: string, body?: unknown) =>
    send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`, body);

  it("answers a resent handover with the first result, not already_collected", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    const submissionId = randomUUID();

    const first = await handOverRoute(id, { submissionId });
    expect(first).toEqual({ status: 200, json: { body: "" } });
    const handedOverAt = (await orderRow(id)).collectedAt;
    expect(handedOverAt).not.toBeNull();

    const retry = await handOverRoute(id, { submissionId });
    expect(retry).toEqual({ status: 200, json: { body: "" } });
    expect((await orderRow(id)).collectedAt).toBe(handedOverAt);
  });

  it("refuses a new handover request on an order already handed over", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    expect((await handOverRoute(id, { submissionId: randomUUID() })).status).toBe(200);

    const again = await handOverRoute(id, { submissionId: randomUUID() });
    expect(again).toEqual({
      status: 409,
      json: { code: "working_order.already_collected", params: { workingOrderId: id } },
    });
  });

  it("records nothing for a refused handover, so the same id can be sent again once it can succeed", async () => {
    const id = await parked("prepay", TORTE);
    const submissionId = randomUUID();
    const refused = await handOverRoute(id, { submissionId });
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ code: "working_order.not_settled" });

    await paySavedBillInCash(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      operator,
      id,
      "50.00",
    );
    expect((await handOverRoute(id, { submissionId })).status).toBe(200);
    expect((await orderRow(id)).collectedAt).not.toBeNull();
  });

  it("refuses the id when it was used for another command on the same bill (submission.id_reused)", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    const submissionId = randomUUID();
    await inTx(venue, (tx) =>
      runServiceCommand(
        tx,
        { kind: "bill", workingOrderId: id },
        submissionId,
        "adjustment.apply",
        { orderId: id },
        () => Promise.resolve({}),
      ),
    );

    const reused = await handOverRoute(id, { submissionId });
    expect(reused).toEqual({
      status: 409,
      json: { code: "submission.id_reused", params: { submissionId } },
    });
    expect((await orderRow(id)).collectedAt).toBeNull();
  });

  it("treats the same id on another order as that order's own request", async () => {
    const first = await placed("ticket_then_pay", TORTE);
    const second = await placed("ticket_then_pay", TORTE);
    await collectCash(first);
    await collectCash(second);
    const submissionId = randomUUID();
    expect((await handOverRoute(first, { submissionId })).status).toBe(200);
    expect((await handOverRoute(second, { submissionId })).status).toBe(200);
    expect((await orderRow(second)).collectedAt).not.toBeNull();
  });

  it.each([
    ["empty", ""],
    ["too long", "x".repeat(201)],
    ["not a string", 7],
    ["null", null],
  ])("refuses a submission id that is %s, and hands nothing over", async (_case, submissionId) => {
    const id = await placed("ticket_then_pay", TORTE);
    const refused = await handOverRoute(id, { submissionId });
    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "submissionId" } },
    });
    expect((await orderRow(id)).collectedAt).toBeNull();
  });

  it("reads a body that is not an object as one with no submission id", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    expect((await handOverRoute(id, 7)).status).toBe(200);
    expect((await orderRow(id)).collectedAt).not.toBeNull();
  });

  it("without a submission id, behaves as before: a second request is already_collected", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    expect((await handOverRoute(id, {})).status).toBe(200);
    expect((await handOverRoute(id)).status).toBe(409);
  });
});

describe("GET /api/orders/counter-waiting", () => {
  interface WaitingRow {
    id: string;
    orderNumber: number;
    label: string | null;
    status: string;
    openedAt: string;
    settledAt: string | null;
    collectedAt: string | null;
    total: string;
    canHandOver: boolean;
    serviceMode: string | null;
    movableDishes: { lineId: string; stationId: string }[];
  }

  async function waiting(): Promise<WaitingRow[]> {
    const answer = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
    expect(answer.status).toBe(200);
    return answer.json as unknown as WaitingRow[];
  }

  async function paidPrepay(): Promise<string> {
    const id = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      operator,
      id,
      { zoneId: zones.prepay, lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }] },
      "50.00",
    );
    return id;
  }

  it.each(["prepay", "ticket_then_pay"] as const)(
    "reads paid %s dishes and receipt but refuses a new round without changing the order",
    async (mode) => {
      const id = mode === "prepay" ? await paidPrepay() : await placed(mode, TORTE);
      if (mode === "ticket_then_pay") await collectCash(id);
      expect((await waiting()).find((row) => row.id === id)).toMatchObject({
        status: "settled",
        serviceMode: null,
        canHandOver: true,
      });
      const read = (suffix: string) => send(venue.app, venue.cookie, "GET", "/api/" + suffix);
      const lines = () => read(`working-orders/${id}/lines`);
      const bill = () => read(`bills/${id}`);
      const first = await lines();
      expect(first).toMatchObject({
        status: 200,
        json: { settled: true, lines: [{ name: "Torte", unitPriceGross: "18.00" }] },
      });
      expect(await bill()).toMatchObject({
        status: 200,
        json: { orderStatus: "settled", invoiceType: "F2", saleId: expect.any(String) },
      });
      const round = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/rounds`,
        {
          revision: first.json.revision,
          expectedEdit: null,
          submissionId: randomUUID(),
          lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
        },
      );
      expect(round).toMatchObject({ status: 409, json: { code: "working_order.not_placed" } });
      expect(await lines()).toEqual(first);
      await markCollected({ db: venue.db }, venue.cfg, id);
      expect(await bill()).toMatchObject({
        status: 404,
        json: { code: "working_order.not_found" },
      });
    },
  );

  it("refuses both the paid dishes and the receipt outside the device zone", async () => {
    const id = await paidPrepay();
    const departmentId = await departmentOf(venue, zones.ticket_then_pay);
    const [device] = await venue.db
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    const profileId = device!.profileId;
    const access = await inTx(venue, (tx) => readProfileServiceAccess(tx, profileId));
    onTestFinished(async () => {
      await inTx(venue, (tx) => setProfileServiceAccess(tx, profileId, access));
      await markCollected({ db: venue.db }, venue.cfg, id);
    });
    await inTx(venue, (tx) =>
      setProfileServiceAccess(tx, profileId, {
        departmentId,
        allowedZoneIds: [zones.ticket_then_pay],
        startingZoneId: zones.ticket_then_pay,
      }),
    );
    for (const url of [`/api/bills/${id}`, `/api/working-orders/${id}/lines`]) {
      const answer = await send(venue.app, venue.cookie, "GET", url);
      expect(answer).toMatchObject({ status: 403, json: { code: "service_zone.not_allowed" } });
    }
  });

  it("reports prepay for a placed order without a frozen zone mode", async () => {
    const id = await placed("prepay", TORTE);
    await inTx(venue, async (tx) => {
      await tx.execute(
        sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${id}`,
      );
    });

    const rows = await listCounterWaiting({ db: venue.db });
    expect(rows.find((row) => row.id === id)).toMatchObject({
      status: "placed",
      serviceMode: "prepay",
      canHandOver: false,
    });
  });

  it.each(["pending", "completed"] as const)(
    "blocks a paid Counter transfer with a %s card refund and food still to serve",
    async (state) => {
      const id = await placed("ticket_then_pay", TORTE);
      await collectByCard(id);
      await inTx(venue, async (tx) => {
        expect(await canTransferPaidCounter(tx, id)).toBe(true);
        const [payment] = await tx
          .select()
          .from(billPayments)
          .where(eq(billPayments.workingOrderId, id));
        const [tender] = await tx
          .select()
          .from(tenders)
          .where(eq(tenders.billPaymentId, payment!.id));
        await tx.insert(refunds).values({
          saleId: tender!.saleId,
          tenderId: tender!.id,
          ...billRefundFields(tx, venue.cfg.nodeId, payment!.id),
          submissionId: randomUUID(),
          fingerprint: "refund",
          appliedAmount: 100,
          reason: "error",
          authorizedBy: venue.operatorId,
          requestedBy: venue.operatorId,
          source: venue.cfg.origin.source,
          deviceId: venue.cfg.origin.deviceId,
          state,
          completedAt: state === "completed" ? new Date().toISOString() : null,
        });
        expect(await canTransferPaidCounter(tx, id)).toBe(false);
        await expect(checkPaidCounter(tx, id)).rejects.toMatchObject({
          code:
            state === "pending" ? "bill.refund_in_progress" : "department_transfer.tab_unavailable",
        });
      });
    },
  );

  it("keeps a scheduled collection out of paid Counter transfers", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await collectCash(id);
    const wanted = new Date(Date.now() + 3600000).toISOString();
    await inTx(venue, async (tx) => {
      expect(await canTransferPaidCounter(tx, id)).toBe(true);
      await tx.insert(collectionSchedule).values({
        orderId: id,
        wantedAt: wanted,
        countedAt: wanted,
        prepareAt: wanted,
        name: "Guest",
        email: "guest@example.test",
        language: "en",
      });
      expect(await canTransferPaidCounter(tx, id)).toBe(false);
    });
  });

  it("marks a counter order closed as a deferred payment, and only that one, while it waits for handover", async () => {
    const kit = deferredCloseKit(venue, zones.ticket_then_pay);
    const deferredBill = await placed("issued", TORTE);
    await kit.close(await kit.requestFor(deferredBill, "18.00", null));
    const paid = await placed("issued", TORTE);
    await collectCash(paid);

    const rows = await listCounterWaiting({ db: venue.db });
    expect(rows.find((row) => row.id === deferredBill)).toMatchObject({
      status: "settled",
      closedDeferred: true,
      canHandOver: true,
    });
    expect(rows.find((row) => row.id === paid)).not.toHaveProperty("closedDeferred");
    await inTx(venue, async (tx) => {
      expect(await canTransferPaidCounter(tx, deferredBill)).toBe(false);
      expect(await canTransferPaidCounter(tx, paid)).toBe(true);
    });
  });

  it("lists sent-not-paid, handed-over-not-paid and paid-not-handed-over counter orders, with what can be handed over now", async () => {
    const sent = await parked("ticket_then_pay", TORTE);
    await inTx(venue, async (tx) => {
      await tx.execute(sql`
        update working_order_lines set name = 'Cake' where working_order_id = ${sent}`);
    });
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      sent,
      venue.operatorId,
    );
    const handedOver = await placed("issued", TORTE);
    const collectedAt = await seedHandOverBeforePayment(venue, handedOver);
    const sentPrepay = await placed("prepay", TORTE);
    const sentNothingToCook = await placed("ticket_then_pay", "Small beer");
    const paid = await paidPrepay();

    const rows = await waiting();
    const row = (id: string) => rows.find((r) => r.id === id);

    expect(row(sent)).toEqual({
      id: sent,
      zoneId: zones.ticket_then_pay,
      readyAt: null,
      sentAt: expect.any(String),
      preparationTiming: {
        overdueAt: expect.any(Number),
        forgottenAt: expect.any(Number),
        forgottenStationName: expect.any(String),
      },
      items: [
        { lineId: expect.any(String), name: "Cake", quantity: "1.000", note: null, extras: [] },
      ],
      orderNumber: (await orderRow(sent)).orderNumber,
      label: null,
      counter: true,
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
      status: "placed",
      openedAt: (await orderRow(sent)).openedAt,
      settledAt: null,
      collectedAt: null,
      total: "18.00",
      canHandOver: false,
      serviceMode: "ticket_then_pay",
      movableDishes: [],
    });
    expect(row(handedOver)).toMatchObject({
      status: "placed",
      collectedAt,
      canHandOver: false,
      serviceMode: "ticket_then_pay",
    });
    expect(row(handedOver)!.collectedAt).not.toBeNull();
    expect(row(sentPrepay)).toMatchObject({
      status: "placed",
      canHandOver: false,
      serviceMode: "ticket_then_pay",
    });
    expect(row(sentNothingToCook)).toMatchObject({ status: "placed", canHandOver: false });
    expect(row(paid)).toMatchObject({
      status: "settled",
      settledAt: (await orderRow(paid)).settledAt,
      collectedAt: null,
      canHandOver: true,
      serviceMode: null,
    });
  });

  it("lists a paid order's dishes that can still move, each with its station, leaving out a started dish, a made-here record and an extras row", async () => {
    const id = await parked("ticket_then_pay", TORTE, TORTE, TORTE, TORTE);
    const lineIds = venue.db
      .all<{ id: string }>(
        sql`select id from working_order_lines where working_order_id = ${id} order by line_no`,
      )
      .map((row) => row.id);
    const [queued, otherQueued, started, madeHere] = lineIds as [string, string, string, string];
    const extra = await inTx(venue, (tx) =>
      addFixtureExtra(tx, venue.cfg, id, queued, venue.offerFor(TORTE)),
    );
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    await collectCash(id, "100.00");
    expect((await orderRow(id)).status).toBe("settled");
    const stationOf = new Map(
      venue.db
        .all<{ lineId: string; stationId: string }>(
          sql`select working_order_line_id as lineId, station_id as stationId
              from ticket_items where working_order_line_id in (select id from working_order_lines where working_order_id = ${id})`,
        )
        .map((row) => [row.lineId, row.stationId]),
    );
    // Sending gave this extras row no kitchen record of its own; it is given one here, as an extras
    // row split off to another station has (station-move.test.ts, "split-off chips").
    expect(stationOf.has(extra)).toBe(false);
    venue.db.run(
      sql`insert into ticket_items
            (id, working_order_line_id, station_id, state, queued_at,
             fired_at, quantity, made_here)
          select ${randomUUID()}, ${extra}, station_id, 'queued',
                 queued_at, fired_at, quantity, 0
          from ticket_items where working_order_line_id = ${queued}`,
    );
    expect(ticketItemCount(id)).toBe(5);
    venue.db.run(
      sql`update ticket_items set state = 'preparing' where working_order_line_id = ${started}`,
    );
    venue.db.run(
      sql`update ticket_items set made_here = 1 where working_order_line_id = ${madeHere}`,
    );

    expect((await waitingRow(id))?.movableDishes).toEqual([
      { lineId: queued, stationId: stationOf.get(queued) },
      { lineId: otherQueued, stationId: stationOf.get(otherQueued) },
    ]);
  });

  it("counts a paid order's queued dish as waiting, and as ready once it is ready", async () => {
    const id = await paidPrepay();
    const oneDish = { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 };
    expect((await waitingRow(id))?.counts).toEqual({ ...oneDish, waiting: 1 });

    const [item] = venue.db.all<{ id: string }>(
      sql`select id from ticket_items where working_order_line_id in (select id from working_order_lines where working_order_id = ${id})`,
    );
    await inTx(venue, async (tx) => {
      await advanceTicketItem(tx, item!.id, "preparing");
      await advanceTicketItem(tx, item!.id, "ready");
    });

    expect((await waitingRow(id))?.counts).toEqual({ ...oneDish, ready: 1 });
  });

  it("ages Preparing from the oldest send still in preparation", async () => {
    const id = await placed("ticket_then_pay", TORTE, TORTE, TORTE);
    const earlier = "2026-12-09T12:05:00.000Z";
    await inTx(venue, async (tx) => {
      const items = await tx
        .select({ id: ticketItems.id })
        .from(workingOrderLines)
        .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(eq(workingOrderLines.workingOrderId, id))
        .orderBy(workingOrderLines.lineNo);
      const { id: coldBar } = await createStation(tx, {
        name: "Cold bar",
        thresholds: { warmAfterMinutes: 6, overdueAfterMinutes: 7, forgottenAfterMinutes: 9 },
      });
      const times = ["2026-12-09T12:00:00.000Z", "2026-12-09T12:10:00.000Z", earlier];
      for (const [index, item] of items.entries()) {
        const at = times[index]!;
        await tx
          .update(ticketItems)
          .set({ requestedAt: at, firedAt: at, queuedAt: at })
          .where(eq(ticketItems.id, item.id));
      }
      await advanceTicketItem(tx, items[0]!.id, "preparing");
      await advanceTicketItem(tx, items[0]!.id, "ready");
      await tx
        .update(ticketItems)
        .set({ stationId: coldBar })
        .where(eq(ticketItems.id, items[1]!.id));
    });

    expect(await waitingRow(id)).toMatchObject({
      sentAt: earlier,
      preparationTiming: {
        overdueAt: Date.parse("2026-12-09T12:10:00Z"),
        forgottenAt: Date.parse("2026-12-09T12:19:00Z"),
        forgottenStationName: "Cold bar",
      },
    });
  });

  it("reads every order's counts in the same statements for more orders as for fewer", async () => {
    await placed("ticket_then_pay", TORTE);
    await paidPrepay();
    const statements = async () => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        const rows = await listCounterWaiting({ db: venue.db });
        return { rows: rows.length, statements: prepare.mock.calls.length };
      } finally {
        prepare.mockRestore();
      }
    };
    const fewer = await statements();
    await placed("ticket_then_pay", TORTE);
    await paidPrepay();
    const more = await statements();

    expect(more.rows).toBe(fewer.rows + 2);
    expect(more.statements).toBe(fewer.statements);
  });

  it("lists no movable dishes on an order sent but not paid", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    expect(ticketItemCount(id)).toBe(1);

    expect((await waitingRow(id))?.movableDishes).toEqual([]);
  });

  it("totals a placed order by the sale already issued for it (here a seeded unpaid invoice), net of its correctives, which is what collecting it charges", async () => {
    const credited = await placed("issued", TORTE);
    await creditWholeInvoice(credited);
    const uncredited = await placed("issued", TORTE);

    const rows = await waiting();

    expect(rows.find((r) => r.id === credited)!.total).toBe("0.00");
    expect(rows.find((r) => r.id === uncredited)!.total).toBe("18.00");
    expect((await closeCreditedBill(credited)).tender).toEqual({ method: "unpaid" });
  });

  it("leaves out a handed-over paid order, an open order, a table bill, an abandoned order and a paid order with nothing fired", async () => {
    const collected = await paidPrepay();
    const balance = () =>
      send(venue.app, venue.cookie, "GET", `/api/working-orders/${collected}/payments`);
    const before = await balance();
    expect(before.status).toBe(200);
    expect(before.json).not.toHaveProperty("collectedAt");
    await markCollected({ db: venue.db }, venue.cfg, collected);
    const collectedAt = (await orderRow(collected)).collectedAt;
    expect(collectedAt).toBeTruthy();
    const after = await balance();
    expect(after.status).toBe(200);
    expect(after.json).toMatchObject({ workingOrderId: collected, collectedAt });
    const open = await parked("ticket_then_pay", TORTE);
    const tableBill = await tabWith(venue, "Seafood rice");
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      tableBill,
      venue.operatorId,
    );
    const abandoned = await parked("ticket_then_pay", TORTE);
    venue.db.run(sql`update working_orders set status = 'abandoned' where id = ${abandoned}`);
    const paidUnfired = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      operator,
      paidUnfired,
      {
        zoneId: zones.ticket_then_pay,
        lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
      },
      "50.00",
    );
    expect(ticketItemCount(paidUnfired)).toBe(0);

    const ids = (await waiting()).map((r) => r.id);
    for (const id of [collected, open, tableBill, abandoned, paidUnfired]) {
      expect(ids).not.toContain(id);
    }
  });

  it("drops a placed order already handed over once it is paid", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    await seedHandOverBeforePayment(venue, id);
    expect((await waiting()).map((r) => r.id)).toContain(id);
    await collectCash(id);
    expect((await waiting()).map((r) => r.id)).not.toContain(id);
  });

  it("lists the oldest first", async () => {
    const older = await placed("ticket_then_pay", TORTE);
    await tick();
    const newer = await paidPrepay();
    const ids = (await waiting()).map((r) => r.id);
    expect(ids.indexOf(older)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(older)).toBeLessThan(ids.indexOf(newer));
    const opened = (await waiting()).map((r) => r.openedAt);
    expect(opened).toEqual([...opened].sort());
  });

  it("reads the service modes once, however many placed orders it lists", async () => {
    await placed("ticket_then_pay", TORTE);
    await placed("issued", TORTE);
    const batch = vi.spyOn(VENUE_SERVICE, "findOrderModes");
    const single = vi.spyOn(VENUE_SERVICE, "findOrderContext");
    try {
      const rows = await waiting();
      expect(
        rows.filter((r) => r.status === "placed" && r.serviceMode === "ticket_then_pay").length,
      ).toBeGreaterThan(1);
      expect(batch).toHaveBeenCalledTimes(1);
      expect(single).not.toHaveBeenCalled();
    } finally {
      batch.mockRestore();
      single.mockRestore();
    }
  });

  /** The formatted number of the invoice this order filed. */
  function invoiceNumberOf(id: string): string {
    const [row] = venue.db.all<{ code: string; number: number }>(
      sql`select s.code as code, x.invoice_number as number
          from sales x join invoice_series s on s.id = x.series_id
          where x.working_order_id = ${id}`,
    );
    return `${row!.code}/${row!.number}`;
  }

  it("names the unpaid invoice already issued for a placed order, and the language it was issued in", async () => {
    const id = await placed("issued", TORTE);
    const [sale] = venue.db.all<{ locale: string }>(
      sql`select locale from sales where working_order_id = ${id}`,
    );

    expect(await waitingRow(id)).toMatchObject({
      status: "placed",
      invoiceNumber: invoiceNumberOf(id),
      invoiceLanguage: sale!.locale,
    });
  });

  it("names no invoice on an order not yet invoiced, or on an invoiced one already paid", async () => {
    const notInvoiced = await placed("ticket_then_pay", TORTE);
    const paid = await placed("issued", TORTE);
    await collectCash(paid);
    expect(saleCount(paid)).toBe(1);

    for (const id of [notInvoiced, paid]) {
      const row = await waitingRow(id);
      expect(row).toBeDefined();
      expect(row).not.toHaveProperty("invoiceNumber");
      expect(row).not.toHaveProperty("invoiceLanguage");
    }
  });

  it("requires a signed-in session", async () => {
    const answer = await send(venue.app, "", "GET", "/api/orders/counter-waiting");
    expect(answer.status).toBe(401);
  });

  it("reading the invoice numbers of no sales asks the database nothing", async () => {
    await inTx(venue, async (tx) => {
      const select = vi.spyOn(tx, "select");
      try {
        expect(await readInvoiceNumbers(tx, [])).toEqual(new Map());
        expect(select).not.toHaveBeenCalled();
      } finally {
        select.mockRestore();
      }
    });
  });
});

describe("GET /api/working-orders/:id/placed", () => {
  const read = (id: string, cookie = venue.cookie) =>
    send(venue.app, cookie, "GET", `/api/working-orders/${id}/placed`);

  it("adds the round permission to the same basket read after a Counter order is sent", async () => {
    const id = await parked("ticket_then_pay", TORTE, "Small beer");
    const open = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}`);
    expect(open.status).toBe(200);
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );

    const answer = await read(id);

    expect(answer.status).toBe(200);
    expect(open.json).not.toHaveProperty("canAddRound");
    expect(answer.json).toEqual({
      ...open.json,
      lines: (open.json.lines as Record<string, unknown>[]).map(({ menuVersionId, ...line }) => {
        expect(menuVersionId).toEqual(expect.any(String));
        return line;
      }),
      revision: (await orderRow(id)).revision,
      canAddRound: true,
    });
    expect((answer.json.lines as unknown[]).length).toBe(2);
  });

  it("answers one that was handed over before it was paid", async () => {
    const id = await placed("issued", TORTE);
    await seedHandOverBeforePayment(venue, id);
    expect((await read(id)).status).toBe(200);
  });

  it("refuses an open, a paid, a table's and an unknown order alike (working_order.not_found)", async () => {
    const open = await parked("ticket_then_pay", TORTE);
    const paid = await placed("ticket_then_pay", TORTE);
    await collectCash(paid);
    const tableBill = await tabWith(venue, "Seafood rice");
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      tableBill,
      venue.operatorId,
    );

    for (const id of [open, paid, tableBill, randomUUID(), "not-a-uuid"]) {
      const answer = await read(id);
      expect(answer.status).toBe(404);
      expect(answer.json.code).toBe("working_order.not_found");
    }
  });

  it("requires a signed-in session", async () => {
    const id = await placed("ticket_then_pay", TORTE);
    expect((await read(id, "")).status).toBe(401);
  });
});
