import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { computeAdjustmentReport, listAdjustmentEntries } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertAttempting } from "@waitron/payments";
import { resolveVenueClock } from "@waitron/reporting";
import { centsToDecimal, workingOrderId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import {
  fiscalRecordCount,
  partyRevisionOf,
  send,
  strandedPending,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
} from "./testing/corrected-bills.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import { commandFor, inTx } from "./testing/party-venue.js";
import { discountSpecLine, specLineId } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";

// A payment that settles a reopened bill closes it, so what the close would refuse is refused
// before any money moves.
let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);
const venue = () => corrected.venue;
const post = (path: string, body: object) =>
  send(corrected.app, corrected.cookie, "POST", `/api/working-orders/${path}`, body);
const editOf = ({ tabId }: Bill) => inTx(venue(), (tx) => readBillEditState(tx, tabId));

const HOW = {
  cash: (amount: string) => ({ method: "cash", tendered: amount }),
  "a hand-keyed card": () => ({ method: "card", entry: "manual" }),
  "the card reader": () => ({ method: "card", entry: "reader" }),
} as const;
type How = keyof typeof HOW;
const WAYS = Object.keys(HOW) as How[];

const pay = async (bill: Bill, amount: string, how: How, more: object = {}) =>
  post(`${bill.tabId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    applied: amount,
    tip: "0.00",
    expectedEdit: await editOf(bill),
    ...HOW[how](amount),
    ...more,
  });
const preview = async (bill: Bill, amount: string, how: How) =>
  post(`${bill.tabId}/payments/preview`, {
    kind: "contribution",
    amount,
    expectedEdit: await editOf(bill),
    ...HOW[how](amount),
  });

async function cancel(bill: Bill, dish: string) {
  const id = await specLineId(corrected.spec, bill.tabId, dish);
  const [line] = venue().db.all<{ lineNo: number }>(
    sql`select line_no as lineNo from working_order_lines where id = ${id}`,
  );
  const reasonId = await inTx(venue(), cancelReasonId);
  const { db } = venue();
  seedUnserved(venue(), bill.tabId, line!.lineNo);
  const answer = await cancelItemHttp(
    db,
    corrected.app,
    corrected.cookie,
    bill.tabId,
    line!.lineNo,
    undefined,
    { reasonId, preparationStarted: false },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

const print = async ({ tabId }: Bill) =>
  post(`${tabId}/close-reopened`, {
    how: "print",
    expectedRevision: await inTx(venue(), (tx) => readOrderRevision(tx, tabId)),
  });

/** What the bill's receipt and its corrections filed together. */
function filed({ tabId }: Bill): string {
  const [{ total }] = venue().db.all<{ total: number }>(
    sql`select sum(s.total) as total from sales own join sales s
      on s.id = own.id or s.corrects_sale_id = own.id where own.working_order_id = ${tabId}`,
  );
  return (total / 100).toFixed(2);
}

const owes = async ({ tabId }: Bill) =>
  (await inTx(venue(), (tx) => readBillBalance(tx, tabId, { now: null }))).outstanding;

/** Everything a payment writes. */
const written = () => ({
  records: fiscalRecordCount(venue()),
  rows: venue().db.all(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from bill_payments) as payments,
    (select count(*) from payments) as cards,
    (select count(*) from tenders) as tenders,
    (select count(*) from print_jobs) as prints,
    (select count(*) from working_orders) as bills`),
});

/** A Soup, a Ham and a Water, 10% off the Daily menu the first two make, 17.30 paid; reopened, the
 * Ham cancelled and two Paellas added: 48.00, owing 30.70. */
async function menuGone() {
  const bill = await steps.bill([
    { name: "Soup", quantity: "1" },
    { name: "Ham", quantity: "1" },
    { name: "Water", quantity: "1" },
  ]);
  const menu = await specLineId(corrected.spec, bill.tabId, "Daily menu");
  await discountSpecLine(corrected.spec, bill.tabId, menu, 1000);
  expect(await steps.payRest(bill)).toBe("17.30");
  await steps.reopen(bill);
  await cancel(bill, "Ham");
  await steps.order(bill, [{ name: "Paella", quantity: "2" }]);
  expect(await owes(bill)).toBe("30.70");
  return bill;
}

/** A Soup and a Water, 8.00 paid and 0.50 of it given back on the Soup; reopened. */
async function goodwillOnSoup() {
  const bill = await steps.bill([
    { name: "Soup", quantity: "1" },
    { name: "Water", quantity: "1" },
  ]);
  await steps.payRest(bill);
  const [sale] = venue().db.all<{ id: string }>(
    sql`select id from sales where working_order_id = ${bill.tabId}`,
  );
  const soup = (await steps.dishesToGiveBack(sale!.id)).find(({ left }) => left === "6.00")!;
  await steps.giveBack(sale!.id, "0.50", soup.id);
  await steps.reopen(bill);
  return bill;
}

/** {@link goodwillOnSoup}, a Ham added: the Soup, in the Daily menu now, is charged 0.00, less than
 * the 0.50 given back on it. The bill is 19.00 and owes 11.00. The Ham is placed below the till's
 * send route, which refuses it on this bill. */
async function goodwillInMenu() {
  const bill = await goodwillOnSoup();
  await steps.order(bill, [{ name: "Ham", quantity: "1" }]);
  expect(await owes(bill)).toBe("11.00");
  return bill;
}

const REFUSED = [
  ["a discount on a set menu that is gone", menuGone, "30.70", "adjustment.no_longer_applies"],
  ["a dish charged less than its goodwill", goodwillInMenu, "11.00", "bill.dish_holds_goodwill"],
] as const;

describe.each(REFUSED)(
  "settling a reopened bill that cannot close for %s",
  (_, make, owed, code) => {
    it.each(WAYS)("is refused by %s, previewed or paid, before any money moves", async (how) => {
      const bill = await make();
      const before = written();
      const refusal = { status: 409, json: { code, params: { workingOrderId: bill.tabId } } };

      expect(await preview(bill, owed, how)).toMatchObject(refusal);
      expect(await pay(bill, owed, how)).toMatchObject(refusal);

      expect(written()).toEqual(before);
      expect(await owes(bill)).toBe(owed);
      expect(steps.stateOf(bill)).toEqual({ settled: false, reopened: true });
    });

    it("is refused for the rest after a part payment, which is taken", async () => {
      const bill = await make();
      expect(await pay(bill, "5.00", "cash")).toMatchObject({ status: 200 });
      const rest = (Number(owed) - 5).toFixed(2);
      const before = written();

      expect(await pay(bill, rest, "cash")).toMatchObject({ status: 409, json: { code } });

      expect(written()).toEqual(before);
    });

    it("is refused for the rest while a card reader holds a part of it", async () => {
      const bill = await make();
      const waiting = await pay(bill, "5.00", "the card reader", {
        simulationOutcome: "attempting",
      });
      expect(waiting).toMatchObject({ status: 200, json: { outcome: "timeout" } });
      const rest = (Number(owed) - 5).toFixed(2);

      expect(await pay(bill, rest, "cash")).toMatchObject({ status: 409, json: { code } });
    });
  },
);

it("refuses the whole rest in cash for a discounted dish's goodwill after staff replace a silent card", async () => {
  const bill = await goodwillInMenu();
  const water = await specLineId(corrected.spec, bill.tabId, "Water");
  await discountSpecLine(corrected.spec, bill.tabId, water, 5000);
  expect(await owes(bill)).toBe("10.00");
  const { cfg, operator } = venue();
  const card = await strandedPending(
    { ...venue(), operatorId: operator.personId } as unknown as BillVenue,
    bill.tabId,
    400,
    0,
    { deviceId: cfg.origin.deviceId },
  );
  await inTx(venue(), (tx) =>
    insertAttempting(tx, {
      provider: "sumup",
      readerDispatchedAt: new Date(venue().clock.now().instant.getTime() - 200_000),
      billPaymentId: card,
      origin: cfg.origin,
      nodeId: cfg.nodeId,
      workingOrderId: workingOrderId(bill.tabId),
      amount: centsToDecimal(400),
      paymentRef: randomUUID(),
    }),
  );
  const [{ submissionId }] = venue().db.all<{ submissionId: string }>(
    sql`select submission_id as submissionId from bill_payments where id = ${card}`,
  );
  expect(await post(`${bill.tabId}/payments/${submissionId}/replace`, {})).toMatchObject({
    status: 200,
    json: { outcome: "replace" },
  });
  expect(await owes(bill)).toBe("10.00");
  const before = written();

  expect(await pay(bill, "10.00", "cash")).toMatchObject({
    status: 409,
    json: { code: "bill.dish_holds_goodwill", params: { workingOrderId: bill.tabId } },
  });

  expect(written()).toEqual(before);
  expect(await owes(bill)).toBe("10.00");
  expect(steps.stateOf(bill)).toEqual({ settled: false, reopened: true });
});

describe("the way out of a refused payment", () => {
  it("removes the discount, then pays 30.70 and files 48.00", async () => {
    const bill = await menuGone();
    expect((await pay(bill, "30.70", "cash")).status).toBe(409);

    await steps.removeDiscounts(bill);
    expect(await pay(bill, "30.70", "cash")).toMatchObject({ status: 200 });

    expect(filed(bill)).toBe("48.00");
    expect(steps.stateOf(bill)).toEqual({ settled: true, reopened: false });
  });

  it("removes the discount, then prints and files 48.00", async () => {
    const bill = await menuGone();
    expect(await print(bill)).toMatchObject({ status: 409 });

    await steps.removeDiscounts(bill);
    expect(await print(bill)).toMatchObject({ status: 200 });

    expect(filed(bill)).toBe("48.00");
    expect(await owes(bill)).toBe("30.70");
  });

  it("cancels the Ham, after which the button closes the bill with 7.50 filed", async () => {
    const bill = await goodwillInMenu();
    expect((await pay(bill, "11.00", "cash")).status).toBe(409);

    const { app, cookie } = corrected;
    await changeThenPress({ db: venue().db, app, cookie }, bill.tabId, () => cancel(bill, "Ham"));

    expect(filed(bill)).toBe("7.50");
    expect(await owes(bill)).toBe("0.00");
    expect(steps.stateOf(bill)).toEqual({ settled: true, reopened: false });
  });
});

describe("a payment that settles a reopened bill that can close", () => {
  it.each(WAYS)("takes a Water added beside a goodwill by %s", async (how) => {
    const bill = await goodwillOnSoup();
    await steps.order(bill, [{ name: "Water", quantity: "1" }]);

    expect(await preview(bill, "2.00", how)).toMatchObject({ status: 200 });
    expect(await pay(bill, "2.00", how)).toMatchObject({ status: 200 });

    expect(filed(bill)).toBe("9.50");
    expect(steps.stateOf(bill)).toEqual({ settled: true, reopened: false });
  });

  it.each(WAYS)("takes two Paellas added beside a discounted set menu by %s", async (how) => {
    const bill = await steps.bill([
      { name: "Soup", quantity: "1" },
      { name: "Ham", quantity: "1" },
    ]);
    const menu = await specLineId(corrected.spec, bill.tabId, "Daily menu");
    await discountSpecLine(corrected.spec, bill.tabId, menu, 1000);
    await steps.payRest(bill);
    await steps.reopen(bill);
    await steps.order(bill, [{ name: "Paella", quantity: "2" }]);

    expect(await preview(bill, "40.00", how)).toMatchObject({ status: 200 });
    expect(await pay(bill, "40.00", how)).toMatchObject({ status: 200 });

    expect(filed(bill)).toBe("55.30");
    expect(steps.stateOf(bill)).toEqual({ settled: true, reopened: false });
  });
});

// The items' new bill closes the reopened one before it (`refuseSourcesNotClosing`).
describe("Pay for items on a reopened bill that cannot close", () => {
  it.each(REFUSED)("is refused for %s, before any money moves", async (_, make, _owed, code) => {
    const bill = await make();
    if (code === "bill.dish_holds_goodwill")
      await steps.order(bill, [{ name: "Paella", quantity: "2" }]);
    const lineId = await specLineId(corrected.spec, bill.tabId, "Paella");
    const picks = [{ lineId, quantity: "1" }];
    const before = written();
    for (const how of WAYS) {
      // This route takes a card with no `entry` as hand-keyed.
      const { entry, ...way } = { entry: undefined, ...HOW[how]("20.00") };
      const body = { picks, ...way, ...(entry === "reader" ? { entry } : {}) };
      const asked = await post(`${bill.tabId}/item-payments/preview`, body);
      expect(asked, how).toMatchObject({ status: 409, json: { code } });
      const paid = await post(`${bill.tabId}/item-payments`, {
        ...body,
        submissionId: randomUUID(),
        partyId: bill.partyId,
        expectedPartyRevision: await partyRevisionOf(venue() as unknown as BillVenue, bill.tabId),
        expectedEdits: [await editOf(bill)],
        applied: "20.00",
        tip: "0.00",
      });
      expect(paid, how).toMatchObject({ status: 409, json: { code } });
    }
    expect(written()).toEqual(before);
  });
});

describe("a card captured on another bill closes the reopened one its Water came from", () => {
  /** The Adjustments report's sum, in cents, and its lines, oldest first. */
  const report = () =>
    inTx(venue(), async (tx) => {
      const year = venue().clock.now().instant.getFullYear();
      const range = {
        ...(await resolveVenueClock(tx, venue().cfg.nodeId)),
        fromBusinessDay: `${year - 1}-01-01`,
        toBusinessDay: `${year + 1}-12-31`,
      };
      const { reduction } = (await computeAdjustmentReport(tx, range)).overall;
      const { entries } = await listAdjustmentEntries(tx, range);
      return { cents: Math.round(Number(reduction) * 100), listed: entries.length };
    });

  it("reports only the 11.00 cancelled while the card was collected, not the discount its menu took with it", async () => {
    const before = await report();
    const bill = await steps.bill([
      { name: "Soup", quantity: "1" },
      { name: "Ham", quantity: "1" },
      { name: "Water", quantity: "1" },
    ]);
    const menu = await specLineId(corrected.spec, bill.tabId, "Daily menu");
    await discountSpecLine(corrected.spec, bill.tabId, menu, 1000);
    expect(await steps.payRest(bill)).toBe("17.30");
    await steps.reopen(bill);
    const water = await specLineId(corrected.spec, bill.tabId, "Water");
    const command = await commandFor(venue(), bill.partyId);
    const { billId } = await inTx(venue(), (tx) =>
      moveDishes(tx, venue().cfg, bill.tabId, null, [water], command),
    );
    const other = { ...bill, tabId: billId };
    const collect = corrected.card.collect.bind(corrected.card);
    vi.spyOn(corrected.card, "collect").mockImplementationOnce(async (params) => {
      await cancel(bill, "Ham");
      return collect(params);
    });

    expect(await pay(other, "2.00", "the card reader")).toMatchObject({
      status: 200,
      json: { outcome: "received" },
    });

    expect(steps.stateOf(bill)).toEqual({ settled: true, reopened: false });
    expect(filed(bill)).toBe("6.00");
    const after = await report();
    expect({ cents: after.cents - before.cents, listed: after.listed - before.listed }).toEqual({
      cents: 1100,
      listed: 1,
    });
    await steps.reopen(bill);
    expect(await owes(bill)).toBe("-11.30");
    expect(await report()).toEqual(after);
  });
});
