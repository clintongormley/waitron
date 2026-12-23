import { expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { provisionBillVenue, seatedWith, takeCashContribution } from "./testing/bill-venue.js";
import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { guestBillBalance } from "./guest-table.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

it("shows only the guest balance, separating money taken from money awaiting a card answer", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tabId: billId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, billId, "3.50");
  await seedPendingCardPayment(db, billId);
  await setTipsForTest(db, true);
  const bill = { billId, number: 1, name: null };
  expect(await db.withReadTransaction((tx) => guestBillBalance(tx, bill, new Date()))).toEqual({
    ...bill,
    total: "20.00",
    paid: "3.50",
    waiting: "0.01",
    owed: "16.49",
    tips: { percents: [5, 10, 15] },
    split: null,
    payments: [],
  });
});
