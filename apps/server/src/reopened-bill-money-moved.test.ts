import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { recoverCardRefund } from "./tender-refund-sends.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { fiscalRecordCount, refundAsManager, send } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId, reasonIdOf } from "./testing/cancel-line.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
  type OrderedDish,
} from "./testing/corrected-bills.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import { inTx } from "./testing/party-venue.js";
import { discountSpecLine, specDeps, specLineId } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";

// Money given back or kept as a tip has moved when the bill closes, so a discount that no longer
// holds is written as it stands instead of leaving the money unfiled.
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
const revisionOf = ({ tabId }: Bill) => inTx(venue(), (tx) => readOrderRevision(tx, tabId));

type Way = "cash" | "reader";

/** Pays `amount` of the bill; the payment's id. */
async function pay(bill: Bill, amount: string, way: Way): Promise<string> {
  const paid = await post(`${bill.tabId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    applied: amount,
    tip: "0.00",
    expectedEdit: await editOf(bill),
    ...(way === "cash"
      ? { method: "cash", tendered: amount }
      : { method: "card", entry: "reader" }),
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const [payment] = venue().db.all<{ id: string }>(
    sql`select id from bill_payments where working_order_id = ${bill.tabId} order by rowid desc`,
  );
  return payment!.id;
}

async function askCancel(bill: Bill, dish: string) {
  const id = await specLineId(corrected.spec, bill.tabId, dish);
  const [line] = venue().db.all<{ lineNo: number }>(
    sql`select line_no as lineNo from working_order_lines where id = ${id}`,
  );
  const { db } = venue();
  seedUnserved(venue(), bill.tabId, line!.lineNo);
  return cancelItemHttp(db, corrected.app, corrected.cookie, bill.tabId, line!.lineNo, "1", {
    reasonId: await inTx(venue(), cancelReasonId),
    preparationStarted: false,
  });
}

async function cancel(bill: Bill, dish: string) {
  const answer = await askCancel(bill, dish);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

const close = async (bill: Bill, how: "print" | "unchanged") =>
  post(`${bill.tabId}/close-reopened`, { how, expectedRevision: await revisionOf(bill) });

const giveBack = (bill: Bill, payment: string, amount: string, drawer?: "none") =>
  refundAsManager(
    { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId },
    bill.tabId,
    payment,
    amount,
    { overpaid: true, drawer },
  );

const keepAsTip = ({ tabId }: Bill, overpaid: string) =>
  post(`${tabId}/overpaid/keep-as-tip`, { submissionId: randomUUID(), overpaid });

/** The totals of the bill's receipt and of its corrections, oldest first. */
const filed = ({ tabId }: Bill) =>
  venue()
    .db.all<{ total: number }>(
      sql`select s.total from sales own join sales s
        on s.id = own.id or s.corrects_sale_id = own.id
        where own.working_order_id = ${tabId} order by s.rowid`,
    )
    .map(({ total }) => (total / 100).toFixed(2));

const owes = async ({ tabId }: Bill) =>
  (await inTx(venue(), (tx) => readBillBalance(tx, tabId, { now: null }))).outstanding;

const CLOSED = { settled: true, reopened: false };
const REOPENED = { settled: false, reopened: true };

/** A Soup, a Ham and a Water, 10% off the Daily menu the first two make, 17.30 paid; `goodwill` of
 * it given back on the Ham in cash; reopened. */
async function dailyReopened(way: Way, goodwill?: string) {
  const bill = await steps.bill([
    { name: "Soup", quantity: "1" },
    { name: "Ham", quantity: "1" },
    { name: "Water", quantity: "1" },
  ]);
  const menu = await specLineId(corrected.spec, bill.tabId, "Daily menu");
  await discountSpecLine(corrected.spec, bill.tabId, menu, 1000);
  const payment = await pay(bill, "17.30", way);
  if (goodwill !== undefined) {
    const ham = await hamToGiveBack(bill);
    await steps.giveBack(ham.saleId, goodwill, ham.id);
  }
  await steps.reopen(bill);
  return { bill, payment };
}

/** The Ham as Give money back lists it, and the sale it is on. */
async function hamToGiveBack({ tabId }: Bill) {
  const [sale] = venue().db.all<{ id: string }>(
    sql`select id from sales where working_order_id = ${tabId}`,
  );
  const lines = await steps.dishesToGiveBack(sale!.id);
  return {
    ...lines.find(({ descriptions }) => Object.values(descriptions).includes("Ham"))!,
    saleId: sale!.id,
  };
}

/** {@link dailyReopened}, its Ham cancelled and the menu gone with it: 8.00, 9.30 overpaid. */
async function menuGone(way: Way) {
  const { bill, payment } = await dailyReopened(way);
  await cancel(bill, "Ham");
  expect(await owes(bill)).toBe("-9.30");
  return { bill, payment };
}

/** Two Paellas, 25.00 off the bill, 15.00 paid; reopened, one cancelled: 0.00, 15.00 overpaid. */
async function amountTooLarge(way: Way) {
  const bill = await steps.bill([{ name: "Paella", quantity: "2" }]);
  const discounted = await post(`${bill.tabId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(bill),
    expectedEdit: await editOf(bill),
    lineId: null,
    reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house)),
    action: "discount_amount",
    amount: "25.00",
    note: null,
  });
  expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
  const payment = await pay(bill, "15.00", way);
  await steps.reopen(bill);
  await cancel(bill, "Paella");
  expect(await owes(bill)).toBe("-15.00");
  return { bill, payment };
}

/** Makes the reader give the money of the next refund back without answering. */
const answerLate = () => {
  const send = corrected.card.sendRefund.bind(corrected.card);
  vi.spyOn(corrected.card, "sendRefund").mockImplementationOnce(async (request) => {
    await send(request);
    return { kind: "uncertain", reason: "timeout" };
  });
};

/** The background pass learns what became of the bill's one refund still waiting. */
async function learnAnswer() {
  const [waiting] = venue().db.all<{ id: string }>(
    sql`select id from refunds where state = 'pending'`,
  );
  const deps = {
    ...specDeps(corrected.spec),
    cfg: venue().cfg,
    refundProviderFor: () => Promise.resolve(corrected.card),
  };
  await recoverCardRefund(deps, waiting!.id);
  expect(venue().db.all(sql`select state from refunds where id = ${waiting!.id}`)).toEqual([
    { state: "completed" },
  ]);
}

describe.each([
  ["a set menu that is gone", menuGone, "17.30", "9.30"],
  ["more than the bill comes to", amountTooLarge, "15.00", "15.00"],
] as const)("a reopened bill with a discount on %s", (_, make, paid, extra) => {
  it("tells the till a correction is due before the money is given back", async () => {
    const { bill } = await make("cash");

    expect(
      await send(
        corrected.app,
        corrected.cookie,
        "GET",
        `/api/invoice-delivery-options?orderId=${bill.tabId}`,
      ),
    ).toMatchObject({ status: 200, json: { correctionDue: { fullInvoice: false } } });
  });

  it("files the money given back in cash, and closes", async () => {
    const { bill, payment } = await make("cash");
    const records = fiscalRecordCount(venue());

    expect(await giveBack(bill, payment, extra, "none")).toMatchObject({ status: 200 });

    expect(steps.stateOf(bill)).toEqual(REOPENED);
    const answer = await close(bill, "print");
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filed(bill)).toEqual([paid, `-${extra}`]);
    expect(fiscalRecordCount(venue())).toBe(records + 1);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
    expect(await owes(bill)).toBe("0.00");
  });

  it("files the money given back to the card, answered at once, and closes", async () => {
    const { bill, payment } = await make("reader");

    expect(await giveBack(bill, payment, extra)).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" } },
    });

    expect(steps.stateOf(bill)).toEqual(REOPENED);
    expect(await close(bill, "print")).toMatchObject({ status: 200 });
    expect(filed(bill)).toEqual([paid, `-${extra}`]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });

  it("files the money given back to the card once the late answer comes, and closes", async () => {
    const { bill, payment } = await make("reader");
    answerLate();
    expect(await giveBack(bill, payment, extra)).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });
    expect(filed(bill)).toEqual([paid]);

    await learnAnswer();

    expect(steps.stateOf(bill)).toEqual(REOPENED);
    expect(await close(bill, "print")).toMatchObject({ status: 200 });
    expect(filed(bill)).toEqual([paid, `-${extra}`]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });

  it("files the money kept as a tip, and closes", async () => {
    const { bill } = await make("cash");

    expect(await keepAsTip(bill, extra)).toMatchObject({ status: 200 });

    expect(steps.stateOf(bill)).toEqual(REOPENED);
    expect(await close(bill, "print")).toMatchObject({ status: 200 });
    expect(filed(bill)).toEqual([paid, `-${extra}`]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });
});

describe("a card payment taken on the reopened bill and given back once its set menu is gone", () => {
  /** {@link dailyReopened} with two Paellas added and 25.00 of them paid on the reader; the Paellas
   * and the Ham then cancelled and the first 9.30 given back in cash. */
  async function onlyTheCardIsLeft() {
    const { bill, payment } = await dailyReopened("cash");
    await steps.order(bill, [{ name: "Paella", quantity: "2" }]);
    const card = await pay(bill, "25.00", "reader");
    for (const dish of ["Paella", "Paella", "Ham"]) await cancel(bill, dish);
    expect(await giveBack(bill, payment, "9.30", "none")).toMatchObject({ status: 200 });
    expect(await owes(bill)).toBe("-25.00");
    expect(filed(bill)).toEqual(["17.30"]);
    return { bill, card };
  }

  it("files 8.00 when the reader answers at once", async () => {
    const { bill, card } = await onlyTheCardIsLeft();

    expect(await giveBack(bill, card, "25.00")).toMatchObject({ status: 200 });

    expect(await close(bill, "print")).toMatchObject({ status: 200 });
    expect(filed(bill)).toEqual(["17.30", "-9.30"]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });

  it("files 8.00 when the reader answers late", async () => {
    const { bill, card } = await onlyTheCardIsLeft();
    answerLate();
    expect(await giveBack(bill, card, "25.00")).toMatchObject({
      json: { refund: { state: "pending" } },
    });

    await learnAnswer();

    expect(await close(bill, "print")).toMatchObject({ status: 200 });
    expect(filed(bill)).toEqual(["17.30", "-9.30"]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });
});

describe("a dish cancelled that makes the money right but drops a set menu's discount", () => {
  it("leaves the bill reopened, as no money moved, until the discount is removed and the button pressed", async () => {
    const { bill } = await dailyReopened("cash");
    const extra: OrderedDish[] = [
      { name: "Cake", quantity: "1" },
      { name: "Coffee", quantity: "3" },
    ];
    await steps.order(bill, extra);

    await cancel(bill, "Ham");

    expect(await owes(bill)).toBe("0.00");
    expect(steps.stateOf(bill)).toEqual(REOPENED);
    expect(filed(bill)).toEqual(["17.30"]);
    expect(await close(bill, "print")).toMatchObject({
      status: 409,
      json: { code: "adjustment.no_longer_applies" },
    });

    const { app, cookie } = corrected;
    await changeThenPress({ db: venue().db, app, cookie }, bill.tabId, () =>
      steps.removeDiscounts(bill),
    );
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });
});

describe("cancelling a dish of a discounted set menu, 1.00 already given back on the Ham", () => {
  it("is refused for the Ham before anything changes; closing the bill and giving the Ham back files it", async () => {
    const { bill } = await dailyReopened("cash", "1.00");
    const before = await editOf(bill);

    expect(await askCancel(bill, "Ham")).toMatchObject({
      status: 409,
      json: { code: "bill.dish_holds_goodwill", params: { workingOrderId: bill.tabId } },
    });
    expect(await editOf(bill)).toEqual(before);
    expect(filed(bill)).toEqual(["17.30", "-1.00"]);

    expect(await close(bill, "unchanged")).toMatchObject({ status: 200 });
    const ham = await hamToGiveBack(bill);
    expect(ham.left).toBe("1.70");
    await steps.giveBack(ham.saleId, ham.left, ham.id);
    expect(filed(bill)).toEqual(["17.30", "-1.00", "-1.70"]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });

  it("is accepted for the Soup, and the money given back is filed", async () => {
    const { bill, payment } = await dailyReopened("cash", "1.00");

    await cancel(bill, "Soup");

    expect(await owes(bill)).toBe("-3.30");
    expect(await giveBack(bill, payment, "3.30", "none")).toMatchObject({ status: 200 });
    expect(await close(bill, "print")).toMatchObject({ status: 200 });
    expect(filed(bill)).toEqual(["17.30", "-1.00", "-3.30"]);
    expect(steps.stateOf(bill)).toEqual(CLOSED);
  });
});
