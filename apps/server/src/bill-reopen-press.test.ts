import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { floorZones, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { placeTableOrder } from "./guest-send.js";
import { openVisit, tableCodes } from "./guest-visit.js";
import { VENUE_SERVICE } from "./modules.js";
import { startClockState } from "./start-clock-check.js";
import { gateSeatOnStartClock, startClockGateHolds } from "./start-clock-gate.js";
import {
  fiscalRecordCount,
  inTx,
  seatedWith,
  send,
  statusOf,
  strandedPending,
  takeContribution,
  withTablePayFirst,
  type Answer,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  lastSaleRowid,
  printed,
  reopenInPlace,
  revisionOf,
  salesSince,
} from "./testing/split-after-print-fixture.js";
import { observedTableActionBody } from "./testing/table-action-fixture.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

// The 0.00 payment a first bill's button sends closes a reopened bill too.
const DAY = 86_400_000;
const KNOWN = "known@example.test";
const CHOSEN = "chosen@example.test";
const TO_CHOSEN = { medium: "email", recipient: CHOSEN };
const AMOUNT = {
  status: 400,
  json: { code: "management.request_invalid", params: { field: "amount" } },
};

let v: ReopenedSettleVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
    await inTx(v.venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street" }));
  },
});
afterEach(() => void vi.useRealTimers());

const venue = () => v.venue;
const { refund, settledCardBill, discountDish, reopenedWithDiscount } = settledBillSteps(venue);
const {
  ok,
  draft,
  submit,
  sendDish,
  ownSale,
  correctivesOf,
  reopeningsOf,
  printersOf,
  emailedTo,
  email,
} = reopenedSettleSteps(() => v);

const emailing = () => venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

/** Presses the button on the bill. */
const press = (billId: string, fields: Record<string, unknown> = {}, app = venue().app) =>
  pressClose({ db: venue().db, app }, venue().cookie, billId, fields);

type Bill = { partyId: string; tabId: string; tableId: string };

/** A 30.00 bill paid, 9.50 of it given back, reopened and 9.50 taken off: a correction of -9.50 is
 * due and nothing is owed. */
async function exactlyPaid(fullInvoice = false): Promise<Bill> {
  const party = await seatedWith(venue(), "Octopus", "Croquettes");
  if (fullInvoice) await chooseFullInvoice(venue(), party.tabId);
  const paymentId = await takeContribution(venue(), party.tabId, "30.00");
  ok(await refund(party.tabId, paymentId, "9.50"));
  ok(await reopenInPlace(venue(), party.tabId));
  expect(await filedBy(async () => ok(await discountDish(party.tabId, "Octopus", "9.50")))).toEqual(
    [],
  );
  expect(await reopeningsOf(party.tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  return party;
}

/** Cancels both dishes of the reopened bill, which stays open. */
async function emptied<B extends { tabId: string }>(bill: B): Promise<B> {
  ok(await reopenInPlace(venue(), bill.tabId));
  seedUnserved(venue(), bill.tabId);
  for (const lineNo of [1, 2])
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, bill.tabId, lineNo, undefined, {
        reasonId: await inTx(venue(), cancelReasonId),
        approver: { personId: venue().adminId, pin: "1234" },
      }),
    );
  return bill;
}

const unpaid = async () => printed(venue(), await seatedWith(venue(), "Octopus", "Croquettes"));

/** The totals, in cents, of the sales filed by `work`, each with its fiscal record. */
async function filedBy(work: () => Promise<unknown>): Promise<number[]> {
  const [sale, records] = [lastSaleRowid(venue()), fiscalRecordCount(venue())];
  await work();
  const totals = salesSince(venue(), sale).map(([, , total]) => total);
  expect(fiscalRecordCount(venue())).toBe(records + totals.length);
  return totals;
}

/** Presses, expecting `refusal`, nothing filed and the bill still reopened. */
async function refused(billId: string, refusal: object, app = venue().app) {
  expect(
    await filedBy(async () => expect(await press(billId, {}, app)).toMatchObject(refusal)),
  ).toEqual([]);
  expect(await statusOf(venue(), billId)).toBe("open");
  expect(await reopeningsOf(billId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
}

const correctionIn = (answer: Answer) => {
  ok(answer);
  return answer.json.correction;
};

describe("the button on a reopened bill that owes nothing", () => {
  it.each([
    { what: "prints a receipt's", way: "printed" },
    { what: "prints a full invoice's", way: "printed", full: true },
    { what: "emails a receipt's to the address chosen", receipt: TO_CHOSEN, way: "emailed" },
    { what: "emails a full invoice's", receipt: TO_CHOSEN, full: true, way: "emailed" },
    { what: "says it printed an email it cannot send", receipt: TO_CHOSEN, way: "printed", no: 1 },
    { what: "says it only listed it, with no printer", way: "listed" },
  ])("files one correction and $what", async ({ way, full = false, receipt, no }) => {
    const { tabId } = await exactlyPaid(full);
    if (way === "listed") await takeTheTillsPrinter(venue());
    let answer!: Answer;

    const filed = await filedBy(
      async () => (answer = await press(tabId, { receipt }, no ? venue().app : emailing())),
    );

    const [correction, ...more] = correctivesOf(await ownSale(tabId));
    expect(correctionIn(answer)).toEqual({
      saleId: correction!.id,
      fullInvoice: full,
      way,
      ...(way === "emailed" && { recipient: CHOSEN }),
    });
    expect(filed).toEqual([-950]);
    expect(more).toEqual([]);
    expect(filedInvoiceOf(venue().db, correction!.id)).toMatchObject({ total: "20.50" });
    expect(answer.json).toMatchObject({ outcome: "settled", balance: { status: "settled" } });
    expect(await emailedTo(correction!.id)).toEqual(
      way === "emailed" ? [{ recipient: CHOSEN }] : [],
    );
    expect(printersOf(correction!.id)).toEqual(
      way === "printed" ? [{ printerId: v.printer1 }] : [],
    );
    expect(await alertsOf(venue(), correction!.id)).toEqual(way === "listed" ? ["failed"] : []);
  });

  it("sends it as the last receipt went when no way is chosen, naming the address only to a till that may see it", async () => {
    const { tabId } = await exactlyPaid();
    await email(await ownSale(tabId), KNOWN);

    expect(correctionIn(await press(tabId, {}, emailing()))).toMatchObject({
      way: "emailed",
      recipient: KNOWN,
    });

    const read = (cookie: string) =>
      send(venue().app, cookie, "GET", `/api/working-orders/${tabId}/reopening`);
    expect(await read(venue().cookie)).toMatchObject({
      status: 200,
      json: { correction: { way: "emailed", recipient: KNOWN } },
    });
    const was = venue().db.get<{ capabilities: string }>(
      sql`select capabilities from device_profiles where name = 'Cash till'`,
    )!;
    const set = (to: string) =>
      venue().db.run(sql`update device_profiles set capabilities = ${to} where name = 'Cash till'`);
    set('["take-orders"]');
    onTestFinished(() => void set(was.capabilities));
    const ordersOnly = await read(venue().cookieNoCard);
    expect(ordersOnly).toMatchObject({ status: 200, json: { reopened: false } });
    expect(ordersOnly.json.correction).toEqual({
      saleId: expect.any(String),
      fullInvoice: false,
      way: "emailed",
    });
    const again = await pressClose(venue(), venue().cookieNoCard, tabId);
    expect(correctionIn(again)).toEqual({
      saleId: expect.any(String),
      fullInvoice: false,
      way: "emailed",
    });
  });

  it("pressed twice, files once and emails once, also after a lost answer, and never closes a later reopening", async () => {
    const { tabId } = await exactlyPaid();
    const revision = await billRevisionOf(venue(), tabId);
    const [first, second] = [randomUUID(), randomUUID()].map((submissionId) => ({
      submissionId,
      revision,
      receipt: TO_CHOSEN,
    }));
    let answers: Answer[] = [];

    const filed = await filedBy(async () => {
      answers = await Promise.all([first, second].map((body) => press(tabId, body, emailing())));
      answers.push(await press(tabId, first, emailing()));
    });

    expect(filed).toEqual([-950]);
    const { id } = correctivesOf(await ownSale(tabId))[0]!;
    const emailed = { saleId: id, fullInvoice: false, way: "emailed", recipient: CHOSEN };
    for (const answer of answers) expect(correctionIn(answer)).toEqual(emailed);
    expect(await emailedTo(id)).toEqual([{ recipient: CHOSEN }]);
    expect(printersOf(id)).toEqual([]);

    ok(await reopenInPlace(venue(), tabId));
    const late = { status: 409, json: { code: "working_order.out_of_date" } };
    expect(await press(tabId, first, emailing())).toMatchObject(late);
    expect(await statusOf(venue(), tabId)).toBe("open");
    ok(await press(tabId, { ...first, revision: await billRevisionOf(venue(), tabId) }));
  });

  it("dates the correction of a bill reopened yesterday the day of the press", async () => {
    vi.setSystemTime(new Date(Date.now() - DAY));
    const { tabId } = await exactlyPaid();
    vi.useRealTimers();

    expect(await filedBy(async () => ok(await press(tabId)))).toEqual([-950]);

    const [correction] = correctivesOf(await ownSale(tabId));
    const [first, last] = [await ownSale(tabId), correction!.id].map(
      (id) => filedInvoiceOf(venue().db, id).issuedOn,
    );
    const day = (at: number) => {
      const isoDay = new Date(at).toLocaleDateString("sv", { timeZone: "Europe/Madrid" });
      return isoDay.split("-").reverse().join("-");
    };
    expect([first, last]).toEqual([day(Date.now() - DAY), day(Date.now())]);
  });

  it("files nothing for a bill with no changes, which the till is told apart from a changed one", async () => {
    const options = async (billId: string) => {
      const url = `/api/invoice-delivery-options?orderId=${billId}`;
      const { json } = await send(venue().app, venue().cookie, "GET", url);
      const { correctionDue, nothingToCorrect } = json;
      return { correctionDue, nothingToCorrect };
    };
    const { tabId } = await settledCardBill();
    expect(await options(tabId)).toEqual({});
    ok(await reopenInPlace(venue(), tabId));
    expect(await options(tabId)).toEqual({ nothingToCorrect: true });
    expect(await options((await exactlyPaid()).tabId)).toEqual({
      correctionDue: { fullInvoice: false },
    });

    expect(
      await filedBy(async () => expect(correctionIn(await press(tabId))).toBeUndefined()),
    ).toEqual([]);

    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: "unchanged", correctiveSaleId: null }]);
  });

  it("stops the table asking for its bill", async () => {
    const { tabId, partyId } = await exactlyPaid();
    const requested = () =>
      venue().db.get(sql`select bill_requested_at as at from parties where id = ${partyId}`);
    venue().db.run(
      sql`update parties set bill_requested_at = ${new Date().toISOString()} where id = ${partyId}`,
    );

    ok(await press(tabId));

    expect(requested()).toEqual({ at: null });
  });
});

describe("a change by staff that leaves a reopened bill exactly paid", () => {
  it("leaves it open: two changes and one press file one correction", async () => {
    const { tabId, partyId } = await exactlyPaid();
    expect(
      await filedBy(async () => {
        await sendDish(partyId, tabId);
        ok(await discountDish(tabId, "Flan", "6.50"));
      }),
    ).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("open");

    expect(await filedBy(async () => ok(await press(tabId)))).toEqual([-950]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("sends a free dish with Pay and send at a table that pays first, closing and filing nothing", async () => {
    const { tabId, partyId } = await exactlyPaid();
    const offer = await inTx(venue(), async (tx) => {
      const { categoryId } = tx.get<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Flan'`,
      )!;
      const name = "Tap water";
      const dish = { categoryId, name, customerName: { es: "Table water" }, kitchenName: "WATER" };
      const { id } = await createProduct(tx, { ...dish, pricingUnit: "each", unitPrice: "0.00" });
      return (await offerProducts(tx, { zone: "tables" })).offerFor(id);
    });
    const inKitchen = () =>
      venue().db.all(sql`select l.name from ticket_items t join working_order_lines l
        on l.id = t.working_order_line_id where l.working_order_id = ${tabId} and l.name = 'Tap water'`);
    await withTablePayFirst(venue(), async () => {
      const saved = await draft(partyId, tabId, offer);
      expect(inKitchen()).toEqual([]);

      expect(
        await filedBy(async () => ok(await submit(partyId, tabId, saved, "pay-and-send"))),
      ).toEqual([]);

      expect(inKitchen()).toEqual([{ name: "Tap water" }]);
      expect(await statusOf(venue(), tabId)).toBe("open");
      expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);

      expect(await filedBy(async () => ok(await press(tabId)))).toEqual([-950]);
    });
  });

  it("keeps its table from being joined to another until the button closes it", async () => {
    const waiting = await exactlyPaid();
    const other = await seatedWith(venue(), "Croquettes");
    const join = async () => {
      const path = `/api/parties/${other.partyId}/join`;
      const body = await observedTableActionBody(venue().db, path, {
        tableId: waiting.tableId,
        expectedPartyRevision: revisionOf(venue(), other.partyId),
        otherPartyId: waiting.partyId,
        expectedOtherPartyRevision: revisionOf(venue(), waiting.partyId),
      });
      return send(venue().app, venue().cookie, "POST", path, body);
    };
    expect(await join()).toMatchObject({
      status: 409,
      json: { code: "bill.reopened", params: { workingOrderId: waiting.tabId } },
    });

    expect(await filedBy(async () => ok(await press(waiting.tabId)))).toEqual([-950]);

    ok(await join());
  });
});

describe("the button on a reopened bill it may not close", () => {
  const cardWaits = <B extends { tabId: string }>(bill: B) =>
    strandedPending(venue(), bill.tabId, 100);
  /** Gives `amount` back on the card, whose answer never comes. */
  async function refundWaits(bill: { tabId: string; cardId: string }, amount: string, all = false) {
    const more = all ? { overpaid: true as const } : {};
    venue().card.scriptNextRefund({
      made: false,
      answer: { kind: "uncertain", reason: "timeout" },
    });
    expect(await refund(bill.tabId, bill.cardId, amount, more)).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });
  }
  async function unchanged() {
    const bill = await settledCardBill();
    ok(await reopenInPlace(venue(), bill.tabId));
    return bill;
  }

  it("every dish cancelled, a card waiting: refused, nothing filed", async () => {
    const bill = await emptied(await unpaid());
    const card = await cardWaits(bill);
    await refused(bill.tabId, { status: 409, json: { code: "order.payment_in_flight" } });

    venue().db.run(
      sql`update bill_payments set state = 'failed', failed_at = created_at where id = ${card}`,
    );
    expect(await filedBy(async () => ok(await press(bill.tabId)))).toEqual([-3000]);
  });

  it.each([
    ["every dish cancelled, a refund", "30.00"],
    ["nothing changed, a refund", "10.00"],
    ["nothing changed, a card", undefined],
  ])("%s waiting: refused, nothing filed", async (_, back) => {
    const all = back === "30.00";
    const bill = await (all ? emptied(await settledCardBill()) : unchanged());
    await (back ? refundWaits(bill, back, all) : cardWaits(bill));
    const code = back ? "bill.refund_in_progress" : "order.payment_in_flight";
    await refused(bill.tabId, { status: 409, json: { code } });
  });

  it("is refused while it still owes or is overpaid", async () => {
    const owing = await unchanged();
    await sendDish(owing.partyId, owing.tabId);
    await refused(owing.tabId, AMOUNT);
    const { tabId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    await refused(tabId, AMOUNT);
  });

  it("names the dish not sent, or the time not confirmed", async () => {
    const { tabId, partyId } = await exactlyPaid();
    const holds = startClockGateHolds(
      startClockState(),
      () => true,
      () => false,
    );
    const waiting = venue().appWith({
      backend: gateSeatOnStartClock(venue().backend, holds),
      clockUnconfirmed: holds,
    });
    await refused(tabId, { status: 409, json: { code: "clock.unconfirmed" } }, waiting);
    await draft(partyId, tabId, v.flan);
    await refused(tabId, { status: 409, json: { code: "bill.unsent_dishes" } });
  });

  it("refuses a receipt choice it cannot read", async () => {
    const { tabId } = await exactlyPaid();
    const filed = await filedBy(async () => {
      for (const [receipt, field] of [
        [null, "receipt"],
        [{ medium: "a4" }, "receipt.medium"],
        [{ medium: "email", recipient: "chosen@example" }, "receipt.recipient"],
      ] as const) {
        const json = { code: "management.request_invalid", params: { field } };
        expect(await press(tabId, { receipt })).toMatchObject({ status: 400, json });
      }
    });
    expect(filed).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("open");
  });

  it("a guest's dish: owes, nothing filed, paying files one", async () => {
    const { tabId, tableId } = await exactlyPaid();
    const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
    await inTx(venue(), (tx) => tx.update(floorZones).set({ tableOrdering: "on" }));
    const code = (await inTx(venue(), (tx) => tableCodes(tx, ring, false))).get(tableId)!;
    const visit = await openVisit(venue().db, ring, code, Date.now());
    if ("error" in visit) throw new Error(visit.error);
    const { menus } = await inTx(venue(), (tx) => VENUE_SERVICE.listZoneOffers(tx, venue().zoneId));
    const guest = { db: venue().db, cfg: venue().cfg, ring, now: () => new Date() };
    const dish = { key: "a", kind: "dish", quantity: 1, variantId: null, options: [], extras: [] };
    expect(
      await placeTableOrder({ ...guest, serving: () => true }, visit.pass, {
        submissionId: randomUUID(),
        table: { bill: { billId: tabId }, party: { guests: 2, allergies: [] } },
        menuVersionId: menus[0]!.versionId,
        expectedTotal: "20.00",
        dishes: [{ ...dish, menuItemId: venue().offerFor("Octopus") }],
      }),
    ).toMatchObject({ lineIds: [expect.any(String)] });

    await refused(tabId, AMOUNT);

    expect(await filedBy(() => takeContribution(venue(), tabId, "20.00"))).toEqual([1050]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });
});
