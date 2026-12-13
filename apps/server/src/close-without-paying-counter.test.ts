import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { LEFT_WITHOUT_PAYING_REASON } from "@waitron/adjustments";
import { orderDrafts, ticketItems, unpaidDepartures, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf, invoiceRecords } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { seedGivenAwayLine } from "./testing/cancel-line.js";
import { moveBill } from "./move-bill.js";
import {
  attachKitchenPrinter,
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import {
  counterOrder,
  inTx,
  revisionOf,
  statusOf,
  type PartyVenue,
} from "./testing/party-venue.js";
import { personHolding } from "./testing/session-holding.js";
import { specDeps, type SpecVenue } from "./testing/set-menu-spec-fixture.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";

let at: CloseVenue;
let spec: SpecVenue;
let venue: PartyVenue;
let app: Hono;
/** Holds both rights a close can need. */
let closer: string;
let cookie: string;
const admission = testTradingAdmission();
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
    ({ spec } = at);
    ({ venue } = spec);
  },
});

beforeAll(async () => {
  await attachKitchenPrinter(venue);
  app = new Hono();
  const pinThrottle = createPinThrottle();
  mountTillApi(
    app,
    {
      ...specDeps(spec),
      admission,
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: venue.cfg.locale,
      pinThrottle,
      invoiceEmailAvailable: () => Promise.resolve(true),
    },
    () => {},
  );
  closer = await personHolding(venue.db, ["sale.void", "sale.rectify"], {
    pinHash: fixturePinHash("5555"),
  });
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId: closer, pin: "5555" }),
  );
  cookie = `${SESSION_COOKIE}=${token}; ${await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId)}`;
});

const { payCash, print, rowNamed, seated, sendDishes, serve } = closeBillHelpers(() => at);

const path = (billId: string) => `/api/bills/${billId}/close-without-paying`;

async function read(billId: string) {
  const { status, body } = await sendAsTill({ app, cookie }, "GET", path(billId));
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

const post = (billId: string, body: object) =>
  sendAsTill({ app, cookie }, "POST", path(billId), body);

const billRevision = async (billId: string) =>
  (
    await venue.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId))
  )[0]!.revision;

const partyOf = async (billId: string) =>
  (
    await venue.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId))
  )[0]!.partyId;

/** The request a till sends for a Counter order after reading the window. */
async function counterRequest(billId: string, more: object = {}) {
  return {
    submissionId: crypto.randomUUID(),
    ending: "unpaid",
    shown: (await read(billId)).shown,
    expectedRevision: await billRevision(billId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    ...more,
  };
}

/** The sale of every record filed, oldest first. */
const filedSaleIds = async () =>
  (
    await venue.db
      .select()
      .from(invoiceRecords)
      .orderBy(sql`${invoiceRecords}.rowid`)
  ).map((record) => record.saleId!);

/** Closes the bill; answers the answer and what was filed for it. */
async function closed(billId: string, request: object) {
  const before = (await filedSaleIds()).length;
  const { status, body } = await post(billId, request);
  expect(status, JSON.stringify(body)).toBe(200);
  return {
    body,
    filed: (await filedSaleIds())
      .slice(before)
      .map((saleId) => ({ saleId, ...filedInvoiceOf(venue.db, saleId) })),
  };
}

const departureOf = (billId: string) =>
  venue.db.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, billId));

/** A table's bill with a Soup (6.00) served and a Burger (12.00) sent, printed if asked, then moved
 * to the Counter. */
async function movedToCounter(
  printed: boolean,
  beforeMove?: (bill: CloseBill) => Promise<unknown>,
): Promise<string> {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
  await serve(bill, "Soup");
  if (printed) await print(bill);
  await beforeMove?.(bill);
  const expectedPartyRevision = await revisionOf(venue, bill.partyId);
  await inTx(venue, async (tx) =>
    moveBill(
      tx,
      venue.cfg,
      bill.tabId,
      { counter: { zoneId: null } },
      {
        expectedPartyRevision,
        partyId: bill.partyId,
        operatorId: closer,
        expectedEdits: await closingEditsForTest(tx, bill.partyId),
      },
    ),
  );
  expect(await partyOf(bill.tabId)).toBeNull();
  return bill.tabId;
}

/** The ids on the Counter's waiting list, as the till reads it. */
async function waitingIds() {
  const { status, body } = await sendAsTill({ app, cookie }, "GET", "/api/orders/counter-waiting");
  expect(status, JSON.stringify(body)).toBe(200);
  return (body as unknown as { id: string }[]).map((order) => order.id);
}

/** The ids Find a bill lists as owed. */
async function owedIds() {
  const { status, body } = await sendAsTill({ app, cookie }, "GET", "/api/bills?owed=true");
  expect(status, JSON.stringify(body)).toBe(200);
  return (body as { rows: { workingOrderId: string }[] }).rows.map((row) => row.workingOrderId);
}

describe("a table's bill moved to the Counter, the Soup served", () => {
  it("files one receipt for the served dish and records it unpaid with no table", async () => {
    const billId = await movedToCounter(false);
    expect(await read(billId)).toMatchObject({ ending: "unpaid", unpaid: "6.00" });
    const { body, filed } = await closed(billId, await counterRequest(billId));
    expect(filed).toMatchObject([{ kind: "F2", total: "6.00" }]);
    expect(body).toEqual({
      state: "closed",
      departures: [
        {
          id: expect.any(String),
          workingOrderId: billId,
          saleId: filed[0]!.saleId,
          invoiceNumber: expect.stringMatching(/^A/),
          amount: "6.00",
        },
      ],
    });
    expect(await departureOf(billId)).toMatchObject([
      { partyId: null, amount: 600, reason: LEFT_WITHOUT_PAYING_REASON.names.es },
    ]);
  });

  it("printed: files one R5 for the served dish", async () => {
    const billId = await movedToCounter(true);
    const { filed } = await closed(billId, await counterRequest(billId));
    expect(filed).toMatchObject([{ kind: "R5", correctionKind: "S", total: "6.00" }]);
    expect(await departureOf(billId)).toMatchObject([{ partyId: null, amount: 600 }]);
  });

  it("checks the bill's own revision", async () => {
    const billId = await movedToCounter(true);
    const request = await counterRequest(billId);
    const { expectedRevision, ...neither } = request;
    const filedBefore = (await filedSaleIds()).length;
    const refusal = (status: number, code: string) => ({ status, body: { error: { code } } });
    expect(
      await post(billId, { ...request, expectedRevision: expectedRevision - 1 }),
    ).toMatchObject(refusal(409, "working_order.out_of_date"));
    expect(
      await post(billId, { ...neither, expectedPartyRevision: expectedRevision }),
    ).toMatchObject(refusal(409, "working_order.out_of_date"));
    expect(await post(billId, neither)).toMatchObject(refusal(400, "management.request_invalid"));
    expect(await post(billId, { ...request, expectedPartyRevision: 0 })).toMatchObject(
      refusal(400, "management.request_invalid"),
    );
    expect(await filedSaleIds()).toHaveLength(filedBefore);
    expect(await departureOf(billId)).toEqual([]);
  });

  it("refuses a bill copied from the old box until it is answered", async () => {
    const billId = await movedToCounter(true);
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
    );
    expect(await sendAsTill({ app, cookie }, "GET", path(billId))).toMatchObject({
      status: 409,
      body: { error: { code: "copied_bill.unanswered" } },
    });
  });

  it("lists a dish saved for the bill at its table under Held, then discards it", async () => {
    const billId = await movedToCounter(false, (bill) =>
      inTx(venue, (tx) =>
        saveDraftForTest(tx, bill.partyId, closer, {
          billId: bill.tabId,
          draftId: null,
          revision: 0,
          lines: [
            {
              menuItemId: at.offers.Burger ?? venue.item("Burger"),
              menuVersionId: spec.daily.versionId,
              quantity: "1",
            },
          ],
        }),
      ),
    );
    expect((await read(billId)).held).toEqual({
      total: "0.00",
      dishes: [
        { lineId: null, name: "Burger", quantity: "1.000", amount: null, chargeKept: false },
      ],
      cancelSlip: false,
    });
    await closed(billId, await counterRequest(billId));
    const drafts = await venue.db.select().from(orderDrafts).where(eq(orderDrafts.billId, billId));
    expect(drafts.flatMap(({ state }) => (state === "submitted" ? [] : [state]))).toEqual([
      "discarded",
    ]);
  });

  it("left unpaid: gone from the Counter's waiting list, owed in Find a bill, and paying it later settles it", async () => {
    const billId = await movedToCounter(false);
    await closed(billId, await counterRequest(billId));
    expect(await waitingIds()).not.toContain(billId);
    expect(await owedIds()).toContain(billId);
    await payCash({ partyId: "", tabId: billId }, "6.00");
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(await owedIds()).not.toContain(billId);
    expect(await waitingIds()).not.toContain(billId);
  });

  it("refuses to move the bill to a table once it is left unpaid", async () => {
    const billId = await movedToCounter(false);
    await closed(billId, await counterRequest(billId));
    const answer = await sendAsTill({ app, cookie }, "POST", `/api/bills/${billId}/move`, {
      to: { tableId: await venue.table(crypto.randomUUID()) },
      partyId: null,
      otherPartyId: null,
      submissionId: crypto.randomUUID(),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    });
    expect(answer).toMatchObject({ status: 409, body: { error: { code: "bill.left_unpaid" } } });
    expect(await partyOf(billId)).toBeNull();
  });
});

it("left unpaid at 0.00 with only counter-made dishes: not on the waiting list as ready to hand over", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  const { id } = await rowNamed(bill, "Soup");
  await venue.db
    .update(ticketItems)
    .set({ madeHere: true })
    .where(eq(ticketItems.workingOrderLineId, id));
  await serve(bill, "Soup");
  await seedGivenAwayLine(
    { db: venue.db, cfg: venue.cfg, operatorId: venue.operator.personId } as Parameters<
      typeof seedGivenAwayLine
    >[0],
    bill.tabId,
    1,
  );
  const expectedPartyRevision = await revisionOf(venue, bill.partyId);
  await inTx(venue, async (tx) =>
    moveBill(
      tx,
      venue.cfg,
      bill.tabId,
      { counter: { zoneId: null } },
      {
        expectedPartyRevision,
        partyId: bill.partyId,
        operatorId: closer,
        expectedEdits: await closingEditsForTest(tx, bill.partyId),
      },
    ),
  );
  expect(await read(bill.tabId)).toMatchObject({ ending: "unpaid", unpaid: "0.00" });
  await closed(bill.tabId, await counterRequest(bill.tabId));
  expect(await departureOf(bill.tabId)).toEqual([]);
  expect(await statusOf(venue, bill.tabId)).toBe("settled");
  expect(await waitingIds()).not.toContain(bill.tabId);
});

it("left unpaid for 6.00 with only counter-made dishes, then paid: not on the waiting list as ready to hand over", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  const { id } = await rowNamed(bill, "Soup");
  await venue.db
    .update(ticketItems)
    .set({ madeHere: true })
    .where(eq(ticketItems.workingOrderLineId, id));
  await serve(bill, "Soup");
  const expectedPartyRevision = await revisionOf(venue, bill.partyId);
  await inTx(venue, async (tx) =>
    moveBill(
      tx,
      venue.cfg,
      bill.tabId,
      { counter: { zoneId: null } },
      {
        expectedPartyRevision,
        partyId: bill.partyId,
        operatorId: closer,
        expectedEdits: await closingEditsForTest(tx, bill.partyId),
      },
    ),
  );
  expect(await read(bill.tabId)).toMatchObject({ ending: "unpaid", unpaid: "6.00" });
  await closed(bill.tabId, await counterRequest(bill.tabId));
  expect(await departureOf(bill.tabId)).toMatchObject([{ partyId: null, amount: 600 }]);
  await payCash({ partyId: "", tabId: bill.tabId }, "6.00");
  expect(await statusOf(venue, bill.tabId)).toBe("settled");
  expect(await waitingIds()).not.toContain(bill.tabId);
});

it("refuses a table's bill sent with the bill's own revision", async () => {
  const bill: CloseBill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  await serve(bill, "Soup");
  const { status, body } = await post(bill.tabId, {
    submissionId: crypto.randomUUID(),
    ending: "unpaid",
    shown: (await read(bill.tabId)).shown,
    expectedRevision: await billRevision(bill.tabId),
    expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
  });
  expect(status).toBe(409);
  expect(body).toMatchObject({ error: { code: "working_order.out_of_date" } });
});

it("takes the unpaid ending on a pay-later Counter order seated at a table with every dish served", async () => {
  const counterZone = venue.counter.zoneId;
  await inTx(venue, (tx) =>
    offerProducts(tx, { zone: { zoneId: counterZone }, paidWhen: "ticket_then_pay" }),
  );
  const billId = await counterOrder(venue, "Burger");
  await placeOrder(
    { ...specDeps(spec), admission: testTradingAdmission() },
    venue.cfg,
    billId,
    venue.operator.personId,
  );
  const tableId = await venue.table(crypto.randomUUID());
  await inTx(venue, async (tx) =>
    moveBill(
      tx,
      venue.cfg,
      billId,
      { tableId },
      {
        partyId: null,
        otherPartyId: null,
        submissionId: crypto.randomUUID(),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        operatorId: venue.operator.personId,
        expectedEdits: [await readBillEditState(tx, billId)],
      },
    ),
  );
  const partyId = (await partyOf(billId))!;
  await serve({ partyId, tabId: billId }, "Burger");
  expect(await read(billId)).toMatchObject({ ending: "unpaid", unpaid: "12.00" });
  const { filed } = await closed(billId, {
    submissionId: crypto.randomUUID(),
    ending: "unpaid",
    shown: (await read(billId)).shown,
    expectedPartyRevision: await revisionOf(venue, partyId),
    expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, partyId)),
  });
  expect(filed).toMatchObject([{ kind: "F2", total: "12.00" }]);
  expect(await departureOf(billId)).toMatchObject([{ partyId, amount: 1200 }]);
});
