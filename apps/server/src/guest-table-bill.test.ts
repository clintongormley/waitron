import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import { setMenuBill, setupSetMenuReaders } from "./testing/set-menu-readers-fixture.js";
import { expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  customerNameOf,
  provisionBillVenue,
  seatedHeldWith,
  seatedWith,
  takeCashContribution,
} from "./testing/bill-venue.js";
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
  expect(
    await db.withReadTransaction((tx) => guestBillBalance(tx, bill, new Date(), venue.zoneId)),
  ).toEqual({
    ...bill,
    setMenus: [],
    courses: [
      {
        courseId: null,
        name: "",
        after: null,
        dishes: [
          {
            lineId: expect.any(String),
            name: customerNameOf("Octopus"),
            choices: [],
            quantity: 1,
            price: "20.00",
            state: "sent",
            mine: false,
            canChange: false,
            moveTo: [],
            money: "owed",
            setMenu: null,
            menuItemId: venue.offerFor("Octopus"),
            variantId: null,
            options: [],
            extras: [],
          },
        ],
      },
    ],
    total: "20.00",
    paid: "3.50",
    waiting: "0.01",
    owed: "16.49",
    tips: { percents: [5, 10, 15] },
    split: null,
    payments: [],
  });
});

it("keeps a held dish separate from dishes sent without a kitchen screen", async () => {
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedHeldWith(venue, "Small beer");
  const bill = { billId, number: 1, name: null };
  expect(
    await suite.db.withReadTransaction((tx) =>
      guestBillBalance(tx, bill, new Date(), venue.zoneId),
    ),
  ).toMatchObject({
    courses: [{ dishes: [{ state: "held", name: customerNameOf("Small beer") }] }],
  });
});

it("shows the set price once and links its dish to that set", async () => {
  const fixture = await setupSetMenuReaders(suite.db);
  const { billId, menuLineId, dishId, partyId } = await setMenuBill(fixture);
  await saveSetMenuDraft(
    fixture.venue,
    { partyId, tabId: billId },
    {
      menuItemId: fixture.venue.item("Burger"),
      quantity: "1",
    },
  );
  const bill = { billId, number: 1, name: null };
  expect(
    await suite.db.withReadTransaction((tx) =>
      guestBillBalance(tx, bill, new Date(), fixture.venue.tables.zoneId),
    ),
  ).toMatchObject({
    total: "14.00",
    setMenus: [{ id: menuLineId, name: "Daily menu", price: "14.00" }],
    courses: [{ dishes: [{ lineId: dishId, setMenu: menuLineId, price: "0.00" }] }],
  });
});

it.each(["paid", "being_paid"])("shows a fully covered dish as %s", async (money) => {
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, billId, money === "paid" ? "20.00" : "19.99");
  if (money === "being_paid") await seedPendingCardPayment(suite.db, billId);
  const bill = { billId, number: 1, name: null };
  expect(
    await suite.db.withReadTransaction((tx) =>
      guestBillBalance(tx, bill, new Date(), venue.zoneId),
    ),
  ).toMatchObject({
    owed: "0.00",
    courses: [{ dishes: [{ money }] }],
  });
});
