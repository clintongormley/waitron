import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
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
  ["5.00 off the bill", "19.14", { action: "discount_amount", amount: "5.00" }, false],
  ["no money off", "22.00", null, false],
] as const)(
  "Reopen bill after a dish with %s was taken off does not charge it again",
  async (_, owed, ask, onBurger) => {
    const billId = await B.takeawayOf(["Burger", "1"], ["Bottle of wine", "1"]);
    if (ask !== null)
      await B.adjust(billId, onBurger ? (await B.dish(billId, "Burger")).id : null, ask);
    await B.servedAndPrinted(billId);
    await B.reopen(billId);
    await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo);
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
