import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { outstandingBills } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  capturedPendingPayment,
  inTx,
  seatedWith,
  takeContribution,
} from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { dishesOf, printed } from "./testing/split-after-print-fixture.js";
import * as boxes from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const { answerNotPaid, provisionOldBox, returnedTo, standInAgency, takeOverOnCopy } = boxes;
const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
type Step = (box: AdvanceVenue, id: string) => Promise<unknown>;
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const pay =
  (amount: string): Step =>
  ({ venue }, id) =>
    takeContribution(venue, id, amount);
const print: Step = (box, id) => printed(box.venue, { partyId: on(box).partyOf(id), tabId: id });
const add = (box: AdvanceVenue, id: string, dish: string) =>
  addDish(box.venue, { partyId: on(box).partyOf(id), tabId: id }, box.venue.offerFor(dish), "fire");
const splitAndPay: Step = async (box, id) => {
  await pay("10.00")(box, await on(box).moveToNewBill(id));
  await pay("20.00")(box, id);
};
const charge: Step = ({ venue }) =>
  settlePendingBillPayments({ ...venue, admission: testTradingAdmission() });

/** A table's 30.00 bill, no receipt yet. */
const table = async ({ venue }: AdvanceVenue) =>
  (await seatedWith(venue, "Octopus", "Croquettes")).tabId;
async function told(old: AdvanceVenue, now: AdvanceVenue) {
  for (let pass = 0; pass < 2; pass++) {
    await returnedTo(now, old);
    await raiseCorrectedTwice(now.venue.db, new Date());
  }
  return now.venue.db
    .all<{ code: string; p: string }>(sql`select code, params as p from incidents order by rowid`)
    .map(({ code, p }) => {
      const { returned, standing, orderId, sameSale } = JSON.parse(p) as Record<string, unknown>;
      return { code, returned, standing, orderId, sameSale };
    });
}
const both = (orderId: string, returned: string, standing: string) => {
  return { code: "bill.corrected_twice", returned, standing, orderId, sameSale: true };
};

it.each<[string, Step, Step, string?]>([
  ["one charge on a paired reader", charge, charge, "A/1"],
  ["cash", pay("30.00"), pay("30.00"), "A/1"],
  ["a printed bill nobody has paid", print, print, "A/1"],
  ["a bill split there", splitAndPay, pay("30.00"), "A/2"],
  ["a sale only there", pay("30.00"), () => Promise.resolve()],
])("names both boxes' sales of a bill once: %s", async (_name, there, here, returned) => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  if (here === charge) await capturedPendingPayment(old.venue, id, 3000);
  const now = await takeOverOnCopy(old);
  await there(old, id);
  if (here !== charge) await answerNotPaid(now, id);
  await here(now, id);
  expect(await told(old, now)).toEqual(returned ? [both(id, returned, "NS/1")] : []);
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe(returned ? "60.00" : "30.00");
});

it("names a sale made here once the old box's was back, and not the table's other bill", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const other = await on(old).moveToNewBill(id);
  const now = await takeOverOnCopy(old);
  await pay("20.00")(old, id);
  for (const bill of [id, other]) await answerNotPaid(now, bill);
  await pay("10.00")(now, other);
  await add(now, id, "Small beer");
  expect(await told(old, now)).toEqual([]);
  await pay("23.00")(now, id);
  expect(await told(old, now)).toEqual([both(id, "A/1", "NS/2")]);
});

it("names each earlier box's receipt where three boxes sold one bill", async () => {
  const first = await provisionOldBox(main.db);
  const id = await table(first);
  const second = await takeOverOnCopy(first);
  const third = await takeOverOnCopy(second, "M");
  for (const box of [second, third]) await answerNotPaid(box, id);
  for (const box of [first, second, third]) await pay("30.00")(box, id);
  await returnedTo(third, first);
  const pairs = [both(id, "NS/1", "MS/1"), both(id, "A/1", "MS/1")];
  expect(await told(second, third)).toEqual(pairs);
});

it("leaves one sale at the agency once staff take every dish off this box's bill", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, id);
  for (const box of [old, now]) await pay("30.00")(box, id);
  await told(old, now);
  await on(now).reopen(id);
  for (const dish of ["Octopus", "Croquettes"]) await on(now).onAdvance.cancel(id, dish);
  expect((await on(now).onAdvance.close(id)).status).toBe(200);
  expect(await told(old, now)).toHaveLength(1);
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe("30.00");
});

const isOpen = ({ venue: { db } }: AdvanceVenue) =>
  db.get(sql`select 1 from bill_reopenings where closed_at is null`) !== undefined;
const listed = ({ venue }: AdvanceVenue) =>
  inTx(venue, async (tx) => {
    const later = new Date(Date.now() + 2 * 86_400_000);
    return (await outstandingBills(tx, await readVenueClock(tx), later)).map(({ cents }) => cents);
  });

const bothDishes = ["Octopus", "Croquettes"];
const cancelIt: Step = async (box, id) => {
  await print(box, id);
  await on(box).reopen(id);
  for (const dish of bothDishes) await on(box).onAdvance.cancel(id, dish);
};
const rest = pay("20.00");

/** What was captured before the switch, what each box then did, the dishes taken off here, what the
 * bill then offers back, and what the agency holds. */
it.each<[string, number, Step, Step, string[], string, string]>([
  ["one card charge on both", 3000, charge, charge, bothDishes, "0.00", "30.00"],
  ["printed there, cash here", 0, print, pay("30.00"), bothDishes, "0.00", "30.00"],
  ["cash on both", 0, pay("30.00"), pay("30.00"), bothDishes, "30.00", "30.00"],
  ["one card charge, then cash on both", 1000, rest, rest, bothDishes, "30.00", "30.00"],
  ["cancelled there, cash here", 0, cancelIt, pay("30.00"), bothDishes, "30.00", "0.00"],
  ["one dish off here", 0, print, pay("30.00"), ["Croquettes"], "10.00", "50.00"],
])("offers back what no sale still needs: %s", async (...row) => {
  const [, captured, there, here, dishes, offered, held] = row;
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  if (captured) await capturedPendingPayment(old.venue, id, captured);
  const now = await takeOverOnCopy(old);
  if (captured) for (const box of [old, now]) await charge(box, id);
  if (there !== charge) await there(old, id);
  if (captured !== 3000) await answerNotPaid(now, id);
  if (here !== charge) await here(now, id);
  await returnedTo(now, old);
  await on(now).reopen(id);
  if (captured === 3000) await answerNotPaid(now, id);
  for (const dish of dishes) await on(now).onAdvance.cancel(id, dish);
  const nothing = offered === "0.00";
  const offers = async () => {
    expect((await on(now).onAdvance.balance(id)).overpaid).toBe(offered);
    expect(await listed(now)).toEqual(nothing ? [] : [Number(offered) * 100]);
  };
  await offers();
  // With nothing to give back, taking the last dish off closes the bill.
  expect(isOpen(now)).toBe(!nothing);
  if (isOpen(now)) expect((await on(now).onAdvance.close(id)).status).toBe(200);
  await offers();
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe(held);
});

it("owes nothing where the money of a double sale was given back with the dishes", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const now = await takeOverOnCopy(old);
  await print(old, id);
  await answerNotPaid(now, id);
  await pay("30.00")(now, id);
  await returnedTo(now, old);
  await on(now).reopen(id);
  await on(now).onAdvance.cancel(id, "Octopus");
  const { payments } = await on(now).onAdvance.balance(id);
  const given = await on(now).settled.refund(id, payments[0]!.id, "20.00", { overpaid: true });
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  await on(now).reopen(id);
  await on(now).onAdvance.cancel(id, "Croquettes");
  expect(isOpen(now)).toBe(false);
  expect(await on(now).onAdvance.balance(id)).toMatchObject({
    outstanding: "0.00",
    overpaid: "0.00",
  });
});

/** Takes every dish off this box's bill, and closes it if that did not: what it then offers back. */
async function cancelled(box: AdvanceVenue, id: string) {
  await on(box).reopen(id);
  for (const { name } of await dishesOf(box.venue, id)) await on(box).onAdvance.cancel(id, name);
  if (isOpen(box)) expect((await on(box).onAdvance.close(id)).status).toBe(200);
  const { overpaid } = await on(box).onAdvance.balance(id);
  expect(await listed(box)).toEqual(overpaid === "0.00" ? [] : [Number(overpaid) * 100]);
  return overpaid;
}
const paidWithBeer: Step = async (box, id) => {
  await add(box, id, "Small beer");
  await pay("33.00")(box, id);
};

const printThenDishOff: Step = async (box, id) => {
  await print(box, id);
  await on(box).reopen(id);
  await on(box).onAdvance.cancel(id, "Croquettes");
  expect((await on(box).onAdvance.close(id)).status).toBe(200);
};

it.each<[string, Step, Step, string]>([
  ["33.00 paid here, 30.00 printed there", print, paidWithBeer, "3.00"],
  ["30.00 paid here, 20.00 left there", printThenDishOff, pay("30.00"), "10.00"],
])("offers back what the other box's receipt does not cover: %s", async (...row) => {
  const [, there, here, offered] = row;
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  const now = await takeOverOnCopy(old);
  await there(old, id);
  await answerNotPaid(now, id);
  await here(now, id);
  await returnedTo(now, old);
  expect(await cancelled(now, id)).toBe(offered);
});

it("offers back a second payment here, where the old box had taken cash beside a shared charge", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  await capturedPendingPayment(old.venue, id, 1000);
  const now = await takeOverOnCopy(old);
  for (const box of [old, now]) await charge(box, id);
  await rest(old, id);
  await answerNotPaid(now, id);
  await on(now).onAdvance.cancel(id, "Octopus");
  await returnedTo(now, old);
  await on(now).reopen(id);
  await add(now, id, "Octopus");
  await rest(now, id);
  expect(await cancelled(now, id)).toBe("30.00");
});

it.each<[string, Step, Step, string]>([
  ["what one receipt does not cover", print, paidWithBeer, "3.00"],
  ["cash taken twice", pay("30.00"), pay("30.00"), "30.00"],
])("where three boxes sold one bill, offers back %s", async (_name, there, here, offered) => {
  const first = await provisionOldBox(main.db);
  const id = await table(first);
  const second = await takeOverOnCopy(first);
  const third = await takeOverOnCopy(second, "M");
  for (const box of [second, third]) await answerNotPaid(box, id);
  await there(first, id);
  await print(second, id);
  await here(third, id);
  for (const box of [first, second]) await returnedTo(third, box);
  expect(await cancelled(third, id)).toBe(offered);
});

it("offers nothing back where a card was declined before the one payment", async () => {
  const old = await provisionOldBox(main.db);
  const id = await table(old);
  old.venue.card.failNextCollect();
  await takeContribution(old.venue, id, "30.00", { method: "card" });
  const now = await takeOverOnCopy(old);
  await print(old, id);
  await answerNotPaid(now, id);
  await pay("30.00")(now, id);
  await returnedTo(now, old);
  expect(await cancelled(now, id)).toBe("0.00");
});
