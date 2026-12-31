import { saveCounterAddition } from "./testing/counter-addition.js";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import {
  BILL_CANCELLED_REASON,
  computeAdjustmentReport,
  LEFT_WITHOUT_PAYING_REASON,
} from "@waitron/adjustments";
import {
  adjustments,
  devices,
  invoiceDeliveries,
  orderDrafts,
  printJobs,
  ticketItems,
  unpaidDepartures,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  filedInvoiceOf,
  filedRecordsOf,
  invoiceRecords,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { setZoneSalePolicyOverride } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { readBillReopening } from "./reopened-bill-read.js";
import { reopenBill } from "./bill-reopen.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { seedGivenAwayLine } from "./testing/cancel-line.js";
import { moveBill } from "./move-bill.js";
import { createPartyBill } from "./parties.js";
import {
  attachKitchenPrinter,
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import {
  billsOfParty,
  commandFor,
  counterOrder,
  inTx,
  paymentsOf,
  placeByHand,
  revisionOf,
  statusOf,
  type PartyVenue,
} from "./testing/party-venue.js";
import { personHolding } from "./testing/session-holding.js";
import {
  sendSpecDishes,
  specDeps,
  specGrouping,
  specRows,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";

let at: CloseVenue;
let spec: SpecVenue;
let venue: PartyVenue;
let app: Hono;
/** Holds both rights a close can need. */
let closer: string;
let cookie: string;
let kitchenPrinter: string;
let deviceCookie: string;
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
  kitchenPrinter = await attachKitchenPrinter(venue);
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
  deviceCookie = await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId);
  cookie = `${SESSION_COOKIE}=${token}; ${deviceCookie}`;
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

/** A table's bill with a Soup (6.00), served unless asked, and a Burger (12.00) sent, printed if
 * asked, then moved to the Counter. */
async function movedToCounter(
  printed: boolean,
  beforeMove?: (bill: CloseBill) => Promise<unknown>,
  served = true,
): Promise<string> {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
  if (served) await serve(bill, "Soup");
  if (printed) await print(bill);
  await beforeMove?.(bill);
  return moveToCounter(bill);
}

/** Moves the table's bill to the Counter. */
async function moveToCounter(bill: CloseBill): Promise<string> {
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
        expectedEdits: [await readBillEditState(tx, bill.tabId)],
      },
    ),
  );
  expect(await partyOf(bill.tabId)).toBeNull();
  return bill.tabId;
}

/** Makes the Counter pay later until the test ends. */
async function payLaterAtCounter() {
  const set = (paidWhen: "ticket_then_pay" | null) =>
    inTx(venue, (tx) => setZoneSalePolicyOverride(tx, venue.counter.zoneId, "paidWhen", paidWhen));
  await set("ticket_then_pay");
  onTestFinished(() => set(null));
}

/** The ids on the Counter's waiting list, as the till reads it. */
async function waitingIds() {
  return (await waiting()).map((order) => order.id);
}

async function waiting() {
  const { status, body } = await sendAsTill({ app, cookie }, "GET", "/api/orders/counter-waiting");
  expect(status, JSON.stringify(body)).toBe(200);
  return body as unknown as { id: string; serviceMode: string | null }[];
}

/** Places the Counter order `billId`, checking it is placed as pay later. */
async function placePayLater(billId: string) {
  await placeOrder(
    { ...specDeps(spec), admission: testTradingAdmission() },
    venue.cfg,
    billId,
    venue.operator.personId,
  );
  expect((await waiting()).find(({ id }) => id === billId)?.serviceMode).toBe("ticket_then_pay");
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

  it.each([
    ["prints its receipt once on the till", true],
    ["lists its receipt once as not delivered, on a till with no receipt printer", false],
  ])("%s, the same request sent twice", async (_, hasPrinter) => {
    const till = eq(devices.id, venue.cfg.origin.deviceId!);
    const [{ receiptPrinterId }] = (await venue.db.select().from(devices).where(till)) as [
      typeof devices.$inferSelect,
    ];
    expect(receiptPrinterId).not.toBeNull();
    if (!hasPrinter) {
      onTestFinished(async () => {
        await venue.db.update(devices).set({ receiptPrinterId }).where(till);
      });
      await venue.db.update(devices).set({ receiptPrinterId: null }).where(till);
    }
    const billId = await movedToCounter(false);
    const request = await counterRequest(billId);

    const { filed } = await closed(billId, request);
    expect((await closed(billId, request)).filed).toEqual([]);

    const { saleId } = filed[0]!;
    expect(
      await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId)),
    ).toMatchObject(
      hasPrinter ? [{ printerId: receiptPrinterId, kind: "document", receiptCopy: false }] : [],
    );
    expect(
      await venue.db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, saleId)),
    ).toMatchObject(hasPrinter ? [] : [{ medium: "receipt", status: "failed" }]);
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

  it("identifies a Counter bill left unpaid before the till offers to reopen it", async () => {
    const billId = await movedToCounter(false);
    await closed(billId, await counterRequest(billId));
    const bill = await inTx(venue, (tx) =>
      readBillReopening(tx, specDeps(spec), venue.cfg, () => {}, billId),
    );
    expect(bill).toMatchObject({ partyId: null, mayReopen: false, leftUnpaid: true });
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

it("a table's bill with only counter-made dishes, left unpaid while its table stays open, moved to the Counter, then paid: not on the waiting list", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  const { id } = await rowNamed(bill, "Soup");
  await venue.db
    .update(ticketItems)
    .set({ madeHere: true })
    .where(eq(ticketItems.workingOrderLineId, id));
  await serve(bill, "Soup");
  const command = await commandFor(venue, bill.partyId);
  const other = await inTx(venue, (tx) => createPartyBill(tx, venue.cfg, bill.partyId, command));
  await sendDishes({ partyId: bill.partyId, tabId: other.billId }, [{ name: "Burger" }]);
  const { body } = await closed(bill.tabId, {
    submissionId: crypto.randomUUID(),
    ending: "unpaid",
    shown: (await read(bill.tabId)).shown,
    expectedPartyRevision: await revisionOf(venue, bill.partyId),
    expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
  });
  expect(body).toMatchObject({ state: "open", departures: [{ amount: "6.00" }] });
  await moveToCounter(bill);
  expect(await waitingIds()).not.toContain(bill.tabId);
  await payCash({ partyId: "", tabId: bill.tabId }, "6.00");
  expect(await statusOf(venue, bill.tabId)).toBe("settled");
  expect(await waitingIds()).not.toContain(bill.tabId);
});

describe("a bill moved after the window was read", () => {
  /** Sends `request` unchanged and checks that it is refused as out of date, writing nothing. */
  async function refusedAsMoved(billId: string, request: object) {
    const filedBefore = (await filedSaleIds()).length;
    expect(await post(billId, request)).toMatchObject({
      status: 409,
      body: { error: { code: "working_order.out_of_date" } },
    });
    expect(await filedSaleIds()).toHaveLength(filedBefore);
    expect(await departureOf(billId)).toEqual([]);
  }

  it("from a table to the Counter: the party's revision it was sent with is out of date", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
    await serve(bill, "Soup");
    const request = {
      submissionId: crypto.randomUUID(),
      ending: "unpaid",
      shown: (await read(bill.tabId)).shown,
      expectedPartyRevision: await revisionOf(venue, bill.partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
    };
    await moveToCounter(bill);
    await refusedAsMoved(bill.tabId, request);
  });

  it("from the Counter to a table: the bill's own revision it was sent with is out of date", async () => {
    const billId = await movedToCounter(false);
    const request = await counterRequest(billId);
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
          operatorId: closer,
          expectedEdits: [await readBillEditState(tx, billId)],
        },
      ),
    );
    expect(await partyOf(billId)).not.toBeNull();
    await refusedAsMoved(billId, request);
  });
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

describe("the cancel ending on a Counter order", () => {
  const cancelRequest = (billId: string) => counterRequest(billId, { ending: "cancel" });

  const cancellationsOf = (billId: string) =>
    venue.db
      .select({
        name: adjustments.lineName,
        reduction: adjustments.reduction,
        after: adjustments.afterAmount,
        reasonId: adjustments.reasonId,
      })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId))
      .orderBy(sql`${adjustments}.rowid`);
  const cancellation = (name: string, reduction: number) => ({
    name,
    reduction,
    after: 0,
    reasonId: BILL_CANCELLED_REASON.id,
  });

  /** The text of every slip the kitchen printer has had. */
  const kitchenSlips = async () =>
    (
      await venue.db
        .select()
        .from(printJobs)
        .where(eq(printJobs.printerId, kitchenPrinter))
        .orderBy(sql`${printJobs}.rowid`)
    ).map((job) => printedLines(job.payload).join("\n"));

  /** Sales credited and cancellations counted today, over every bill. */
  const reported = () =>
    inTx(venue, async (tx) => {
      const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
      const day = currentBusinessDay(clock);
      const range = { ...clock, fromBusinessDay: day, toBusinessDay: day };
      const { sales, count } = (await computeAdjustmentReport(tx, range)).overall;
      return { sales, count };
    });

  /** A pay-later Counter order of one Burger (12.00), placed, so sent with no receipt. */
  async function payLaterOrder(): Promise<string> {
    await payLaterAtCounter();
    const billId = await counterOrder(venue, "Burger");
    await placePayLater(billId);
    expect(await statusOf(venue, billId)).toBe("placed");
    return billId;
  }

  /** Gives back the 5.00 the bill's one payment put towards it, and none of its tip. */
  async function refundFive(billId: string): Promise<void> {
    const [payment] = await paymentsOf(venue, billId);
    const refunder = await personHolding(venue.db, ["payment.take", "sale.refund"], {
      pinHash: fixturePinHash("5555"),
    });
    const { token } = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId: refunder, pin: "5555" }),
    );
    const refunded = await sendAsTill(
      { app, cookie: `${SESSION_COOKIE}=${token}; ${deviceCookie}` },
      "POST",
      `/api/working-orders/${billId}/payments/${payment!.id}/refunds`,
      {
        submissionId: crypto.randomUUID(),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        manualConfirmed: true,
        ...(payment!.method === "cash" ? { drawer: "none" } : {}),
        reason: "Extra",
      },
    );
    expect(refunded.status, JSON.stringify(refunded.body)).toBe(200);
  }

  it("moved from a table with nothing served: files nothing, one row per dish, and ends", async () => {
    const billId = await movedToCounter(false, undefined, false);
    expect(await read(billId)).toMatchObject({ ending: "cancel", unpaid: "0.00" });
    const { body, filed } = await closed(billId, await cancelRequest(billId));
    expect(body).toEqual({ state: "closed", departures: [] });
    expect(filed).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("abandoned");
    expect(await cancellationsOf(billId)).toEqual([
      cancellation("Soup", 600),
      cancellation("Burger", 1200),
    ]);
    expect(await departureOf(billId)).toEqual([]);
  });
  it("printed: annuls the receipt, and leaves the Counter's waiting list", async () => {
    let saleId = "";
    const billId = await movedToCounter(
      false,
      async (bill) => {
        saleId = await print(bill);
      },
      false,
    );
    expect(await waitingIds()).toContain(billId);
    const filedBefore = (await filedSaleIds()).length;
    expect(await post(billId, await cancelRequest(billId))).toEqual({
      status: 200,
      body: { state: "closed", departures: [] },
    });
    expect((await filedSaleIds()).slice(filedBefore)).toEqual([saleId]);
    expect((await filedRecordsOf(venue.db, saleId)).map(({ kind }) => kind)).toEqual([
      "invoice",
      "cancellation",
    ]);
    expect(await statusOf(venue, billId)).toBe("abandoned");
    expect(await cancellationsOf(billId)).toEqual([
      cancellation("Soup", 600),
      cancellation("Burger", 1200),
    ]);
    expect(await waitingIds()).not.toContain(billId);
  });
  it("printed with 5.00 held: credited at once, waits on the Counter's waiting list owing 0.00, and ends at the refund", async () => {
    const billId = await movedToCounter(true, undefined, false);
    await payCash({ partyId: "", tabId: billId }, "5.00");
    const { body, filed } = await closed(billId, await cancelRequest(billId));
    expect(body).toEqual({ state: "closed", departures: [] });
    expect(filed).toMatchObject([{ kind: "R5", total: "-18.00" }]);
    expect(await statusOf(venue, billId)).toBe("placed");
    const waiting = await sendAsTill({ app, cookie }, "GET", "/api/orders/counter-waiting");
    expect(waiting.body as unknown as { id: string; total: string }[]).toContainEqual(
      expect.objectContaining({ id: billId, total: "0.00" }),
    );

    const filedBefore = (await filedSaleIds()).length;
    await refundFive(billId);
    expect(await statusOf(venue, billId)).toBe("abandoned");
    expect(await waitingIds()).not.toContain(billId);
    expect(await filedSaleIds()).toHaveLength(filedBefore);
  });
  it("placed with no receipt and 5.00 held: refused, filing nothing", async () => {
    const billId = await payLaterOrder();
    await payCash({ partyId: "", tabId: billId }, "5.00");
    const filedBefore = (await filedSaleIds()).length;
    expect(await read(billId)).toMatchObject({
      ending: "cancel",
      paid: "5.00",
      refusal: { code: "bill.payments_received" },
    });
    expect(await post(billId, await cancelRequest(billId))).toEqual({
      status: 409,
      body: { error: { code: "bill.payments_received", params: { workingOrderId: billId } } },
    });
    expect(await statusOf(venue, billId)).toBe("placed");
    expect(await filedSaleIds()).toHaveLength(filedBefore);
  });
  it("placed with no receipt and only a card's tip held: refused", async () => {
    const billId = await payLaterOrder();
    await takeBillPayment(
      specDeps(spec),
      venue.cfg,
      billId,
      {
        submissionId: crypto.randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "card",
        entry: "manual",
        addedTip: "1.00",
        applied: "5.00",
        tip: "1.00",
      },
      venue.operator,
    );
    await refundFive(billId);
    const refusal = { code: "bill.payments_received" };
    expect(await read(billId)).toMatchObject({ paid: "0.00", tips: "1.00", refusal });
    expect(await post(billId, await cancelRequest(billId))).toMatchObject({
      status: 409,
      body: { error: refusal },
    });
  });
  it.each([
    ["cancel", false],
    ["unpaid", true],
  ])("refuses a reopened Counter order, filing nothing: the %s ending", async (ending, served) => {
    const billId = await movedToCounter(true, undefined, served);
    const { shown } = await read(billId);
    await inTx(venue, async (tx) =>
      reopenBill(tx, specDeps(spec), venue.cfg, billId, await billRevision(billId), {
        personId: venue.operator.personId,
        sessionId: crypto.randomUUID(),
      }),
    );
    const filedBefore = (await filedSaleIds()).length;
    const refusal = {
      status: 409,
      body: { error: { code: "bill.reopened", params: { workingOrderId: billId } } },
    };
    expect(await sendAsTill({ app, cookie }, "GET", path(billId))).toEqual(refusal);
    const request = {
      submissionId: crypto.randomUUID(),
      ending,
      shown,
      expectedRevision: await billRevision(billId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    };
    expect(await post(billId, request)).toEqual(refusal);
    expect(await filedSaleIds()).toHaveLength(filedBefore);
    expect(await statusOf(venue, billId)).toBe("open");
  });
  it("placed with no receipt, with an extra and a set menu: each dish at the bill's own prices, and sales unchanged", async () => {
    const billId = await movedToCounter(
      false,
      (bill) =>
        sendSpecDishes(
          spec,
          bill,
          [
            { dish: "Soup", from: spec.daily, extras: [spec.bread] },
            { dish: "Hake", from: spec.daily },
          ],
          "fire",
        ),
      false,
    );
    await placeByHand(venue, billId);
    const [before, slipsBefore] = [await reported(), (await kitchenSlips()).length];
    const { filed } = await closed(billId, await cancelRequest(billId));
    expect(filed).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("abandoned");
    expect(
      await venue.db
        .select({
          name: adjustments.lineName,
          reduction: adjustments.reduction,
          nominal: adjustments.nominalValue,
        })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId))
        .orderBy(sql`${adjustments}.rowid`),
    ).toEqual([
      { name: "Soup", reduction: 1400, nominal: 1400 },
      { name: "Burger", reduction: 1200, nominal: 1200 },
      { name: "Soup", reduction: 750, nominal: 750 },
      { name: "Hake", reduction: 0, nominal: 0 },
    ]);
    expect(await reported()).toEqual({ ...before, count: before.count + 4 });
    expect((await kitchenSlips()).slice(slipsBefore)).toHaveLength(4);
  });
  it("open with two set menus sent together: each menu's price on a dish of its own", async () => {
    const bill = await seated();
    const daily = { from: spec.daily };
    await sendSpecDishes(
      spec,
      bill,
      [
        { dish: "Soup", ...daily },
        { dish: "Hake", ...daily },
        { dish: "Soup", ...daily },
        { dish: "Hake", ...daily },
      ],
      "fire",
    );
    const billId = await moveToCounter(bill);
    expect((await specGrouping(spec, billId)).rows.map((row) => row.what)).toEqual([
      ...["Soup", "Hake", "Soup", "Hake"],
      ...["Lunch menu 1", "Lunch menu 2"],
    ]);
    const { filed } = await closed(billId, await cancelRequest(billId));
    expect(filed).toEqual([]);
    expect(
      await venue.db
        .select({
          name: adjustments.lineName,
          reduction: adjustments.reduction,
          nominal: adjustments.nominalValue,
        })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId))
        .orderBy(sql`${adjustments}.rowid`),
    ).toEqual([
      { name: "Soup", reduction: 1400, nominal: 1400 },
      { name: "Hake", reduction: 0, nominal: 0 },
      { name: "Soup", reduction: 1400, nominal: 1400 },
      { name: "Hake", reduction: 0, nominal: 0 },
    ]);
  });
  it("closes a Counter order with a saved dish without sending its cancellation to the kitchen", async () => {
    const id = await payLaterOrder();
    await inTx(venue, (tx) =>
      saveCounterAddition(tx, venue, venue.operator.personId, id, venue.counterItem("Paella")),
    );
    expect(await read(id)).toMatchObject({
      held: { dishes: [{ name: "Paella" }], cancelSlip: false },
      sent: { total: "12.00" },
    });
    const before = (await kitchenSlips()).length;
    expect((await closed(id, await cancelRequest(id))).filed).toEqual([]);
    expect(await statusOf(venue, id)).toBe("abandoned");
    const slips = (await kitchenSlips()).slice(before).join("\n");
    expect(slips).toContain("BURG");
    expect(slips).not.toContain("PAEL");
  });
  it("a pay-later order sent with no receipt: files nothing, tells the kitchen, keeps its lines, and counts the dish once", async () => {
    const billId = await payLaterOrder();
    expect(await read(billId)).toMatchObject({
      ending: "cancel",
      served: { dishes: [] },
      sent: { total: "12.00", cancelSlip: true },
      unpaid: "0.00",
    });
    expect(await waitingIds()).toContain(billId);
    const [before, slipsBefore] = [await reported(), (await kitchenSlips()).length];
    const { body, filed } = await closed(billId, await cancelRequest(billId));
    expect(body).toEqual({ state: "closed", departures: [] });
    expect(filed).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("abandoned");
    expect(await cancellationsOf(billId)).toEqual([cancellation("Burger", 1200)]);
    expect((await specRows(spec, billId)).map(({ name }) => name)).toEqual(["Burger"]);
    const slips = (await kitchenSlips()).slice(slipsBefore).join("\n");
    expect(slips).toContain(kitchenTicketWords("es").void);
    expect(slips).toContain("BURG");
    expect(await reported()).toEqual({ ...before, count: before.count + 1 });
    expect(await waitingIds()).not.toContain(billId);
  });
  it("a pay-later order moved to a table, nothing served: the same, and the table gets a new empty bill", async () => {
    const billId = await payLaterOrder();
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
    const slipsBefore = (await kitchenSlips()).length;
    const { body, filed } = await closed(billId, {
      submissionId: crypto.randomUUID(),
      ending: "cancel",
      shown: (await read(billId)).shown,
      expectedPartyRevision: await revisionOf(venue, partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, partyId)),
    });
    expect(body).toEqual({ state: "open", departures: [] });
    expect(filed).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("abandoned");
    expect(await cancellationsOf(billId)).toEqual([cancellation("Burger", 1200)]);
    expect((await specRows(spec, billId)).map(({ name }) => name)).toEqual(["Burger"]);
    expect((await kitchenSlips()).slice(slipsBefore).join("\n")).toContain("BURG");
    const others = (await billsOfParty(venue, partyId)).filter((id) => id !== billId);
    expect(others).toHaveLength(1);
    expect(await statusOf(venue, others[0]!)).toBe("open");
    expect(await specRows(spec, others[0]!)).toEqual([]);
  });
});

it("takes the unpaid ending on a pay-later Counter order seated at a table with every dish served", async () => {
  await payLaterAtCounter();
  const billId = await counterOrder(venue, "Burger");
  await placePayLater(billId);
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
