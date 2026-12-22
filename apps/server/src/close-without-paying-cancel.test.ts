import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import {
  BILL_CANCELLED_REASON,
  computeAdjustmentReport,
  createAdjustmentReason,
} from "@waitron/adjustments";
import {
  adjustments,
  devices,
  orderAmendments,
  printJobs,
  refunds,
  saleSettlements,
  sales,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  filedInvoiceOf,
  filedRecipientsOf,
  filedRecordsOf,
  invoiceRecords,
  recordInvoiceNumber,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { reopenBill } from "./bill-reopen.js";
import { requestBill } from "./bill-request.js";
import { isCancelled } from "./cancelled-bill.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { createPartyBill } from "./parties.js";
import { BAR_SOL, fullInvoice } from "./testing/bill-invoice-fixture.js";
import {
  attachKitchenPrinter,
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import { billRefundFields, takeBillPayment } from "./testing/bill-payment-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { markDelivered, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import {
  billRow,
  billsOfParty,
  commandFor,
  inTx,
  partyRow,
  paymentsOf,
  revisionOf,
  statusOf,
  type PartyVenue,
} from "./testing/party-venue.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { personHolding } from "./testing/session-holding.js";
import {
  sendSpecDishes,
  specDeps,
  specGrouping,
  specRows,
} from "./testing/set-menu-spec-fixture.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { discountRowsHeldOn, holdDiscount, type DiscountGiver } from "./testing/bill-discounts.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";

let at: CloseVenue;
let venue: PartyVenue;
let app: Hono;
let deviceCookie: string;
/** Holds neither right a close can need. */
let cookie: string;
/** Holds both. */
let holder: string;
let kitchenPrinter: string;
const pinThrottle = createPinThrottle();

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
    ({ venue } = at.spec);
  },
});

beforeAll(async () => {
  kitchenPrinter = await attachKitchenPrinter(venue);
  app = new Hono();
  mountTillApi(
    app,
    {
      ...specDeps(at.spec),
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: venue.cfg.locale,
      pinThrottle,
      invoiceEmailAvailable: () => Promise.resolve(true),
    },
    () => {},
  );
  deviceCookie = await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId);
  cookie = await signedInHolding();
  holder = await signedInHolding("sale.void", "sale.rectify");
});

const holding = (...permissions: string[]) =>
  personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") });

const signedInHolding = async (...permissions: string[]) => signedIn(await holding(...permissions));

async function signedIn(personId: string): Promise<string> {
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${token}; ${deviceCookie}`;
}

const { bookRows, draftStates, leaveUnsent, payCash, print, seated, sendDishes, serve } =
  closeBillHelpers(() => at);

const pathOf = (bill: CloseBill) => `/api/bills/${bill.tabId}/close-without-paying`;

async function read(bill: CloseBill, as = cookie) {
  const { status, body } = await sendAsTill({ app, cookie: as }, "GET", pathOf(bill));
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

/** A Soup (6.00) and a Burger (12.00) sent, neither served. */
async function nothingServed() {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
  return bill;
}

describe("the one right a cancel needs", () => {
  it("is sale.rectify for a receipt that held money, whose corrective prints", async () => {
    const bill = await nothingServed();
    await payCash(bill, "5.00");
    await print(bill);
    const view = { ending: "cancel", correctedReceiptPrints: true, refusal: null };
    expect(await read(bill)).toMatchObject({ ...view, needs: ["sale.rectify"] });
    const rectifies = await signedInHolding("sale.rectify");
    expect(await read(bill, rectifies)).toMatchObject({ ...view, needs: [] });
  });
});

describe("a full invoice", () => {
  it("sent to the printer: its corrective prints, under sale.rectify", async () => {
    const bill = await nothingServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    await print(bill);
    expect(await read(bill)).toMatchObject({
      ending: "cancel",
      needs: ["sale.rectify"],
      correctedReceiptPrints: true,
      refusal: null,
    });
  });
});

/** The window of a bill holding a 5.00 payment on account. */
const onAccount = {
  ending: "cancel",
  paid: "5.00",
  correctedReceiptPrints: false,
  refusal: { code: "bill.payments_received" },
};

describe("a payment on account", () => {
  it("is refused on a full invoice, with no corrective to print", async () => {
    const bill = await nothingServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    await payCash(bill, "5.00", true);
    await print(bill);
    expect(await read(bill)).toMatchObject(onAccount);
  });
});

describe("a bill reopened and not closed again", () => {
  const filed = async () => ({
    sales: (await venue.db.select().from(sales)).length,
    records: (await venue.db.select().from(invoiceRecords)).length,
  });

  it.each([
    ["cancel", false],
    ["unpaid", true],
  ])("is refused, filing nothing: the %s ending", async (ending, served) => {
    const bill = await nothingServed();
    if (served) await serve(bill, "Soup");
    await print(bill);
    const window = await read(bill);
    expect(window.ending).toBe(ending);
    const { revision } = await billRow(venue, bill.tabId);
    await inTx(venue, (tx) =>
      reopenBill(tx, specDeps(at.spec), venue.cfg, bill.tabId, revision, {
        personId: venue.operator.personId,
        sessionId: crypto.randomUUID(),
      }),
    );

    const before = await filed();
    const refusal = {
      status: 409,
      body: { error: { code: "bill.reopened", params: { workingOrderId: bill.tabId } } },
    };
    expect(await sendAsTill({ app, cookie }, "GET", pathOf(bill))).toEqual(refusal);
    const request = {
      submissionId: crypto.randomUUID(),
      ending,
      shown: window.shown,
      expectedPartyRevision: await revisionOf(venue, bill.partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
    };
    expect(await sendAsTill({ app, cookie: holder }, "POST", pathOf(bill), request)).toEqual(
      refusal,
    );
    expect(await filed()).toEqual(before);
    expect(await statusOf(venue, bill.tabId)).toBe("open");
  });
});

describe("cancelling it", () => {
  type Send = { as?: string; override?: object; [field: string]: unknown };

  /** The request a till sends after reading the window. */
  async function requestFor(bill: CloseBill, { as = holder, ...more }: Send = {}) {
    return {
      submissionId: crypto.randomUUID(),
      ending: "cancel",
      shown: (await read(bill, as)).shown,
      expectedPartyRevision: await revisionOf(venue, bill.partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
      ...more,
    };
  }

  const post = (bill: CloseBill, body: object, as = holder) =>
    sendAsTill({ app, cookie: as }, "POST", pathOf(bill), body);

  const inOrder = <Row>(rows: Promise<Row[]>, from: number) => rows.then((all) => all.slice(from));
  const records = (from = 0) =>
    inOrder(
      venue.db
        .select()
        .from(invoiceRecords)
        .orderBy(sql`${invoiceRecords}.rowid`),
      from,
    );
  const jobs = (from = 0) =>
    inOrder(
      venue.db
        .select()
        .from(printJobs)
        .orderBy(sql`${printJobs}.rowid`),
      from,
    );

  const cancellationsOf = (bill: CloseBill) =>
    venue.db
      .select({
        name: adjustments.lineName,
        reduction: adjustments.reduction,
        after: adjustments.afterAmount,
        reasonId: adjustments.reasonId,
        reason: adjustments.reasonName,
        action: adjustments.action,
        approvedBy: adjustments.approvedBy,
      })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, bill.tabId))
      .orderBy(sql`${adjustments}.rowid`);

  const REASON = BILL_CANCELLED_REASON.names.es!;
  const cancellation = (name: string, reduction: number, approvedBy: string | null = null) => ({
    name,
    reduction,
    after: 0,
    reasonId: BILL_CANCELLED_REASON.id,
    reason: REASON,
    action: "cancel",
    approvedBy,
  });

  /** Cancels the bill, checking that it ends with every dish on the Cancellations report and its
   * table left with one new empty bill; answers the records filed and what printed. */
  async function cancelled(bill: CloseBill, options: Send = {}) {
    const request = await requestFor(bill, options);
    const before = { records: (await records()).length, jobs: (await jobs()).length };
    const answer = await post(bill, request, options.as);
    expect(answer).toEqual({ status: 200, body: { state: "open", departures: [] } });

    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    const others = (await billsOfParty(venue, bill.partyId)).filter((id) => id !== bill.tabId);
    expect(others).toHaveLength(1);
    expect(await statusOf(venue, others[0]!)).toBe("open");
    expect(await specRows(at.spec, others[0]!)).toEqual([]);
    expect((await partyRow(venue, bill.partyId)).state).toBe("open");
    expect(await revisionOf(venue, bill.partyId)).toBeGreaterThan(request.expectedPartyRevision);
    const amendments = await venue.db
      .select()
      .from(orderAmendments)
      .where(eq(orderAmendments.workingOrderId, bill.tabId))
      .orderBy(orderAmendments.sequenceNo);
    expect(amendments.at(-1)).toMatchObject({ kind: "order_cancelled", reason: REASON });

    const printed = await jobs(before.jobs);
    return {
      request,
      answer,
      filed: await records(before.records),
      slips: printed
        .filter((job) => job.printerId === kitchenPrinter)
        .map((job) => printedLines(job.payload).join("\n")),
      receipts: printed.filter((job) => job.printerId !== kitchenPrinter),
    };
  }

  /** Sales credited and cancellations counted today, over every bill. */
  const reported = () =>
    inTx(venue, async (tx) => {
      const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
      const day = currentBusinessDay(clock);
      const range = { ...clock, fromBusinessDay: day, toBusinessDay: day };
      const { sales, count } = (await computeAdjustmentReport(tx, range)).overall;
      return { sales, count };
    });

  async function refuses(bill: CloseBill, body: object, refusal: object, as = holder) {
    const before = bookRows();
    const answer = await post(bill, body, as);
    expect(bookRows()).toEqual(before);
    expect({ status: answer.status, ...(answer.body.error as object) }).toMatchObject(refusal);
  }

  const conflict = (bill: CloseBill, code: string) => ({
    status: 409,
    code,
    params: { workingOrderId: bill.tabId },
  });
  const moneyHeld = (bill: CloseBill) => conflict(bill, "bill.payments_received");
  const lacking = (permission: string) => ({
    status: 403,
    code: "authorization.not_permitted",
    params: { permission },
  });

  const numberOf = (saleId: string) =>
    venue.db
      .select()
      .from(invoiceRecords)
      .where(eq(invoiceRecords.saleId, saleId))
      .then((rows) => recordInvoiceNumber(rows[0]!));

  /** Takes 5.00, with the tip by hand-keyed card, answering how to give the 5.00 back. */
  async function payFive(bill: CloseBill, tip = "0.00") {
    if (tip === "0.00") await payCash(bill, "5.00");
    else
      await takeBillPayment(
        specDeps(at.spec),
        venue.cfg,
        bill.tabId,
        {
          submissionId: crypto.randomUUID(),
          kind: "contribution",
          amount: "5.00",
          method: "card",
          entry: "manual",
          addedTip: tip,
          applied: "5.00",
          tip,
        },
        venue.operator,
      );
    const [payment] = await paymentsOf(venue, bill.tabId);
    return async () => {
      const { status, body } = await sendAsTill(
        { app, cookie: await signedInHolding("payment.take", "sale.refund") },
        "POST",
        `/api/working-orders/${bill.tabId}/payments/${payment!.id}/refunds`,
        {
          submissionId: crypto.randomUUID(),
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Extra",
          ...(tip === "0.00" ? {} : { manualConfirmed: true }),
        },
      );
      expect(status, JSON.stringify(body)).toBe(200);
    };
  }

  it("no receipt: files nothing, sends the slips, discards the saved dish, leaves a new empty bill", async () => {
    const bill = await nothingServed();
    const person = await holding("sale.void");
    await leaveUnsent(bill, "Hake", person);
    const { filed, slips, receipts } = await cancelled(bill, { as: await signedIn(person) });
    expect(filed).toEqual([]);
    expect(receipts).toEqual([]);
    const paper = slips.join("\n");
    expect(paper).toContain(kitchenTicketWords("es").void);
    expect(paper).toContain("BURG");
    expect(await draftStates(bill)).toEqual(["discarded"]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Soup", 600),
      cancellation("Burger", 1200),
    ]);
  });

  it("no receipt, with a set menu: the menu's price stays in the report's sales", async () => {
    const bill = await nothingServed();
    await sendSpecDishes(
      at.spec,
      bill,
      [
        { dish: "Soup", from: at.spec.daily, extras: [at.spec.bread] },
        { dish: "Hake", from: at.spec.daily },
      ],
      "fire",
    );
    const before = await reported();
    expect((await cancelled(bill)).filed).toEqual([]);
    expect(
      await venue.db
        .select({
          name: adjustments.lineName,
          reduction: adjustments.reduction,
          nominal: adjustments.nominalValue,
        })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, bill.tabId))
        .orderBy(sql`${adjustments}.rowid`),
    ).toEqual([
      { name: "Soup", reduction: 1400, nominal: 1400 },
      { name: "Burger", reduction: 1200, nominal: 1200 },
      { name: "Soup", reduction: 750, nominal: 750 },
      { name: "Hake", reduction: 0, nominal: 0 },
    ]);
    expect(await reported()).toEqual({ ...before, count: before.count + 4 });
  });

  it("no receipt, with two set menus sent together: each menu's price on a dish of its own", async () => {
    const bill = await seated();
    const daily = { from: at.spec.daily };
    await sendSpecDishes(
      at.spec,
      bill,
      [
        { dish: "Soup", ...daily },
        { dish: "Hake", ...daily },
        { dish: "Soup", ...daily },
        { dish: "Hake", ...daily },
      ],
      "fire",
    );
    expect((await specGrouping(at.spec, bill.tabId)).rows.map((row) => row.what)).toEqual([
      ...["Soup", "Hake", "Soup", "Hake"],
      ...["Lunch menu 1", "Lunch menu 2"],
    ]);
    expect((await read(bill, holder)).sent).toMatchObject({
      total: "28.00",
      dishes: [{ amount: "14.00" }, { amount: "0.00" }, { amount: "14.00" }, { amount: "0.00" }],
    });
    await cancelled(bill);
    expect((await cancellationsOf(bill)).map(({ name, reduction }) => [name, reduction])).toEqual([
      ["Soup", 1400],
      ["Hake", 0],
      ["Soup", 1400],
      ["Hake", 0],
    ]);
  });

  it("a receipt never paid: an annulment of it, filed once however often it is sent", async () => {
    const bill = await nothingServed();
    const saleId = await print(bill);
    const { request, answer, filed, slips } = await cancelled(bill);
    expect(filed.map((row) => [row.saleId, recordInvoiceNumber(row)])).toEqual([
      [saleId, await numberOf(saleId)],
    ]);
    expect((await filedRecordsOf(venue.db, saleId)).map(({ kind }) => kind)).toEqual([
      "invoice",
      "cancellation",
    ]);
    expect(slips.join("\n")).toContain("BURG");
    const before = bookRows();
    expect(await post(bill, request)).toEqual(answer);
    expect(bookRows()).toEqual(before);
  });

  /** Cancels a bill whose receipt is `saleId`, checking it files one corrective of `names` by
   * differences for minus its whole 18.00, and settles the receipt. */
  async function credited(bill: CloseBill, saleId: string, kind: string, names = saleId) {
    const { filed, receipts } = await cancelled(bill);
    expect(filed).toHaveLength(1);
    const corrective = filed[0]!.saleId!;
    expect(filedInvoiceOf(venue.db, corrective)).toMatchObject({
      kind,
      correctionKind: "I",
      total: "-18.00",
      vatTotal: "-1.64",
      corrects: [{ number: await numberOf(names) }],
    });
    expect(
      await venue.db.select().from(saleSettlements).where(eq(saleSettlements.saleId, saleId)),
    ).toHaveLength(1);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Soup", 600),
      cancellation("Burger", 1200),
    ]);
    return { corrective, receipts };
  }

  it("a full invoice: one R1 to the same customer, printed as the invoice was", async () => {
    const bill = await nothingServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    const saleId = await print(bill);
    const { corrective, receipts } = await credited(bill, saleId, "R1");
    expect(receipts).toMatchObject([{ saleId: corrective }]);
    expect(filedRecipientsOf(venue.db, corrective)).toEqual([
      { name: BAR_SOL.legalName, taxId: BAR_SOL.taxId },
    ]);
  });

  it("money all given back before the print: an R5, not an annulment", async () => {
    const bill = await nothingServed();
    const giveBack = await payFive(bill);
    await giveBack();
    const { corrective, receipts } = await credited(bill, await print(bill), "R5");
    expect(receipts).toMatchObject([{ saleId: corrective, receiptCopy: false }]);
  });

  it("a receipt and 5.00 held: its R5 prints at once, then the refund ends it", async () => {
    const bill = await nothingServed();
    const giveBack = await payFive(bill);
    const saleId = await print(bill);
    const request = await requestFor(bill);
    const before = { records: (await records()).length, jobs: (await jobs()).length };
    expect(await post(bill, request)).toMatchObject({ status: 200 });

    const filed = await records(before.records);
    expect(filed).toHaveLength(1);
    const corrective = filed[0]!.saleId!;
    expect(filedInvoiceOf(venue.db, corrective)).toMatchObject({
      kind: "R5",
      total: "-18.00",
      corrects: [{ number: await numberOf(saleId) }],
    });
    const receipts = (await jobs(before.jobs)).filter((job) => job.printerId !== kitchenPrinter);
    expect(receipts).toMatchObject([{ saleId: corrective, receiptCopy: false }]);

    expect(await statusOf(venue, bill.tabId)).toBe("placed");
    await giveBack();
    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    expect(await records(before.records)).toHaveLength(1);
  });

  it.each([
    ["is emailed to where the receipt went", "guest@example.test", "email", []],
    ["is listed, the receipt never emailed", null, "receipt", ["failed"]],
  ])(
    "a receipt and 5.00 held, on a till with no receipt printer: its R5 %s, once",
    async (_, recipient, medium, alerts) => {
      await inTx(venue, (tx) => setReceiptContact(tx, "dining@example.test"));
      onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
      const bill = await nothingServed();
      const giveBack = await payFive(bill);
      const receiptId = await print(bill);
      venue.db.run(sql`update print_jobs set status = 'done' where sale_id = ${receiptId}`);
      const from = { db: venue.db, adminId: venue.operator.personId };
      if (recipient !== null) await markDelivered(from, receiptId, { medium: "email", recipient });
      const till = eq(devices.id, venue.cfg.origin.deviceId);
      const [{ receiptPrinterId }] = await venue.db.select().from(devices).where(till);
      await venue.db.update(devices).set({ receiptPrinterId: null }).where(till);
      onTestFinished(async () => {
        await venue.db.update(devices).set({ receiptPrinterId }).where(till);
      });
      const request = await requestFor(bill);
      const recordsBefore = (await records()).length;

      const answer = await post(bill, request);
      expect(answer).toMatchObject({ status: 200 });
      expect((answer.body as { receiptPrint?: unknown }).receiptPrint).toEqual(
        recipient === null ? { status: "not_queued", thisDevice: true } : undefined,
      );
      expect(await post(bill, request)).toEqual(answer);
      await giveBack();

      const filed = await records(recordsBefore);
      expect(filed).toHaveLength(1);
      const corrective = filed[0]!.saleId!;
      expect((await jobs()).filter((job) => job.saleId === corrective)).toEqual([]);
      expect(
        venue.db.all(
          sql`select medium, recipient from invoice_deliveries where sale_id = ${corrective}`,
        ),
      ).toEqual([{ medium, recipient }]);
      expect(await alertsOf(venue, corrective)).toEqual(alerts);
    },
  );

  it("no receipt and 5.00 paid: cancels and waits, filing nothing, and the refund ends it with no sale", async () => {
    const bill = await nothingServed();
    const giveBack = await payFive(bill);
    const before = (await records()).length;
    expect(await post(bill, await requestFor(bill))).toEqual({
      status: 200,
      body: { state: "open", departures: [] },
    });
    expect(await statusOf(venue, bill.tabId)).toBe("open");
    expect(await billsOfParty(venue, bill.partyId)).toEqual([bill.tabId]);
    await giveBack();
    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    expect(await billsOfParty(venue, bill.partyId)).toHaveLength(2);
    expect(await records(before)).toEqual([]);
  });

  async function tipping() {
    await setTipsForTest(venue.db, true);
    onTestFinished(() => setTipsForTest(venue.db, false));
  }

  it("a payment given back without its tip: shows the tip, and cancels and waits while it is held", async () => {
    await tipping();
    const bill = await nothingServed();
    const { shown } = await read(bill);
    const giveBack = await payFive(bill, "1.00");
    await giveBack();
    const view = await read(bill);
    expect(view).toMatchObject({ paid: "0.00", tips: "1.00", refusal: null });
    expect(view.shown).not.toBe(shown);
    const before = (await records()).length;
    expect(await post(bill, await requestFor(bill))).toEqual({
      status: 200,
      body: { state: "open", departures: [] },
    });
    expect(await records(before)).toEqual([]);
    expect(await statusOf(venue, bill.tabId)).toBe("open");
    expect(await inTx(venue, (tx) => isCancelled(tx, bill.tabId))).toBe(true);
    expect(await billsOfParty(venue, bill.partyId)).toEqual([bill.tabId]);
  });

  it("a full invoice and 5.00 held: one R1 at once, printed as the invoice was, then the refund ends it", async () => {
    const bill = await nothingServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    const giveBack = await payFive(bill);
    const saleId = await print(bill);
    const request = await requestFor(bill);
    const before = { records: (await records()).length, jobs: (await jobs()).length };
    expect(await post(bill, request)).toMatchObject({ status: 200 });

    const filed = await records(before.records);
    expect(filed).toHaveLength(1);
    const corrective = filed[0]!.saleId!;
    expect(filedInvoiceOf(venue.db, corrective)).toMatchObject({
      kind: "R1",
      correctionKind: "I",
      total: "-18.00",
      corrects: [{ number: await numberOf(saleId) }],
    });
    expect(filedRecipientsOf(venue.db, corrective)).toEqual([
      { name: BAR_SOL.legalName, taxId: BAR_SOL.taxId },
    ]);
    const printed = await jobs(before.jobs);
    const [slips, receipts] = [true, false].map((kitchen) =>
      printed.filter((job) => (job.printerId === kitchenPrinter) === kitchen),
    );
    expect(receipts).toMatchObject([{ saleId: corrective }]);
    expect(slips!.map((job) => printedLines(job.payload).join("\n")).join("\n")).toContain("BURG");
    expect(await statusOf(venue, bill.tabId)).toBe("placed");

    await giveBack();
    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    expect(await records(before.records)).toHaveLength(1);
  });

  it("a payment on account: refused in the window and at the press, receipt or not", async () => {
    const bill = await nothingServed();
    await payCash(bill, "5.00", true);
    expect(await read(bill)).toMatchObject(onAccount);
    await refuses(bill, await requestFor(bill), moneyHeld(bill));
    await print(bill);
    expect(await read(bill)).toMatchObject(onAccount);
    await refuses(bill, await requestFor(bill), lacking("sale.rectify"), cookie);
    await refuses(bill, await requestFor(bill), moneyHeld(bill));
  });

  it.each([
    ["sale.void", "with no receipt", async () => {}],
    ["sale.void", "to annul", async (bill: CloseBill) => void (await print(bill))],
    [
      "sale.rectify",
      "to credit",
      async (bill: CloseBill) => {
        await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
        await print(bill);
      },
    ],
  ])("asks for %s alone %s, its approver on every row", async (right, _, arrange) => {
    const bill = await nothingServed();
    await arrange(bill);
    const approver = async (permission: string) => ({
      personId: await holding(permission),
      pin: "5555",
    });
    const other = await approver(right === "sale.void" ? "sale.rectify" : "sale.void");
    const request = await requestFor(bill, { as: cookie });
    await refuses(bill, request, lacking(right), cookie);
    await refuses(bill, { ...request, override: other }, lacking(right), cookie);
    // The bill is checked before the right is asked for.
    await refuses(bill, { ...request, shown: "stale" }, conflict(bill, "bill.changed"), cookie);

    const override = await approver(right);
    await cancelled(bill, { as: cookie, override });
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Soup", 600, override.personId),
      cancellation("Burger", 1200, override.personId),
    ]);
  });

  describe("the table's request for the bill", () => {
    const requestedAt = async (bill: CloseBill) =>
      (await partyRow(venue, bill.partyId)).billRequestedAt;

    async function billRequested(bill: CloseBill) {
      const command = await commandFor(venue, bill.partyId);
      await inTx(venue, (tx) =>
        requestBill(tx, bill.partyId, true, { ...command, submissionId: crypto.randomUUID() }),
      );
      const at = await requestedAt(bill);
      expect(at).not.toBeNull();
      return at;
    }

    it("clears once nothing is left to pay", async () => {
      const bill = await nothingServed();
      await billRequested(bill);
      await cancelled(bill);
      expect(await requestedAt(bill)).toBeNull();
    });

    it("stays while another bill of the table still owes", async () => {
      const bill = await nothingServed();
      const command = await commandFor(venue, bill.partyId);
      const { billId } = await inTx(venue, (tx) =>
        createPartyBill(tx, venue.cfg, bill.partyId, command),
      );
      await sendDishes({ partyId: bill.partyId, tabId: billId }, [{ name: "Hake" }]);
      const at = await billRequested(bill);
      expect(await post(bill, await requestFor(bill))).toMatchObject({ status: 200 });
      expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
      expect(await requestedAt(bill)).toBe(at);
    });
  });

  it("a held dish on printed paper gets its correction, receipt or not", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    onTestFinished(() => inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false })));
    for (const printed of [false, true]) {
      const bill = await seated();
      await sendDishes(bill, [{ name: "Burger" }], "hold");
      if (printed) await print(bill);
      const { slips } = await cancelled(bill);
      expect(slips).toHaveLength(1);
      expect(slips[0]).toContain(kitchenTicketWords("es").holdCancelled);
      expect(slips[0]).toContain("BURG");
    }
  });

  it("refuses when a dish was served or the party changed since it was read", async () => {
    const bill = await nothingServed();
    await print(bill);
    const stale = await requestFor(bill, { expectedPartyRevision: 0 });
    await refuses(bill, stale, { status: 409, code: "party.out_of_date" });
    const request = await requestFor(bill);
    await serve(bill, "Soup");
    const changed = conflict(bill, "bill.changed");
    await refuses(bill, request, changed);
    // The window now shows the unpaid ending.
    await refuses(bill, await requestFor(bill), changed);
  });

  let giver: DiscountGiver | undefined;

  /** The Soup and Burger bill holding 10.00 off, and the bill its Soup moved to, holding the
   * Soup's 3.33 of it. */
  async function tenEurosOffAndTheSoupMoved() {
    const bill = await nothingServed();
    giver ??= await inTx(venue, async (tx) => {
      const reason = await createAdjustmentReason(tx, {
        name: "Guest complaint",
        names: { en: "Guest complaint", es: "Queja" },
        kind: "comp",
        actions: ["discount_amount"],
        maxPercentBp: null,
        maxAmount: null,
        noteRequired: false,
      });
      return { reasonId: { complaint: reason.id }, staffId: venue.operator.personId };
    });
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver!, {
        workingOrderId: bill.tabId,
        action: "discount_amount",
        percentBp: null,
        amount: 1000,
      }),
    );
    const soup = (await specRows(at.spec, bill.tabId)).find(({ name }) => name === "Soup")!;
    const command = { ...(await commandFor(venue, bill.partyId)), partyId: bill.partyId };
    const soupBill = await inTx(venue, (tx) =>
      moveDishes(tx, venue.cfg, bill.tabId, null, [soup.id], command),
    );
    // The Burger 12.00 less its 6.67 of the 10.00.
    expect(String(await total(bill.tabId))).toBe("5.33");
    return { bill, soupBill: { tabId: soupBill.billId, partyId: bill.partyId } };
  }

  const total = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

  const amountsHeldOn = (billId: string) =>
    inTx(venue, (tx) => discountRowsHeldOn(tx, billId)).then((rows) =>
      rows.map(({ amount }) => amount),
    );

  it("gives a cancelled bill's share of 10.00 off back to the bill still holding the 10.00", async () => {
    const { bill, soupBill } = await tenEurosOffAndTheSoupMoved();

    const answer = await post(soupBill, await requestFor(soupBill));
    expect(answer).toEqual({ status: 200, body: { state: "open", departures: [] } });

    expect(await statusOf(venue, soupBill.tabId)).toBe("abandoned");
    expect(String(await total(bill.tabId))).toBe("2.00");
  });

  it.each([false, true])(
    "gives nothing back into a bill cancelled and waiting for its money to go back, a refund of it pending: %s",
    async (refundPending) => {
      const { bill, soupBill } = await tenEurosOffAndTheSoupMoved();
      await payCash(bill, "5.00");
      expect(await post(bill, await requestFor(bill))).toEqual({
        status: 200,
        body: { state: "open", departures: [] },
      });
      expect(await statusOf(venue, bill.tabId)).toBe("open");
      if (refundPending) {
        const [payment] = await paymentsOf(venue, bill.tabId);
        await inTx(venue, (tx) =>
          tx.insert(refunds).values({
            billPaymentId: payment!.id,
            ...billRefundFields(tx, venue.cfg.nodeId, payment!.id),
            submissionId: crypto.randomUUID(),
            fingerprint: "f",
            appliedAmount: 500,
            reason: "r",
            authorizedBy: venue.operator.personId,
            requestedBy: venue.operator.personId,
            source: venue.cfg.origin.source,
            deviceId: venue.cfg.origin.deviceId,
            state: "pending",
          }),
        );
      }
      const revision = (await billRow(venue, bill.tabId)).revision;

      const answer = await post(soupBill, await requestFor(soupBill));

      expect(answer).toEqual({ status: 200, body: { state: "open", departures: [] } });
      expect(await statusOf(venue, soupBill.tabId)).toBe("abandoned");
      expect(await amountsHeldOn(bill.tabId)).toEqual([667]);
      expect((await billRow(venue, bill.tabId)).revision).toBe(revision);
    },
  );
});
