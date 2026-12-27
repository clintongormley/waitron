import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { capturedPendingPayment, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { printed } from "./testing/split-after-print-fixture.js";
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
  const at = { partyId: on(now).partyOf(id), tabId: id };
  await addDish(now.venue, at, now.venue.offerFor("Small beer"), "fire");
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
