import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { money, print, reopen, steps, takeOff, type Step } from "./testing/bill-steps.js";
import { refundAsManager, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const offers = async (box: AdvanceVenue, billId: string) =>
  (await on(box).onAdvance.balance(billId)).refundDestinations?.overpaid.map(
    ({ method, maximum }) => `${method} ${maximum}`,
  ) ?? [];
/** Presses Refund for `amount` of the bill's one payment. */
async function handBack(box: AdvanceVenue, billId: string, amount: string, how: object = {}) {
  const [payment] = (await on(box).onAdvance.balance(billId)).payments;
  return on(box).settled.refund(billId, payment!.id, amount, { overpaid: true, ...how });
}
async function agencyHolds(box: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(box);
  return agency.holds(box);
}

const OVER = { status: 409, json: { code: "bill.overpaid_changed" } };
const CASH = {};
const OUTSIDE = { outside: true } as const;
const WAYS = [
  ["cash", "records back", CASH, true],
  ["cash", "records never back", CASH, false],
  ["outside Waitron", "records back", OUTSIDE, true],
  ["outside Waitron", "records never back", OUTSIDE, false],
] as const;

it.each(WAYS)(
  "hands over 10.00 %s for a wine discounted here once the old box gave 5.00 back, %s",
  async (_, _records, how, back) => {
    const old = await provisionOldBox(main.db);
    const { seated, payRest } = on(old).advances;
    const billId = await seated("Salad bowl", "Wine", "Small plate");
    await payRest(billId, "35.00");
    await reopen(old, billId);
    await takeOff("Small plate")(old, billId);
    on(old).ok(await handBack(old, billId, "5.00"));
    await print(old, billId);
    const box = await takeOverOnCopy(old);
    if (back) await returnedTo(box, old);

    await reopen(box, billId);
    await on(box).onAdvance.discount(billId, "Wine", "10.00");
    expect(await money(box, billId)).toBe("open 20.00, -10.00 owed, 10.00 over");
    expect(await offers(box, billId)).toEqual(["cash 10.00", "outside_waitron 10.00"]);
    expect(await handBack(box, billId, "10.01", how)).toMatchObject(OVER);
    on(box).ok(await handBack(box, billId, "10.00", how));
    expect(await offers(box, billId)).toEqual([]);
    expect(await handBack(box, billId, "10.00", how)).toMatchObject(OVER);
    await print(box, billId);
    expect(await money(box, billId)).toBe("settled 20.00, 0.00 owed, 0.00 over");
    expect(await agencyHolds(box)).toBe("20.00");
  },
);

it.each(WAYS)(
  "hands over 2.20 %s of a booking's payment the old box gave 1.00 of back, %s",
  async (_, _records, how, back) => {
    const old = await provisionOldBox(main.db);
    const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", {
      dishes: ["Small plate", "Bread basket"],
      dining: "takeaway",
      amount: "8.20",
      invoice: "ticket",
    });
    const path = `/api/working-orders/${billId}/booking-payments`;
    const ask = { submissionId: randomUUID(), advanceSaleId };
    on(old).ok(await send(old.venue.app, old.venue.cookie, "POST", path, ask));
    on(old).ok(await handBack(old, billId, "1.00", OUTSIDE));
    const box = await takeOverOnCopy(old);
    if (back) await returnedTo(box, old);
    await answerNotPaid(box, billId);

    await takeOff("Bread basket")(box, billId);
    expect(await money(box, billId)).toBe("open 5.00, -2.20 owed, 2.20 over");
    expect(await offers(box, billId)).toEqual(["cash 2.20", "outside_waitron 2.20"]);
    expect(await handBack(box, billId, "2.21", how)).toMatchObject(OVER);
    on(box).ok(await handBack(box, billId, "2.20", how));
    expect(await money(box, billId)).toBe("open 5.00, 0.00 owed, 0.00 over");
    expect(await handBack(box, billId, "0.01", how)).toMatchObject(OVER);
    expect(await agencyHolds(box)).toBe("5.00");
  },
);

it.each(WAYS)(
  "refuses 0.01 more %s of a deposit the old box gave back whole, %s",
  async (_, _records, how, back) => {
    const old = await provisionOldBox(main.db);
    const { seated, cardDeposit, payRest } = on(old).advances;
    const billId = await seated("Salad bowl", "Wine");
    const deposit = await cardDeposit(billId, "10.00", "reader");
    await payRest(billId, "20.00");
    await reopen(old, billId);
    await takeOff("Wine")(old, billId);
    on(old).ok(await on(old).onAdvance.refundAdvance(billId, deposit, "10.00"));
    await print(old, billId);
    const box = await takeOverOnCopy(old);
    if (back) await returnedTo(box, old);

    await reopen(box, billId);
    await on(box).onAdvance.discount(billId, "Salad bowl", "5.00");
    expect(await money(box, billId)).toBe("open 15.00, -5.00 owed, 5.00 over");
    const { payments } = await on(box).onAdvance.balance(billId);
    const refund = (paid: (typeof payments)[number], amount: string) =>
      on(box).settled.refund(billId, paid.id, amount, { overpaid: true, ...how });
    const given = payments.find(({ saleId }) => saleId === deposit)!;
    const rest = payments.find(({ saleId }) => saleId !== deposit)!;
    expect(await refund(given, "0.01")).toMatchObject({
      json: { code: "tender.refund_unavailable" },
    });
    on(box).ok(await refund(rest, "5.00"));
    expect(await money(box, billId)).toBe("open 15.00, 0.00 owed, 0.00 over");
    await print(box, billId);
    expect(await agencyHolds(box)).toBe("15.00");
  },
);

/** A 30.00 bill, 15.00 of it paid by a payment with a receipt of its own and 15.00 in cash. */
const PREPAID = {
  async deposit(old: AdvanceVenue) {
    const { seated, cardDeposit } = on(old).advances;
    const billId = await seated("Salad bowl", "Wine");
    return { billId, saleId: await cardDeposit(billId, "15.00", "reader") };
  },
  async "booking payment"(old: AdvanceVenue) {
    const booked = { dishes: ["Salad bowl", "Wine"], amount: "15.00", invoice: "ticket" } as const;
    const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", booked);
    const path = `/api/working-orders/${billId}/booking-payments`;
    const ask = { submissionId: randomUUID(), advanceSaleId };
    on(old).ok(await send(old.venue.app, old.venue.cookie, "POST", path, ask));
    return { billId, saleId: advanceSaleId };
  },
};
/** The old box gave 10.00 of that payment back for the wine, and printed before or after the last
 * copy. Here the salad is then discounted 5.00. */
async function prepaid(by: keyof typeof PREPAID, printed: "before" | "after") {
  const old = await provisionOldBox(main.db);
  const { billId, saleId } = await PREPAID[by](old);
  await on(old).advances.payRest(billId, "15.00");
  await steps(reopen, takeOff("Wine"))(old, billId);
  const { payments } = await on(old).onAdvance.balance(billId);
  const { id } = payments.find((paid) => paid.saleId === saleId)!;
  const from = (box: AdvanceVenue, paymentId: string, amount: string) =>
    on(box).settled.refund(billId, paymentId, amount, { overpaid: true, ...OUTSIDE });
  on(old).ok(await from(old, id, "10.00"));
  if (printed === "before") await print(old, billId);
  const box = await takeOverOnCopy(old);
  if (printed === "after") {
    await print(old, billId);
    await answerNotPaid(box, billId);
  } else await reopen(box, billId);
  await on(box).onAdvance.discount(billId, "Salad bowl", "5.00");
  expect(await money(box, billId)).toBe("open 15.00, -5.00 owed, 5.00 over");
  const cash = payments.find((paid) => paid.saleId !== saleId)!.id;
  return {
    ...{ old, box, billId },
    fromCash: () => from(box, cash, "5.00"),
    fromPrepaid: () => from(box, id, "5.00"),
  };
}
const REFUSED = { status: 409, json: { code: "tender.refunded_on_another_box" } };

it.each(["deposit", "booking payment"] as const)(
  "gives 15.00 back in all when the old box's 10.00 of a %s is still being corrected here",
  async (by) => {
    const { old, box, billId, fromCash, fromPrepaid } = await prepaid(by, "after");
    expect(await fromPrepaid()).toMatchObject(REFUSED);
    on(box).ok(await fromCash());
    await returnedTo(box, old);
    expect(await money(box, billId)).toBe("open 15.00, 0.00 owed, 0.00 over");
    await print(box, billId);
    expect(await money(box, billId)).toBe("settled 15.00, 0.00 owed, 0.00 over");
    expect(await agencyHolds(box)).toBe("15.00");
  },
);

it.each([
  ["deposit", "after"],
  ["booking payment", "after"],
  ["deposit", "before"],
  ["booking payment", "before"],
] as const)(
  "gives 5.00 more of a %s back here once the old box's 10.00 is corrected, printed %s the last copy",
  async (by, printed) => {
    const { box, billId, fromPrepaid } = await prepaid(by, printed);
    if (printed === "after") {
      expect(await fromPrepaid()).toMatchObject(REFUSED);
      await steps(print, reopen)(box, billId);
    }
    on(box).ok(await fromPrepaid());
    expect(await money(box, billId)).toBe("open 15.00, 0.00 owed, 0.00 over");
    await print(box, billId);
    expect(await agencyHolds(box)).toBe("15.00");
  },
);

const pay =
  (amount: string, how?: Record<string, unknown>): Step =>
  async (box, billId) =>
    on(box).ok(await on(box).advances.cash(billId, amount, how));
/** Gives `amount`, and `tip`, of the bill's first payment back, whatever the bill then owes. */
async function giveBack(box: AdvanceVenue, billId: string, amount: string, tip: object = {}) {
  const [payment] = (await on(box).onAdvance.balance(billId)).payments;
  const how = { ...OUTSIDE, outsideNote: "Cash", ...tip };
  return refundAsManager(box.venue, billId, payment!.id, amount, how);
}
const refunded =
  (amount: string): Step =>
  async (box, billId) =>
    on(box).ok(await giveBack(box, billId, amount));
const tipped = pay("30.00", {
  ...{ method: "card", entry: "reader", tendered: undefined },
  ...{ tip: "3.00", addedTip: "3.00" },
});
const refundedFirst = steps(pay("29.00"), refunded("4.00"), pay("5.00"));
/** Paid so, but the card company then refuses to give 20.00 back. */
const refusedOnce = steps(tipped, async (box, billId) => {
  box.venue.card.scriptNextRefund({ made: "failed", answer: "made" });
  const [payment] = (await on(box).onAdvance.balance(billId)).payments;
  const { json } = await refundAsManager(box.venue, billId, payment!.id, "20.00");
  expect(json.refund).toMatchObject({ state: "failed" });
});

// A 30.00 bill. Its wine comes off here, and the 10.00 over is kept here as a tip.
it.each<[string, Step, Step, string, boolean]>([
  ["33.00 with a 3.00 tip, less 20.00", refusedOnce, refunded("20.00"), "13.00", true],
  ["33.00 with a 3.00 tip, less 22.00", tipped, refunded("22.00"), "13.00", false],
  ["29.00, less 4.00 before the close and 17.00", refundedFirst, refunded("17.00"), "10.00", false],
])(
  "gives a tip kept here back only while the old box left it in the payment: %s",
  async (_, paid, there, tip, left) => {
    const old = await provisionOldBox(main.db);
    const billId = await on(old).advances.seated("Salad bowl", "Wine");
    await paid(old, billId);
    const box = await takeOverOnCopy(old);
    await there(old, billId);
    await steps(reopen, takeOff("Wine"))(box, billId);
    const { overpaid } = await on(box).onAdvance.balance(billId);
    const path = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    const ask = { submissionId: randomUUID(), overpaid };
    on(box).ok(await send(box.venue.app, box.venue.cookie, "POST", path, ask));
    await print(box, billId);
    await returnedTo(box, old);
    const answer = await giveBack(box, billId, "0.00", { tip });
    if (left) on(box).ok(answer);
    else expect(answer).toMatchObject({ json: { code: "tender.refunded_on_another_box" } });
  },
);
