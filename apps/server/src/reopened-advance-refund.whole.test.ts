import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf } from "./testing/bill-venue.js";
import { replaceRefused } from "./testing/customer-fix.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { reopenedAdvanceSteps } from "./testing/reopened-advance-steps.js";
import "./errors.js";

let current: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const bills = advanceBills(() => current);
const steps = reopenedAdvanceSteps(() => current);

/** Gives `amount` of the advance back, then closes the bill unless that settled it. */
async function giveBack(billId: string, advanceId: string, amount: string) {
  steps.ok(await steps.refundAdvance(billId, advanceId, amount));
  if ((await statusOf(current.venue, billId)) !== "settled")
    await steps.closeReopenedByPrint(billId);
}

/** €46.00 of dishes less €6.00 paid on account, and €40.00 cash; closed again once the €6.00 dish
 * was cancelled, and reopened. `advance` alters the advance's own receipt before the cash is taken
 * and `receipt` the bill's after it, each answering the invoice that then stands. */
async function reopenedOverpaid({
  advance = (id) => Promise.resolve(id),
  receipt = (id) => Promise.resolve(id),
}: Partial<Record<"advance" | "receipt", (saleId: string) => Promise<string>>> = {}) {
  const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
  const advanceId = await bills.advance(billId, "6.00");
  const advanceInvoiceId = await advance(advanceId);
  steps.ok(await bills.cash(billId, "40.00"));
  const invoiceId = await receipt(await bills.restId(billId));
  await steps.reopen(billId);
  await steps.cancel(billId, "Side");
  await steps.closeReopenedByPrint(billId);
  await steps.reopen(billId);
  return { billId, advanceId, advanceInvoiceId, invoiceId };
}

const fullInvoiceOf = async (saleId: string) =>
  (
    await makeFullInvoice(
      current.venue.app,
      await inTx(current.venue, (tx) => adminTillCookie(tx, current.venue)),
      saleId,
    )
  ).invoiceSaleId;

/** The newest correction of `saleId` as filed: its kind, its total, and its base and VAT by rate. */
async function lastFiled(saleId: string) {
  const { id } = (await bills.correctivesAgainst(saleId)).at(-1)!;
  const { kind, total } = await bills.filedAs(id);
  return { kind, total, byRate: bills.recordBreakdown(id) };
}

it("files a whole advance given back when no dish changed since the bill last closed", async () => {
  const { billId, advanceId, invoiceId } = await reopenedOverpaid();

  await giveBack(billId, advanceId, "6.00");

  expect((await bills.correctionsOf(advanceId)).map(({ state }) => state)).toEqual(["filed"]);
  expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-600]);
  expect(await lastFiled(advanceId)).toEqual({
    kind: "R5 I",
    total: "-6.00",
    byRate: [["10.00", "-5.45", "-0.55"]],
  });
  expect(steps.correctionsAgainst(invoiceId)).toEqual([
    { change: -600, leaves: 3400 },
    { change: 600, leaves: 4000 },
  ]);
  expect(await lastFiled(invoiceId)).toEqual({
    kind: "R5 S",
    total: "40.00",
    byRate: [["10.00", "36.36", "3.64"]],
  });
  expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
  expect(await bills.integrityIssues()).toEqual([]);
});

it.each([
  [
    "whole",
    {
      amount: "6.00",
      cents: 600,
      advance: { kind: "R5 I", total: "-6.00", byRate: [["10.00", "-5.45", "-0.55"]] },
      bill: { total: "38.00", at10: ["10.00", "25.46", "2.54"] },
    },
  ],
  [
    "in part",
    {
      amount: "4.00",
      cents: 400,
      advance: { kind: "R5 S", total: "2.00", byRate: [["10.00", "1.81", "0.19"]] },
      bill: { total: "36.00", at10: ["10.00", "23.65", "2.35"] },
    },
  ],
] as const)(
  "files an advance given back %s as a bill's only change, its dishes at two VAT rates",
  async (_how, { amount, cents, advance, bill }) => {
    // €44.00 taken away: €20.00, €6.00 and €8.00 at 10%, and a €10.00 Wine at 21%.
    const billId = await bills.seatedTakeaway("Salad bowl", "Side", "Snack", "Snack", "Wine");
    const advanceId = await bills.advance(billId, "6.00");
    steps.ok(await bills.cash(billId, "38.00"));
    const receiptId = await bills.restId(billId);
    await steps.reopen(billId);
    await steps.cancel(billId, "Side");
    await steps.closeReopenedByPrint(billId);
    await steps.reopen(billId);

    await giveBack(billId, advanceId, amount);

    expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-cents]);
    expect(steps.correctionsAgainst(receiptId)).toEqual([
      { change: -600, leaves: 3200 },
      { change: cents, leaves: 3200 + cents },
    ]);
    expect(await lastFiled(advanceId)).toEqual(advance);
    expect(await lastFiled(receiptId)).toEqual({
      kind: "R5 S",
      total: bill.total,
      byRate: [bill.at10, ["21.00", "8.26", "1.74"]],
    });
    expect(steps.filedByRate(billId)).toEqual({ "10.00": 2800, "21.00": 1000 });
    expect(await bills.integrityIssues()).toEqual([]);
  },
);

it("brings the bill's and the advance's receipts to zero once its only dish is cancelled and all its money given back", async () => {
  const billId = await bills.seated("Salad bowl");
  const advanceId = await bills.advance(billId, "6.00");
  steps.ok(await bills.cash(billId, "14.00"));
  const receiptId = await bills.restId(billId);
  await steps.reopen(billId);
  const cashId = (await steps.balance(billId)).payments.find((row) => !row.saleId)!.id;
  await steps.cancel(billId, "Salad bowl");
  steps.ok(await steps.refund(billId, cashId, "14.00", { overpaid: true }));
  await giveBack(billId, advanceId, "6.00");

  expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-600]);
  expect(steps.correctionsAgainst(receiptId).map(({ change }) => change)).toEqual([-1400]);
  expect(steps.filedByRate(billId)).toEqual({});
  expect(await bills.integrityIssues()).toEqual([]);
});

it.each([
  ["made a full invoice", fullInvoiceOf, "R1 I"],
  [
    "replaced after the tax office refused it",
    (saleId: string) => replaceRefused(current.venue, saleId, "corrective"),
    "R5 I",
  ],
] as const)(
  "files a whole advance given back once its receipt was %s",
  async (_how, advance, kind) => {
    const { billId, advanceId, advanceInvoiceId, invoiceId } = await reopenedOverpaid({ advance });
    expect(advanceInvoiceId).not.toBe(advanceId);

    await giveBack(billId, advanceId, "6.00");

    expect(steps.correctionsAgainst(advanceInvoiceId).map(({ change }) => change)).toEqual([-600]);
    expect(await lastFiled(advanceInvoiceId)).toEqual({
      kind,
      total: "-6.00",
      byRate: [["10.00", "-5.45", "-0.55"]],
    });
    expect(steps.correctionsAgainst(invoiceId).at(-1)).toEqual({ change: 600, leaves: 4000 });
    expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
    expect(await bills.integrityIssues()).toEqual([]);
  },
);

it("files a whole advance given back once the bill's own receipt was made a full invoice", async () => {
  const { billId, advanceId, invoiceId } = await reopenedOverpaid({ receipt: fullInvoiceOf });
  expect(invoiceId).not.toBe(await bills.restId(billId));

  await giveBack(billId, advanceId, "6.00");

  expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-600]);
  expect(await lastFiled(advanceId)).toEqual({
    kind: "R5 I",
    total: "-6.00",
    byRate: [["10.00", "-5.45", "-0.55"]],
  });
  expect(steps.correctionsAgainst(invoiceId)).toEqual([
    { change: -600, leaves: 3400 },
    { change: 600, leaves: 4000 },
  ]);
  expect(await lastFiled(invoiceId)).toEqual({
    kind: "R1 S",
    total: "40.00",
    byRate: [["10.00", "36.36", "3.64"]],
  });
  expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
  expect(await bills.refundsOf(advanceId)).toEqual([{ appliedAmount: 600, state: "completed" }]);
  expect(await steps.balance(billId)).toMatchObject({
    status: "settled",
    total: "40.00",
    received: "40.00",
    outstanding: "0.00",
  });
  expect(await bills.integrityIssues()).toEqual([]);
});

it("files an advance given back in two parts, a reopening each", async () => {
  const { billId, advanceId, invoiceId } = await reopenedOverpaid();
  await giveBack(billId, advanceId, "4.00");
  await steps.reopen(billId);
  await giveBack(billId, advanceId, "2.00");

  expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-400, -200]);
  expect(steps.correctionsAgainst(invoiceId).map(({ change }) => change)).toEqual([-600, 400, 200]);
  expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
});

it("files one of two advances given back whole and keeps taking the other off", async () => {
  const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
  const givenId = await bills.advance(billId, "6.00");
  const keptId = await bills.advance(billId, "10.00");
  steps.ok(await bills.cash(billId, "30.00"));
  await steps.reopen(billId);
  await steps.cancel(billId, "Side");
  await steps.closeReopenedByPrint(billId);
  await steps.reopen(billId);

  await giveBack(billId, givenId, "6.00");

  expect(steps.correctionsAgainst(givenId).map(({ change }) => change)).toEqual([-600]);
  expect(steps.correctionsAgainst(keptId)).toEqual([]);
  expect(steps.correctionsAgainst(await bills.restId(billId)).at(-1)).toEqual({
    change: 600,
    leaves: 3000,
  });
  expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
});

it("says a correction is due, and files it, when an advance's own correction waits", async () => {
  // 25.00: a 20.00 advance and 5.00 in cash. 9.00 comes off, 4.00 goes back, 5.00 is added.
  const { venue, offerFor } = current;
  const billId = await bills.seated("Soup bowl", "Salad", "Small plate");
  const advanceId = await bills.advance(billId, "20.00");
  steps.ok(await bills.cash(billId, "5.00"));
  const receiptId = await bills.restId(billId);
  await steps.reopen(billId);
  await steps.cancel(billId, "Soup bowl");
  steps.ok(await steps.refundAdvance(billId, advanceId, "4.00"));
  // A box whose time is unconfirmed closes no bill after a change.
  const holding = { ...venue, app: venue.appWith({ clockUnconfirmed: () => true }) };
  const { receipts, partyOf } = dayCloseReopenedSteps(() => ({ ...current, venue: holding }));
  await receipts.sendDish(partyOf(billId), billId, offerFor("Small plate"));

  const url = `/api/invoice-delivery-options?orderId=${billId}`;
  const due = (await send(venue.app, venue.cookie, "GET", url)).json;
  expect(due.correctionDue).toEqual({ fullInvoice: false });
  expect(due).not.toHaveProperty("nothingToCorrect");

  for (let press = 1; press <= 2; press++) {
    steps.ok(await pressClose(venue, venue.cookie, billId));
    expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-400]);
    expect(steps.correctionsAgainst(receiptId)).toEqual([{ change: 0, leaves: 500 }]);
  }
  expect(await bills.integrityIssues()).toEqual([]);
});
