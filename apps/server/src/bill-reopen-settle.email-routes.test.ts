import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { devices, printJobs, receiptReprints, taxpayer, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { settleFromProviderRow } from "./bill-payments-loop.js";
import { readClosingCorrection } from "./refund-receipt-way.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { mountPaymentsApi } from "./payments-api.js";
import {
  capturedPendingPayment,
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  type Answer,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelItemsRequest, cancelReasonId } from "./testing/cancel-line.js";
import { changeThenPress, pressClose } from "./testing/exactly-paid-fixture.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { sessionHolding } from "./testing/session-holding.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { billRevisionOf, dishesOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { addPrintAgent, printNextJob, receiptPrinter } from "./testing/venue-printing.js";
import "./errors.js";

// Spec §2.3: the corrected receipt is emailed where the last one was emailed and not printed,
// whichever path closes the reopened bill. Each path must pass on whether this box can email.
let v: ReopenedSettleVenue;
let dashboard: { app: Hono; cookie: string };

const invoiceEmailAvailable = () => Promise.resolve(true);

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
    await inTx(v.venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" }),
    );
    const app = new Hono();
    mountPaymentsApi(
      app,
      {
        isPrimary: () => true,
        admission: testTradingAdmission(),
        db,
        backend: v.venue.backend,
        clock: v.venue.clock,
        cfg: v.venue.cfg,
        ring: loadKeyRing({
          WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
          WAITRON_CREDENTIALS_KEY_VERSION: "1",
        }),
        environment: "preproduction",
        pool: v.venue.pool,
        providers: [],
        invoiceEmailAvailable,
      },
      () => {},
    );
    dashboard = { app, ...(await sessionHolding(db, ["hardware.manage", "sale.refund"])) };
  },
});

const venue = () => v.venue;
const { pay, refund, settledCardBill, discountDish, reopenedWithDiscount, tenderRefundsOf } =
  settledBillSteps(venue);
const { ok, sendDish, ownSale, correctivesOf, reopeningsOf, printersOf, emailedTo, email } =
  reopenedSettleSteps(() => v);

type Bill = Awaited<ReturnType<typeof settledCardBill>>;

const till = () => venue().appWith({ invoiceEmailAvailable });

const dish = async (billId: string, name: string) =>
  (await dishesOf(venue(), billId)).find((row) => row.name === name)!;

/** Removes every charge through Finish with the same submission on replay. */
async function finishOf({ tabId, partyId }: Pick<Bill, "tabId" | "partyId">) {
  const dishes = await dishesOf(venue(), tabId);
  const expectedBillRevision = await billRevisionOf(venue(), tabId);
  const body = await inTx(venue(), async (tx) => {
    const reasonId = await cancelReasonId(tx);
    const cancellations = [];
    for (const { id } of dishes)
      cancellations.push({
        lineId: id,
        quantity: "1.000",
        expectedBillRevision,
        expectedContext: await readCancellationContext(tx, partyId, id),
        preparationStarted: false,
        removeCharge: true,
        reasonId,
      });
    return { expectedEdits: [await readBillEditState(tx, tabId)], cancellations };
  });
  const expectedPartyRevision = await partyRevisionOf(venue(), tabId);
  const request = { ...body, expectedPartyRevision, submissionId: randomUUID() };
  return () => send(till(), venue().cookie, "POST", `/api/parties/${partyId}/finish`, request);
}

/** Each way the reopened bill closes, through the path that settles it: a change by staff, then the
 * button. */
const PRESSES: [string, (bill: Bill) => Promise<Answer>][] = [
  [
    "cancelling a dish",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId, v.patatas);
      const { lineNo } = await dish(tabId, "Croquettes");
      return changeThenPress({ ...venue(), app: till() }, tabId, () =>
        cancelItemHttp(venue().db, till(), venue().cookie, tabId, lineNo),
      );
    },
  ],
  [
    "cancelling several dishes",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId, v.patatas);
      const { path, body } = await cancelItemsRequest(
        venue().db,
        tabId,
        [(await dish(tabId, "Croquettes")).id],
        { reasonId: await inTx(venue(), cancelReasonId) },
      );
      return changeThenPress({ ...venue(), app: till() }, tabId, () =>
        send(till(), venue().cookie, "POST", path, body),
      );
    },
  ],
  [
    "resolving a stuck card payment on the dashboard",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId);
      const id = await capturedPendingPayment(venue(), tabId, 650);
      const path = `/management-api/payments/bill-payments/${id}/resolve`;
      return send(dashboard.app, dashboard.cookie, "POST", path, {});
    },
  ],
  [
    "pressing Close after resolving a stuck card refund on the dashboard",
    async ({ tabId, cardId }) => {
      ok(await discountDish(tabId, "Octopus", "9.50"));
      venue().card.scriptNextRefund({
        made: "completed",
        answer: { kind: "uncertain", reason: "timeout" },
      });
      ok(await refund(tabId, cardId, "9.50", { overpaid: true, submissionId: randomUUID() }));
      const [pending] = tenderRefundsOf(tabId);
      const path = `/management-api/payments/tender-refunds/${pending!.id}/resolve`;
      return changeThenPress({ ...venue(), app: till() }, tabId, () =>
        send(dashboard.app, dashboard.cookie, "POST", path, {}),
      );
    },
  ],
  [
    "the pass that completes card payments",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId);
      const id = await capturedPendingPayment(venue(), tabId, 650);
      await withTransaction(venue().db, (tx) =>
        settleFromProviderRow(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue().db,
            backend: venue().backend,
            clock: venue().clock,
            cfg: venue().cfg,
            invoiceEmailAvailable,
          },
          id,
          new Date(),
        ),
      );
      return { status: 200, json: {} };
    },
  ],
];

describe("a reopened bill whose last receipt was emailed", () => {
  it.each(PRESSES)("is closed by %s with its corrected receipt emailed", async (_name, press) => {
    const bill = await settledCardBill();
    const saleId = await ownSale(bill.tabId);
    await email(saleId, "guest@example.test");
    ok(await reopenInPlace(venue(), bill.tabId));

    ok(await press(bill));

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(bill.tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(printersOf(corrective!.id)).toEqual([]);
  });
});

const closeAtTill = (id: string) => pressClose({ ...venue(), app: till() }, venue().cookie, id);

describe("a paid bill whose receipt was emailed", () => {
  it("has the corrected receipt after cancelling and then refunding emailed at a till with no printer", async () => {
    const bill = await settledCardBill();
    const saleId = await ownSale(bill.tabId);
    await email(saleId, "guest@example.test");
    await takeTheTillsPrinter(venue());

    const finish = await finishOf(bill);
    const finished = await finish();

    ok(finished);
    expect(finished.json).toEqual({ state: "open", changedBillIds: [bill.tabId] });
    expect(correctivesOf(saleId)).toEqual([]);
    ok(
      await refund(bill.tabId, bill.cardId, "30.00", {
        overpaid: true,
        app: till(),
        submissionId: randomUUID(),
      }),
    );
    ok(await closeAtTill(bill.tabId));
    const corrections = correctivesOf(saleId);
    expect(corrections).toHaveLength(1);
    const [corrective] = corrections;
    expect(await reopeningsOf(bill.tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(await alertsOf(venue(), corrective!.id)).toEqual([]);
  });
});

describe("Refund after cancellation in Finish table", () => {
  it.each([
    ["a receipt listed with no printer", false, false, { fullInvoice: false }],
    ["a full invoice listed with no printer", true, false, { fullInvoice: true }],
    ["a printed receipt", false, true, undefined],
  ])(
    "Close names %s, and the refund sent again names nothing",
    async (_what, full, prints, listed) => {
      const bill = await seatedWith(venue(), "Octopus", "Croquettes");
      if (full) await chooseFullInvoice(venue(), bill.tabId);
      const paid = await pay(bill.tabId, "cash", "30.00");
      const saleId = await ownSale(bill.tabId);
      if (!prints) await takeTheTillsPrinter(venue());
      const finish = await finishOf(bill);

      const answer = await finish();

      ok(answer);
      expect(answer.json).toEqual({ state: "open", changedBillIds: [bill.tabId] });
      expect(correctivesOf(saleId)).toEqual([]);
      const extra = { overpaid: true as const, app: till(), submissionId: randomUUID() };
      const press = () => refund(bill.tabId, paid, "30.00", extra);
      const returned = await press();
      ok(returned);
      expect(returned.json.receipt).toBeUndefined();
      const closed = await closeAtTill(bill.tabId);
      ok(closed);
      const [corrective] = correctivesOf(saleId);
      const receipt = listed ? { way: "listed", saleId: corrective!.id } : { way: "printed" };
      expect(closed.json.correction).toMatchObject(receipt);
      expect(await inTx(venue(), (tx) => readClosingCorrection(tx, bill.tabId))).toMatchObject({
        fullInvoice: full,
        saleId: corrective!.id,
        way: receipt.way,
      });
      expect(printersOf(corrective!.id)).toEqual(prints ? [{ printerId: v.printer1 }] : []);
      expect(await alertsOf(venue(), corrective!.id)).toEqual(prints ? [] : ["failed"]);
      if (!prints) await email(corrective!.id, "guest@example.test");
      expect(await finish()).toEqual(answer);
      const again = await press();
      ok(again);
      expect(again.json.receipt).toBeUndefined();
      expect(correctivesOf(saleId)).toHaveLength(1);
    },
  );

  /** The correction closing bill `tabId` after a refund only listed, on a till then given a printer;
   * `reprint` prints what Print again queued. */
  async function listedCorrection(full = false, discounted = false) {
    const bill = await seatedWith(venue(), "Octopus", "Croquettes");
    if (full) await chooseFullInvoice(venue(), bill.tabId);
    const paid = await pay(bill.tabId, "cash", "30.00");
    const own = await ownSale(bill.tabId);
    if (discounted) await reopenedWithDiscount(bill.tabId);
    else {
      const finish = await finishOf(bill);
      ok(await finish());
    }
    await takeTheTillsPrinter(venue());
    const extra = { overpaid: true as const, app: till(), submissionId: randomUUID() };
    ok(await refund(bill.tabId, paid, discounted ? "9.50" : "30.00", extra));
    const first = (await closeAtTill(bill.tabId)).json.correction;
    const { id: saleId } = correctivesOf(own)[0]!;
    expect(first).toMatchObject({ way: "listed", saleId });
    const { id: receiptPrinterId } = await receiptPrinter(venue());
    const { db, deviceId, cookie } = venue();
    await db.update(devices).set({ receiptPrinterId }).where(eq(devices.id, deviceId));
    const reprint = async () => {
      ok(await send(till(), cookie, "POST", `/api/transactions/${saleId}/reprint`, {}));
      const id = await printNextJob(venue(), await addPrintAgent(venue()), receiptPrinterId);
      const [job] = await db.select().from(printJobs).where(eq(printJobs.id, id));
      const audits = await db.$count(receiptReprints, eq(receiptReprints.printJobId, id));
      const marked = decodeTicket(job!.payload).includes("DUPLICADO");
      return { saleId: job!.saleId, copy: job!.receiptCopy, marked, audits };
    };
    return { tabId: bill.tabId, saleId, reprint };
  }
  const paper = (saleId: string, copy: boolean) => ({ saleId, copy, marked: copy, audits: +copy });

  it.each([false, true])(
    "prints a correction only listed as the original, then as copies (full invoice: %s)",
    async (full) => {
      for (const discounted of [false, true]) {
        const { tabId, saleId, reprint } = await listedCorrection(full, discounted);
        expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
        expect(await reprint()).toEqual(paper(saleId, false));
        expect(await alertsOf(venue(), saleId)).toEqual([]);
        expect(await inTx(venue(), (tx) => readClosingCorrection(tx, tabId))).toMatchObject({
          way: "listed",
          saleId,
        });
        expect(await reprint()).toEqual(paper(saleId, true));
      }
    },
  );

  const copy = { receiptCopy: true, status: "done", payload: Buffer.from("copy") } as const;
  const copyPrinted = (saleId: string) =>
    inTx(venue(), (tx) => tx.insert(printJobs).values({ ...copy, saleId, printerId: v.printer1 }));
  it.each([
    ["a copy has printed", copyPrinted],
    ["an email is on its way", (saleId: string) => email(saleId, "guest@example.test")],
  ])("prints a correction it only listed as a copy once %s", async (_, before) => {
    const { saleId, reprint } = await listedCorrection();
    await before(saleId);
    expect(await reprint()).toEqual(paper(saleId, true));
  });
});
