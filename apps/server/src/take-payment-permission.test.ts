import { readBillBalance } from "./bill-balance.js";
import { TORTE } from "./testing/venue-dessert.js";
import { adminTillCookie, ask, giveBackBody, saleOf } from "./testing/full-invoice-give-back.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { reasonIdOf, seedGivenAwayLine } from "./testing/cancel-line.js";
import { closeRequest, filedOf, storeCash } from "./testing/exactly-paid-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { deviceProfiles, devices, personRoles, roles, workingOrders } from "@waitron/db";
import { payments } from "@waitron/payments";
import { AppError, thousandthsToDecimal } from "@waitron/shared";
import { createAdjustmentReason } from "@waitron/adjustments";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { parkOrder } from "./working-order-open.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import {
  inTx,
  partyRevisionOf,
  paymentRows,
  provisionBillVenue,
  fiscalRecordCount,
  seatedHeldWith,
  seatedWith,
  send,
  statusOf,
  tabWith,
  tendersOfBill,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  expectRefused as expectSplitRefused,
  invoiceOf,
  lastSaleRowid,
  payInCash,
  printed,
  reopenInPlace,
  salesSince,
  split,
} from "./testing/split-after-print-fixture.js";
import "./errors.js";

// This venue has only the built-in roles, which hold `payment.take` by default, so no person here can be
// refused it: `authorize` is wrapped to refuse that one permission while `gate.deny` is set, after letting `gate.allowFirst` checks
// of it through, and to record what it was asked.
const gate = vi.hoisted(() => ({
  deny: false,
  allowFirst: 0,
  calls: [] as { sessionId: string; permission: string }[],
}));
vi.mock("@waitron/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/identity")>();
  return {
    ...actual,
    authorize: async (...args: Parameters<typeof actual.authorize>) => {
      const [, request] = args;
      gate.calls.push({ sessionId: request.sessionId, permission: request.permission });
      if (gate.deny && request.permission === "payment.take") {
        if (gate.allowFirst > 0) gate.allowFirst -= 1;
        else throw new AppError("authorization.not_permitted", { permission: request.permission });
      }
      return actual.authorize(...args);
    },
  };
});

let venue: BillVenue;
let counter: ZoneOffers;
let sessionId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    counter = await inTx(venue, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter" }),
    );
    const [session] = db.all<{ id: string }>(
      sql`select id from till_sessions where person_id = ${venue.operatorId} and ended_at is null`,
    );
    sessionId = session!.id;
  },
});

beforeEach(() => {
  gate.deny = false;
  gate.allowFirst = 0;
  gate.calls.length = 0;
});

function productIdOf(name: string): string {
  const [row] = venue.db.all<{ id: string }>(sql`select id from products where name = ${name}`);
  return row!.id;
}

function workingOrderCount(id: string): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from working_orders where id = ${id}`,
  );
  return row!.count;
}

function salesCount(id: string): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from sales where working_order_id = ${id}`,
  );
  return row!.count;
}

function providerPaymentsOf(id: string) {
  return inTx(venue, (tx) =>
    tx.select({ id: payments.id }).from(payments).where(eq(payments.workingOrderId, id)),
  );
}

/** A counter order of one Torte (18.00), presented without an invoice. */
async function presentedCake(): Promise<string> {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: [{ menuItemId: counter.offerFor(productIdOf(TORTE)), quantity: "1" }],
    zoneId: counter.zoneId,
    operatorId: venue.operatorId,
  });
  await placeOrder({ ...deps, admission: testTradingAdmission() }, venue.cfg, id, venue.operatorId);
  expect(await statusOf(venue, id)).toBe("placed");
  expect(fiscalRecordCount(venue, id)).toBe(0);
  return id;
}

function billPayment(billId: string, body: Record<string, unknown>) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "5.00",
    applied: "5.00",
    tip: "0.00",
    ...body,
  });
}

function expectRefused(answer: { status: number; json: Record<string, unknown> }): void {
  expect(answer.status).toBe(403);
  expect(answer.json).toEqual({
    code: "authorization.not_permitted",
    params: { permission: "payment.take" },
  });
}

function expectAsked(): void {
  expect(gate.calls).toContainEqual({ sessionId, permission: "payment.take" });
}

describe("counter save and pay needs payment.take", () => {
  function counterSale(id: string) {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "20.00",
      dining: "eat_in",
      basket: {
        zoneId: counter.zoneId,
        lines: [{ menuItemId: counter.offerFor(productIdOf(TORTE)), quantity: "1" }],
      },
    });
  }

  it("refuses a cash counter sale and keeps no order and no sale", async () => {
    gate.deny = true;
    const id = randomUUID();

    expectRefused(await counterSale(id));

    expectAsked();
    expect(workingOrderCount(id)).toBe(0);
    expect(salesCount(id)).toBe(0);
    expect(fiscalRecordCount(venue, id)).toBe(0);
  });

  it("sells the same cash counter sale when the permission is held", async () => {
    const id = randomUUID();

    const answer = await counterSale(id);

    expect(answer.status).toBe(200);
    expectAsked();
    expect(await statusOf(venue, id)).toBe("settled");
    expect(fiscalRecordCount(venue, id)).toBe(1);
  });
});

describe("settling a presented order needs payment.take", () => {
  function collectCash(id: string) {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "20.00",
      applied: "18.00",
      tip: "0.00",
    });
  }

  it("refuses and leaves the presented order placed, with no invoice and no tender", async () => {
    const id = await presentedCake();
    gate.deny = true;

    expectRefused(await collectCash(id));

    expectAsked();
    expect(await statusOf(venue, id)).toBe("placed");
    expect(salesCount(id)).toBe(0);
    expect(fiscalRecordCount(venue, id)).toBe(0);
    expect(await tendersOfBill(venue, id)).toEqual([]);
  });

  it("collects the same order when the permission is held", async () => {
    const id = await presentedCake();

    const answer = await collectCash(id);

    expect(answer.status).toBe(200);
    expectAsked();
    expect(await statusOf(venue, id)).toBe("settled");
    expect(fiscalRecordCount(venue, id)).toBe(1);
  });
});

describe("POST /api/parties/:id/end-meal needs payment.take", () => {
  async function printBill(party: Awaited<ReturnType<typeof seatedWith>>) {
    const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
      readBillEditState(tx, party.tabId),
    );
    const [row] = venue.db.all<{ revision: number }>(
      sql`select revision from parties where id = ${party.partyId}`,
    );
    return send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/end-meal`, {
      billId: party.tabId,
      expectedPartyRevision: row!.revision,
      expectedEdits: [{ billId: party.tabId, editorVersion, draftId, draftRevision }],
      submissionId: randomUUID(),
      printAnyway: true,
    });
  }

  it("refuses and leaves the bill open, with no invoice", async () => {
    const party = await seatedWith(venue, TORTE);
    gate.deny = true;

    expectRefused(await printBill(party));

    expectAsked();
    expect(await statusOf(venue, party.tabId)).toBe("open");
    expect(salesCount(party.tabId)).toBe(0);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(0);
  });

  it("refuses inside the write when the permission is gone after the check before the queue", async () => {
    const party = await seatedWith(venue, TORTE);
    gate.deny = true;
    gate.allowFirst = 1;

    expectRefused(await printBill(party));

    expect(gate.calls.filter(({ permission }) => permission === "payment.take")).toEqual([
      { sessionId, permission: "payment.take" },
      { sessionId, permission: "payment.take" },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("open");
    expect(salesCount(party.tabId)).toBe(0);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(0);
  });

  it("passes the permission when it is held, reaching the till's own print-receipt check", async () => {
    const party = await seatedWith(venue, TORTE);

    const answer = await printBill(party);

    expectAsked();
    expect(answer).toEqual({
      status: 403,
      json: { code: "device.forbidden_action", params: { action: "receipt" } },
    });
  });
});

describe("POST /api/working-orders/:id/payments needs payment.take on every entry that takes money", () => {
  const entries: { name: string; body: Record<string, unknown> }[] = [
    { name: "cash", body: { method: "cash", tendered: "5.00" } },
    { name: "a hand-keyed card", body: { method: "card", entry: "manual", externalRef: "OP-2" } },
    { name: "a card on the reader", body: { method: "card", entry: "reader" } },
  ];

  it.each(entries)("refuses $name and records no payment on the bill", async ({ body }) => {
    const billId = await tabWith(venue, TORTE);
    const readerCalls = venue.card.collectCalls.length;
    gate.deny = true;

    expectRefused(await billPayment(billId, body));

    expectAsked();
    expect(await paymentRows(venue, billId)).toEqual([]);
    expect(await providerPaymentsOf(billId)).toEqual([]);
    expect(venue.card.collectCalls.length).toBe(readerCalls);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(fiscalRecordCount(venue, billId)).toBe(0);
  });

  it.each(entries)("takes $name when the permission is held", async ({ body }) => {
    const billId = await tabWith(venue, TORTE);

    const answer = await billPayment(billId, body);

    expect(answer).toMatchObject({ status: 200, json: { payment: { state: "received" } } });
    expectAsked();
    expect(await paymentRows(venue, billId)).toMatchObject([{ state: "received", applied: 500 }]);
  });
});

describe("paying 0.00 to close a bill with nothing left to pay needs only take-orders", () => {
  /** Runs `run` with the till's profile holding exactly `capabilities`. */
  async function withCapabilities(capabilities: string[], run: () => Promise<void>) {
    const till = sql`id = (select device_profile_id from devices where id = ${venue.deviceId})`;
    const [before] = venue.db.all<{ held: string }>(
      sql`select capabilities as held from device_profiles where ${till}`,
    );
    const set = (held: string) =>
      venue.db.run(sql`update device_profiles set capabilities = ${held} where ${till}`);
    set(JSON.stringify(capabilities));
    try {
      await run();
    } finally {
      set(before!.held);
    }
  }

  async function paidBill(held = "18.00"): Promise<string> {
    const billId = await tabWith(venue, TORTE);
    await storeCash(venue, billId, held);
    return billId;
  }

  async function freeBill(): Promise<string> {
    const billId = await tabWith(venue, TORTE);
    await seedGivenAwayLine(venue, billId, 1);
    return billId;
  }

  const press = (billId: string) => billPayment(billId, closeRequest());

  it.each([
    ["an exactly paid bill", paidBill, 1800],
    ["a bill of 0.00", freeBill, 0],
  ])(
    "closes %s for a person who may not take payments, on a till that takes none",
    (_, bill, total) =>
      withCapabilities(["take-orders"], async () => {
        const billId = await bill();
        gate.deny = true;

        const answer = await press(billId);

        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        expect(await statusOf(venue, billId)).toBe("settled");
        expect(filedOf(venue, billId)).toMatchObject([{ total, tendered: total }]);
      }),
  );

  it("closes a reopened bill for them too, filing its correction", async () => {
    await letTheTillPrintReceipts(venue);
    const { tabId } = await printed(venue, await seatedWith(venue, TORTE));
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    await seedGivenAwayLine(venue, tabId, 1);
    const filed = fiscalRecordCount(venue);
    const lastSale = lastSaleRowid(venue);
    const { id: receipt } = await invoiceOf(venue, tabId);
    gate.deny = true;
    await withCapabilities(["take-orders"], async () => {
      const answer = await press(tabId);

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(fiscalRecordCount(venue)).toBe(filed + 1);
      expect(salesSince(venue, lastSale)).toEqual([[null, receipt, -1800]]);
      expect(await paymentRows(venue, tabId)).toEqual([]);
    });
  });

  it("refuses that person 0.00 on a reopened bill that owes, and any other amount", async () => {
    await letTheTillPrintReceipts(venue);
    const { tabId } = await printed(venue, await seatedWith(venue, TORTE));
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    const filed = fiscalRecordCount(venue);
    gate.deny = true;

    expect(await press(tabId)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "amount" } },
    });
    const all = { amount: "18.00", tendered: "18.00", applied: "18.00" };
    expectRefused(await billPayment(tabId, closeRequest(all)));

    expect(await paymentRows(venue, tabId)).toEqual([]);
    expect(await statusOf(venue, tabId)).toBe("open");
    expect(fiscalRecordCount(venue)).toBe(filed);
  });

  it("refuses that person 0.00 on a bill that owes, and any other amount", async () => {
    const billId = await paidBill("17.00");
    gate.deny = true;

    expect(await press(billId)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "amount" } },
    });
    expectRefused(
      await billPayment(
        billId,
        closeRequest({ amount: "1.00", tendered: "1.00", applied: "1.00" }),
      ),
    );

    expect(await paymentRows(venue, billId)).toHaveLength(1);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(filedOf(venue, billId)).toEqual([]);
  });

  it("refuses a request with nobody signed in without reading its body", async () => {
    const request = (cookie: string) =>
      new Request(`http://localhost/api/working-orders/${randomUUID()}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(closeRequest()),
      });
    const nobody = request("");
    const signedIn = request(venue.cookie);

    const refused = await venue.app.request(nobody);
    await venue.app.request(signedIn);

    expect(refused.status).toBe(401);
    expect({ nobody: nobody.bodyUsed, signedIn: signedIn.bodyUsed }).toEqual({
      nobody: false,
      signedIn: true,
    });
  });

  it("asks for a payment's rights on a till without take-orders", () =>
    withCapabilities(["take-cash"], async () => {
      const billId = await freeBill();
      gate.deny = true;
      expectRefused(await press(billId));
      gate.deny = false;
      expect(
        await billPayment(
          billId,
          closeRequest({ method: "card", entry: "manual", tendered: undefined }),
        ),
      ).toMatchObject({ status: 403, json: { code: "device.forbidden_action" } });
      expect(filedOf(venue, billId)).toEqual([]);

      expect((await press(billId)).status).toBe(200);
      expect(filedOf(venue, billId)).toMatchObject([{ total: 0 }]);
    }));

  it("answers a reopened bill of 0.00 holding money the same with and without payment.take", async () => {
    await letTheTillPrintReceipts(venue);
    const party = await printed(venue, await seatedWith(venue, TORTE));
    await payInCash(venue, party.tabId, "18.00");
    expect((await reopenInPlace(venue, party.tabId)).status).toBe(200);
    await seedGivenAwayLine(venue, party.tabId, 1);
    const filed = fiscalRecordCount(venue);
    gate.deny = true;
    expect(await press(party.tabId)).toMatchObject({
      status: 409,
      json: { code: "bill.nothing_outstanding" },
    });
    gate.deny = false;
    expect((await press(party.tabId)).json).toMatchObject({ code: "bill.nothing_outstanding" });
    expect(fiscalRecordCount(venue)).toBe(filed);
  });
});

describe("POST /api/working-orders/:id/close-deferred needs payment.take", () => {
  /** An open counter order of one Torte (18.00), on a till whose profile may close a bill as a deferred payment. */
  async function openCake(): Promise<{ id: string; body: Record<string, unknown> }> {
    await inTx(venue, async (tx) => {
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      const [profile] = await tx
        .select({ capabilities: deviceProfiles.capabilities })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, device!.profileId));
      const capabilities = profile!.capabilities as readonly string[];
      if (!capabilities.includes("close-deferred"))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...capabilities, "close-deferred"] })
          .where(eq(deviceProfiles.id, device!.profileId));
    });
    const id = randomUUID();
    const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
    await parkOrder(deps, venue.cfg, {
      id,
      lines: [{ menuItemId: counter.offerFor(productIdOf(TORTE)), quantity: "1" }],
      zoneId: counter.zoneId,
      operatorId: venue.operatorId,
    });
    const [order] = await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision, invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    );
    return {
      id,
      body: {
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        expectedEdit: null,
        expectedTotal: "18.00",
        invoiceType: order!.invoiceType,
        recipient: null,
        receiptLanguage: venue.cfg.locale,
        delivery: null,
        partyFinish: null,
      },
    };
  }

  function closures(id: string) {
    return venue.db.all(sql`select id from deferred_closures where working_order_id = ${id}`);
  }

  function closeDeferred(id: string, body: Record<string, unknown>) {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/close-deferred`, body);
  }

  it("refuses and leaves the order open, with no invoice and no closure", async () => {
    const { id, body } = await openCake();
    gate.deny = true;

    expectRefused(await closeDeferred(id, body));

    expectAsked();
    expect(await statusOf(venue, id)).toBe("open");
    expect(salesCount(id)).toBe(0);
    expect(fiscalRecordCount(venue, id)).toBe(0);
    expect(closures(id)).toEqual([]);
  });

  it("refuses inside the write when the permission is gone after the check before the queue", async () => {
    const { id, body } = await openCake();
    gate.deny = true;
    gate.allowFirst = 1;

    expectRefused(await closeDeferred(id, body));

    expect(gate.calls.filter(({ permission }) => permission === "payment.take")).toEqual([
      { sessionId, permission: "payment.take" },
      { sessionId, permission: "payment.take" },
    ]);
    expect(await statusOf(venue, id)).toBe("open");
    expect(salesCount(id)).toBe(0);
    expect(fiscalRecordCount(venue, id)).toBe(0);
    expect(closures(id)).toEqual([]);
  });
});

/** The bill's lines, in order, and its payments, as a refused request must leave them. */
async function billState(billId: string) {
  return {
    lines: venue.db.all(
      sql`select id, quantity, line_total from working_order_lines where working_order_id = ${billId} order by line_no`,
    ),
    payments: (await paymentRows(venue, billId)).map(({ id, applied, tip, state }) => ({
      id,
      applied,
      tip,
      state,
    })),
    itemBills: venue.db.all(sql`select id from working_orders where items_paid_from = ${billId}`),
    sales: salesCount(billId),
  };
}

function lineIdOf(billId: string, lineNo: number): string {
  const [row] = venue.db.all<{ id: string }>(
    sql`select id from working_order_lines where working_order_id = ${billId} and line_no = ${lineNo}`,
  );
  return row!.id;
}

/** Pay for items of line 1, one Croquettes (10.00), as the till sends it. */
async function payForCroquettes(
  party: { partyId: string; tabId: string },
  body: Record<string, unknown>,
) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${party.tabId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId: lineIdOf(party.tabId, 1) }],
    partyId: party.partyId,
    expectedPartyRevision: await partyRevisionOf(venue, party.tabId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, party.tabId))],
    applied: "10.00",
    tip: "0.00",
    ...body,
  });
}

describe("POST /api/working-orders/:id/item-payments needs payment.take on every entry", () => {
  const entries: { name: string; body: Record<string, unknown> }[] = [
    { name: "cash", body: { method: "cash", tendered: "10.00" } },
    { name: "a hand-keyed card", body: { method: "card" } },
    { name: "a card on the reader", body: { method: "card", entry: "reader" } },
  ];

  it.each(entries)("refuses $name, moving nothing and recording no payment", async ({ body }) => {
    const party = await seatedWith(venue, "Croquettes", TORTE);
    const before = await billState(party.tabId);
    const readerCalls = venue.card.collectCalls.length;
    gate.deny = true;

    expectRefused(await payForCroquettes(party, body));

    expectAsked();
    expect(await billState(party.tabId)).toEqual(before);
    expect(before.itemBills).toEqual([]);
    expect(await providerPaymentsOf(party.tabId)).toEqual([]);
    expect(venue.card.collectCalls.length).toBe(readerCalls);
  });

  it.each(entries)("takes $name when the permission is held", async ({ body }) => {
    const party = await seatedWith(venue, "Croquettes", TORTE);

    const answer = await payForCroquettes(party, body);

    expect(answer).toMatchObject({ status: 200, json: { payment: { outcome: "received" } } });
    expectAsked();
    expect((await billState(party.tabId)).itemBills).toHaveLength(1);
  });
});

describe("POST /api/working-orders/:id/split-after-print needs payment.take", () => {
  // Printing the bill first needs a till that prints receipts; the other suites here need one
  // that does not.
  let restoreCapabilities: () => Promise<unknown>;
  beforeAll(async () => {
    const [profile] = await inTx(venue, (tx) =>
      tx
        .select({ id: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
        .from(deviceProfiles)
        .innerJoin(devices, eq(devices.deviceProfileId, deviceProfiles.id))
        .where(eq(devices.id, venue.deviceId)),
    );
    const capabilities = profile!.capabilities as string[];
    const setCapabilities = (next: string[]) =>
      inTx(venue, (tx) =>
        tx
          .update(deviceProfiles)
          .set({ capabilities: next })
          .where(eq(deviceProfiles.id, profile!.id)),
      );
    await setCapabilities([...capabilities, "print-receipt"]);
    restoreCapabilities = () => setCapabilities(capabilities);
  });
  afterAll(() => restoreCapabilities());

  it("refuses Reopen bill, filing nothing and leaving the bill printed", async () => {
    const party = await printed(venue, await seatedWith(venue, "Croquettes", TORTE));
    gate.deny = true;

    const refused = await expectSplitRefused(
      venue,
      party.tabId,
      () => split(venue, party.tabId, venue.cookie),
      { status: 403, code: "authorization.not_permitted" },
    );

    expect(refused.json.params).toEqual({ permission: "payment.take" });
    expectAsked();
  });

  it("reopens the same printed bill when the permission is held", async () => {
    const party = await printed(venue, await seatedWith(venue, "Croquettes", TORTE));

    const answer = await split(venue, party.tabId, venue.cookie);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expectAsked();
    expect(await statusOf(venue, party.tabId)).toBe("abandoned");
  });
});

describe("POST /api/working-orders/:id/reopen needs payment.take", () => {
  async function closedBill() {
    const id = await presentedCake();
    const admission = testTradingAdmission();
    const deps = { db: venue.db, backend: venue.backend, clock: venue.clock, admission };
    await issueOrderInvoice(deps, venue.cfg, id, venue.operatorId);
    return id;
  }

  it("refuses to reopen a closed bill, leaving it closed", async () => {
    const id = await closedBill();
    gate.deny = true;

    const refused = await reopenInPlace(venue, id);

    expectRefused(refused);
    expectAsked();
    expect(await statusOf(venue, id)).toBe("placed");
  });

  it("reopens it when the permission is held", async () => {
    const id = await closedBill();

    const answer = await reopenInPlace(venue, id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expectAsked();
    expect(await statusOf(venue, id)).toBe("open");
  });
});

describe("Finish table's dishes ticked Refund reopen their bill, which needs payment.take", () => {
  let reasonId: string;
  beforeAll(async () => {
    reasonId = (
      await inTx(venue, (tx) =>
        createAdjustmentReason(tx, {
          name: "House void",
          names: { en: "House void" },
          kind: "void",
          actions: ["cancel"],
          maxPercentBp: null,
          maxAmount: null,
          noteRequired: false,
        }),
      )
    ).id;
  });

  async function paidHeldTable(grouped = false) {
    await letTheTillPrintReceipts(venue);
    const party = grouped
      ? await seatedHeldWith(venue)
      : await seatedHeldWith(venue, "Croquettes", TORTE);
    if (grouped) {
      const ordered = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/parties/${party.partyId}/groups`,
        {
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
          submissionId: randomUUID(),
          expectedPartyRevision: party.revision,
          groups: [
            { lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "2" }], release: "hold" },
          ],
        },
      );
      expect(ordered.status, JSON.stringify(ordered.json)).toBe(200);
    }
    const total = grouped ? "36.00" : "28.00";
    const paid = await billPayment(party.tabId, {
      kind: "share",
      shareOf: 1,
      amount: undefined,
      method: "cash",
      tendered: total,
      applied: total,
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    gate.calls.length = 0;
    return party;
  }

  async function expectOpenBill(billId: string, answer: unknown, overpaid: string) {
    expect(answer).toEqual({ state: "open", changedBillIds: [billId] });
    expect(await inTx(venue, (tx) => readBillBalance(tx, billId, { now: null }))).toMatchObject({
      status: "open",
      overpaid,
    });
  }

  async function finishWithCancellations(
    party: { partyId: string; tabId: string },
    removeCharge: boolean | string = true,
  ) {
    const [bill] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, party.tabId)),
    );
    const lines = venue.db.all<{ id: string; quantity: number }>(
      sql`select id, quantity from working_order_lines where working_order_id = ${party.tabId} and parent_line_id is null order by line_no`,
    );
    const cancellations = [];
    for (const line of lines)
      cancellations.push({
        lineId: line.id,
        quantity: thousandthsToDecimal(line.quantity),
        expectedBillRevision: bill!.revision,
        expectedContext: await readCancellationContext(venue.db, party.partyId, line.id),
        reasonId,
        removeCharge: removeCharge === true || removeCharge === line.id,
      });
    return send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/finish`, {
      expectedPartyRevision: await partyRevisionOf(venue, party.tabId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, party.tabId))],
      submissionId: randomUUID(),
      cancellations,
    });
  }

  it.each([
    ["dishes", "5.00", false, false],
    ["dishes", "5.01", false, true],
    ["dishes", "18.00", false, false],
    ["goodwill", "18.00", false, false],
    ["dishes", "18.00", true, false],
  ] as const)(
    "finishes after %s of %s, other dish selected %s, grouped %s",
    async (purpose, amount, other, grouped) => {
      const party = await paidHeldTable(grouped);
      const saleId = await saleOf(venue, party.tabId);
      const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
      const reason = await inTx(venue, (tx) => reasonIdOf(tx, REASONS.house));
      const url = `/api/transactions/${saleId}/give-back`;
      const view = await send(venue.app, cookie, "GET", url);
      const lines = view.json.lines as { id: string; gross: string }[];
      const lineIds = [lines.find((line) => line.gross === (grouped ? "36.00" : "18.00"))!.id];
      const request = ask(purpose, amount, purpose === "dishes" ? { lineIds } : {});
      const body = await giveBackBody(venue, cookie, saleId, request, reason);
      const given = await send(venue.app, cookie, "POST", url, body);
      expect(given.status, JSON.stringify(given.json)).toBe(200);
      const read = async (n: number, finish = true) => {
        const line = lineIdOf(party.tabId, n);
        const reply = await send(
          venue.app,
          venue.cookie,
          "GET",
          `/api/parties/${party.partyId}/lines/${line}/cancellation${finish ? "?finish=true" : ""}`,
        );
        expect(reply.status, JSON.stringify(reply.json)).toBe(200);
        return reply.json.alreadyRefunded;
      };
      const before = await billState(party.tabId);
      if (amount === "5.00") {
        const refused = await finishWithCancellations(party, lineIdOf(party.tabId, 2));
        expect(refused).toMatchObject({ status: 409, json: { code: "bill.dish_holds_goodwill" } });
        expect(await billState(party.tabId)).toEqual(before);
        expect(partyState(party.partyId)).toBe("open");
      }
      expect(await read(2, false)).toBeUndefined();
      expect(await read(2)).toBe(grouped ? "2.50" : purpose === "goodwill" ? "11.57" : amount);
      expect(await read(1)).toBe(grouped ? "2.51" : purpose === "goodwill" ? "6.43" : undefined);
      const finished = await finishWithCancellations(
        party,
        other ? lineIdOf(party.tabId, 1) : false,
      );
      expect(finished.status, JSON.stringify(finished.json)).toBe(200);
      expect((await billState(party.tabId)).lines).toContainEqual(before.lines[1]);
      if (other) await expectOpenBill(party.tabId, finished.json, "10.00");
      if (amount === "5.00") {
        const rest = await giveBackBody(
          venue,
          cookie,
          saleId,
          ask("dishes", "13.00", { lineIds }),
          reason,
        );
        const returned = await send(venue.app, cookie, "POST", url, rest);
        expect(returned.status, JSON.stringify(returned.json)).toBe(200);
      }
    },
  );

  function allSalesCount(): number {
    const [row] = venue.db.all<{ count: number }>(sql`select count(*) as count from sales`);
    return row!.count;
  }

  function partyState(partyId: string) {
    const [row] = venue.db.all<{ state: string }>(
      sql`select state from parties where id = ${partyId}`,
    );
    return row!.state;
  }

  it("refuses, leaving the bill closed with its dishes, no correction and the table open", async () => {
    const party = await paidHeldTable();
    const status = await statusOf(venue, party.tabId);
    const before = await billState(party.tabId);
    const allSales = allSalesCount();
    gate.deny = true;

    expectRefused(await finishWithCancellations(party));

    expectAsked();
    expect(await statusOf(venue, party.tabId)).toBe(status);
    expect(await billState(party.tabId)).toEqual(before);
    expect(allSalesCount()).toBe(allSales);
    expect(partyState(party.partyId)).toBe("open");
  });

  it("refuses inside the write when the permission is gone after the check before the queue", async () => {
    const party = await paidHeldTable();
    const before = await billState(party.tabId);
    const allSales = allSalesCount();
    gate.deny = true;
    gate.allowFirst = 1;

    expectRefused(await finishWithCancellations(party));

    expect(gate.calls.filter(({ permission }) => permission === "payment.take")).toEqual([
      { sessionId, permission: "payment.take" },
      { sessionId, permission: "payment.take" },
    ]);
    expect(await billState(party.tabId)).toEqual(before);
    expect(allSalesCount()).toBe(allSales);
    expect(partyState(party.partyId)).toBe("open");
  });

  it("asks nothing of a Finish with no dish ticked Refund, which keeps the bill's charges", async () => {
    const party = await paidHeldTable();
    gate.deny = true;

    const answer = await finishWithCancellations(party, false);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(gate.calls).toEqual([]);
    expect(partyState(party.partyId)).not.toBe("open");
  });

  it("removes the charges without filing when the permission is held", async () => {
    const party = await paidHeldTable();
    const allSales = allSalesCount();

    const answer = await finishWithCancellations(party);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expectAsked();
    await expectOpenBill(party.tabId, answer.json, "28.00");
    expect((await billState(party.tabId)).lines).toMatchObject([
      { line_total: 0 },
      { line_total: 0 },
    ]);
    expect(allSalesCount()).toBe(allSales);
    expect(partyState(party.partyId)).toBe("open");
  });

  it("asks only Issue corrective receipts and invoices of a bill closed on an earlier day", async () => {
    const party = await paidHeldTable();
    const allSales = allSalesCount();
    const [role] = await venue.db
      .insert(roles)
      .values({ name: "Rectify", nameFolded: "rectify", permissions: ["sale.rectify"] })
      .returning({ id: roles.id });
    await venue.db.insert(personRoles).values({ personId: venue.operatorId, roleId: role!.id });
    const later = await clockDayAfter(venue, party.tabId);
    const now = vi.spyOn(venue.clock, "now").mockImplementation(() => later.now());
    gate.deny = true;
    try {
      const answer = await finishWithCancellations(party);

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(gate.calls).toContainEqual({ sessionId, permission: "sale.rectify" });
      expect(gate.calls.map(({ permission }) => permission)).not.toContain("payment.take");
      await expectOpenBill(party.tabId, answer.json, "28.00");
      expect(allSalesCount()).toBe(allSales);
    } finally {
      now.mockRestore();
      await venue.db.delete(personRoles).where(eq(personRoles.roleId, role!.id));
      await venue.db.delete(roles).where(eq(roles.id, role!.id));
    }
  });
});

describe("POST /api/working-orders/:id/overpaid/keep-as-tip needs payment.take", () => {
  /** A 20.00 bill paid 15.00 by card, whose first Croquettes (10.00) is then paid for on its own bill. */
  async function overpaid() {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    expect(
      (
        await billPayment(party.tabId, {
          amount: "15.00",
          applied: "15.00",
          method: "card",
          entry: "reader",
        })
      ).status,
    ).toBe(200);
    expect((await payForCroquettes(party, { method: "cash", tendered: "10.00" })).status).toBe(200);
    return party.tabId;
  }

  function keepAsTip(billId: string) {
    return send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      {
        submissionId: randomUUID(),
        overpaid: "5.00",
        tip: "5.00",
      },
    );
  }

  it("refuses and leaves the bill's payments and lines as they were, with no invoice", async () => {
    const billId = await overpaid();
    const before = await billState(billId);
    gate.deny = true;

    expectRefused(await keepAsTip(billId));

    expectAsked();
    expect(await billState(billId)).toEqual(before);
    expect(before.sales).toBe(0);
    expect(await statusOf(venue, billId)).toBe("open");
  });

  it("keeps the overpayment as a tip when the permission is held", async () => {
    const billId = await overpaid();

    const answer = await keepAsTip(billId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expectAsked();
    expect((await billState(billId)).payments).toMatchObject([{ applied: 1000, tip: 500 }]);
  });
});

describe("POST /api/working-orders/:id/use-tip needs payment.take", () => {
  it("refuses and leaves the bill's payments as they were", async () => {
    const { tabId } = await seatedWith(venue, "Croquettes");
    const before = await billState(tabId);
    gate.deny = true;

    expectRefused(
      await send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/use-tip`, {
        submissionId: randomUUID(),
        amount: "2.00",
        outstanding: "10.00",
      }),
    );

    expectAsked();
    expect(await billState(tabId)).toEqual(before);
  });
});
