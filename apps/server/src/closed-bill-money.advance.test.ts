import { listOrdersTablePage } from "./orders-list.js";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, statusOf } from "./testing/bill-venue.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const { seated, advance, cash } = advanceBills(() => advanceVenue);

it("counts an advance taken off a bill once, so €20 ahead and €30 by card pay a €50 bill", async () => {
  const billId = await seated("Salad bowl", "Salad bowl", "Small plate", "Small plate");
  await advance(billId, "20.00");
  const card = await cash(billId, "30.00", {
    method: "card",
    entry: "manual",
    tendered: undefined,
  });
  expect(card.status, JSON.stringify(card.json)).toBe(200);
  expect(await statusOf(venue(), billId)).toBe("settled");

  expect((await inTx(venue(), (tx) => closedBillMoney(tx, [billId]))).get(billId)).toEqual({
    kept: 3000,
    owed: 0,
  });
  const balance = await inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
  expect(balance).toMatchObject({
    total: "50.00",
    received: "50.00",
    outstanding: "0.00",
    overpaid: "0.00",
  });
  const page = await inTx(venue(), (tx) =>
    listOrdersTablePage(
      tx,
      { status: "all", scope: "all", dates: "any", credited: false, limit: 50, ids: [billId] },
      { page: 0, sortKey: "total", sortDirection: "ascending" },
    ),
  );
  expect(page.rows[0]!.total).toBe("50.00");
  const [ahead, byCard] = balance.payments;
  expect(ahead!.move).toEqual({ refusal: "bill.advance_not_moved" });
  expect(byCard!.move).toEqual({ refusal: "bill.payment_settled" });
});
