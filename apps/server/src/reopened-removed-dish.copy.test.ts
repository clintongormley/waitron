import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { discountViewsOf } from "./bill-discounts-list.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { inTx } from "./testing/bill-venue.js";
import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { removedDishBills } from "./testing/removed-dish-bills.js";
import { dishesOf, split } from "./testing/split-after-print-fixture.js";
import "./errors.js";

let at: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => at.venue;
const B = removedDishBills(() => at);

// Burger 16.50 at 10%, Bottle of wine 22.00 at 21%. The bill printed, reopened in place, the burger
// taken off and the bill closed, then Reopen bill: the new bill holds only the wine's charge.
it.each([
  ["0.50 off the burger", "22.00", { action: "discount_amount", amount: "0.50" }, true],
  ["the burger given free", "22.00", { action: "comp" }, true],
  ["10% off the bill", "19.80", { action: "discount_percent", percentBp: 1000 }, false],
  ["5.00 off the bill", "17.00", { action: "discount_amount", amount: "5.00" }, false],
  ["no money off", "22.00", null, false],
] as const)(
  "Reopen bill after a dish with %s was taken off does not charge it again",
  async (_, owed, ask, onBurger) => {
    const billId = await B.seatedTakeaway("Burger", "Bottle of wine");
    if (ask !== null)
      await B.adjust(billId, onBurger ? (await B.dish(billId, "Burger")).id : null, ask);
    await B.servedAndPrinted(billId);
    await B.reopen(billId);
    const burger = await B.dish(billId, "Burger");
    seedUnserved(venue(), billId, burger.lineNo);
    await B.cancel(billId, burger.lineNo);
    await B.close(billId);

    const copied = B.ok(await split(venue(), billId, venue().cookie), "Reopen bill");
    const newBillId = copied.json.billId as string;
    expect(
      (await dishesOf(venue(), newBillId)).map(({ name, lineTotal }) => [name, lineTotal]),
    ).toEqual([
      ["Burger", 0],
      ["Bottle of wine", 2200],
    ]);
    const from = B.mark();
    await B.payRest(newBillId, owed);
    // The burger's copy, cancelled and charging nothing, files a row of 0.00 at its rate.
    expect(B.filedSince(from)).toEqual([
      [
        ["10.00", "0.00"],
        ["21.00", owed],
      ],
    ]);
  },
);

/** The discounts Reopen bill holds on the copy of the printed bill `billId`, as the till lists them;
 * the copy's dish line ids in line order. */
async function heldOnCopy(billId: string) {
  const copied = B.ok(await split(venue(), billId, venue().cookie), "Reopen bill");
  const newBillId = copied.json.billId as string;
  const views = await inTx(venue(), async (tx) => {
    const { bill, worked } = await readHeldBillDiscounts(tx, newBillId);
    return bill === undefined ? [] : discountViewsOf(bill, worked);
  });
  return {
    views: views.map(({ action, lines, takes, holds }) => ({ action, lines, takes, holds })),
    copies: (await dishesOf(venue(), newBillId)).map(({ id }) => id),
  };
}

it.each([
  ["the burger given free", { action: "comp" }],
  ["10% off the burger", { action: "discount_percent", percentBp: 1000 }],
] as const)("Reopen bill holds nothing again for %s once it was taken off", async (_, ask) => {
  const billId = await B.seatedTakeaway("Burger", "Bottle of wine");
  await B.adjust(billId, (await B.dish(billId, "Burger")).id, ask);
  await B.servedAndPrinted(billId);
  await B.reopen(billId);
  const burger = await B.dish(billId, "Burger");
  seedUnserved(venue(), billId, burger.lineNo);
  await B.cancel(billId, burger.lineNo);
  await B.close(billId);
  expect((await heldOnCopy(billId)).views).toEqual([]);
});

it.each([0, 1])(
  "Reopen bill holds a tenth off a till row of two burgers again on the portion left once portion %i was taken off",
  async (removed) => {
    const billId = await B.seatedTakeaway(["Burger", "2"], "Bottle of wine");
    const burgers = [await B.dish(billId, "Burger", 0), await B.dish(billId, "Burger", 1)];
    await B.adjust(billId, burgers[0]!.id, {
      action: "discount_percent",
      percentBp: 1000,
      lineIds: burgers.map(({ id }) => id),
    });
    await B.servedAndPrinted(billId);
    await B.reopen(billId);
    seedUnserved(venue(), billId, burgers[removed]!.lineNo);
    await B.cancel(billId, burgers[removed]!.lineNo);
    await B.close(billId);
    const { views, copies } = await heldOnCopy(billId);
    expect(views).toEqual([
      {
        action: "discount_percent",
        lines: [{ lineId: copies[1 - removed], takes: "1.65" }],
        takes: "1.65",
        holds: "yes",
      },
    ]);
  },
);

/** Each recorded split on `billId`'s discounts, as the positions in `ids` of the lines it joins. */
function splitsOn(billId: string, ids: readonly string[]) {
  return venue()
    .db.all<{ splits: string }>(
      sql`select splits from adjustments where working_order_id = ${billId} order by rowid`,
    )
    .map(({ splits }) =>
      (JSON.parse(splits) as { from: string; to: string }[]).map(({ from, to }) => [
        ids.indexOf(from),
        ids.indexOf(to),
      ]),
    );
}

it("Reopen bill holds a tenth off the last two of a till row's three burgers on the third, joined to the first, once the second was taken off", async () => {
  const billId = await B.seatedTakeaway(["Burger", "3"], "Bottle of wine");
  const burgers = await Promise.all([0, 1, 2].map((index) => B.dish(billId, "Burger", index)));
  const ids = burgers.map(({ id }) => id);
  await B.adjust(billId, ids[0]!, {
    action: "discount_percent",
    percentBp: 1000,
    quantity: "2",
    lineIds: ids,
  });
  await B.servedAndPrinted(billId);
  expect(splitsOn(billId, ids)).toEqual([[[0, 1]]]);
  await B.reopen(billId);
  seedUnserved(venue(), billId, burgers[1]!.lineNo);
  await B.cancel(billId, burgers[1]!.lineNo);
  await B.close(billId);

  const copied = B.ok(await split(venue(), billId, venue().cookie), "Reopen bill");
  const newBillId = copied.json.billId as string;
  const copies = (await dishesOf(venue(), newBillId))
    .filter(({ name }) => name === "Burger")
    .map(({ id }) => id);
  // As a tenth given on the third burger once the second was taken off is held and recorded.
  const held = await inTx(venue(), (tx) => discountRowsHeldOn(tx, newBillId));
  expect(held.map(({ lineId, carvedFrom }) => [lineId, carvedFrom])).toEqual([
    [copies[2], copies[0]],
  ]);
  await B.payRest(newBillId, "53.35");
  expect(splitsOn(newBillId, copies)).toEqual([[[0, 2]]]);
});
