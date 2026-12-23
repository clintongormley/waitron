import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, statusOf } from "./testing/bill-venue.js";
import { replaceRefused } from "./testing/customer-fix.js";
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
  if ((await statusOf(current.venue, billId)) !== "settled") steps.ok(await steps.close(billId));
}

it("files a whole advance given back when no dish changed since the bill last closed", async () => {
  const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
  const advanceId = await bills.advance(billId, "6.00");
  steps.ok(await bills.cash(billId, "40.00"));
  const receiptId = await bills.restId(billId);
  await steps.reopen(billId);
  await steps.cancel(billId, "Side");
  steps.ok(await steps.close(billId));
  await steps.reopen(billId);

  await giveBack(billId, advanceId, "6.00");

  expect((await bills.correctionsOf(advanceId)).map(({ state }) => state)).toEqual(["filed"]);
  expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-600]);
  expect(steps.correctionsAgainst(receiptId)).toEqual([
    { change: -600, leaves: 3400 },
    { change: 600, leaves: 4000 },
  ]);
  expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
  expect(await bills.integrityIssues()).toEqual([]);
});

it.each([
  ["whole", "6.00", 600],
  ["in part", "4.00", 400],
] as const)(
  "files an advance given back %s as a bill's only change, its dishes at two VAT rates",
  async (_how, amount, cents) => {
    // €44.00 taken away: €20.00, €6.00 and €8.00 at 10%, and a €10.00 Wine at 21%.
    const billId = await bills.seatedTakeaway("Salad bowl", "Side", "Snack", "Snack", "Wine");
    const advanceId = await bills.advance(billId, "6.00");
    steps.ok(await bills.cash(billId, "38.00"));
    const receiptId = await bills.restId(billId);
    await steps.reopen(billId);
    await steps.cancel(billId, "Side");
    steps.ok(await steps.close(billId));
    await steps.reopen(billId);

    await giveBack(billId, advanceId, amount);

    expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-cents]);
    expect(steps.correctionsAgainst(receiptId)).toEqual([
      { change: -600, leaves: 3200 },
      { change: cents, leaves: 3200 + cents },
    ]);
    expect(steps.filedByRate(billId)).toEqual({ "10.00": 2800, "21.00": 1000 });
    expect(await bills.integrityIssues()).toEqual([]);
  },
);

it("leaves nothing filed once a bill's only dish is cancelled and all its money given back", async () => {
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

/** €46.00 of dishes less €6.00 paid on account, whose own receipt `change` then altered, and €40.00
 * cash; closed again at €40.00 once the €6.00 dish was cancelled, and reopened. */
async function reopenedOverpaid(change: (advanceId: string) => Promise<unknown>) {
  const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
  const advanceId = await bills.advance(billId, "6.00");
  await change(advanceId);
  steps.ok(await bills.cash(billId, "40.00"));
  await steps.reopen(billId);
  await steps.cancel(billId, "Side");
  steps.ok(await steps.close(billId));
  await steps.reopen(billId);
  return { billId, advanceId };
}

it.each([
  [
    "made a full invoice",
    async (advanceId: string) =>
      makeFullInvoice(
        current.venue.app,
        await inTx(current.venue, (tx) => adminTillCookie(tx, current.venue)),
        advanceId,
      ),
  ],
  [
    "replaced after the tax office refused it",
    (advanceId: string) => replaceRefused(current.venue, advanceId, "corrective"),
  ],
] as const)("files a whole advance given back once its receipt was %s", async (_how, change) => {
  const { billId, advanceId } = await reopenedOverpaid(change);

  await giveBack(billId, advanceId, "6.00");

  expect(steps.correctionsAgainst(await bills.restId(billId)).at(-1)).toEqual({
    change: 600,
    leaves: 4000,
  });
  expect(await bills.integrityIssues()).toEqual([]);
});

it("files an advance given back in two parts, a reopening each", async () => {
  const { billId, advanceId } = await reopenedOverpaid(() => Promise.resolve());
  await giveBack(billId, advanceId, "4.00");
  await steps.reopen(billId);
  await giveBack(billId, advanceId, "2.00");

  expect(steps.correctionsAgainst(advanceId).map(({ change }) => change)).toEqual([-400, -200]);
  expect(steps.correctionsAgainst(await bills.restId(billId)).map(({ change }) => change)).toEqual([
    -600, 400, 200,
  ]);
  expect(steps.filedByRate(billId)).toEqual({ "10.00": 4000 });
});

it("files one of two advances given back whole and keeps taking the other off", async () => {
  const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
  const givenId = await bills.advance(billId, "6.00");
  const keptId = await bills.advance(billId, "10.00");
  steps.ok(await bills.cash(billId, "30.00"));
  await steps.reopen(billId);
  await steps.cancel(billId, "Side");
  steps.ok(await steps.close(billId));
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
