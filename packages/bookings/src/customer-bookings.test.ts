import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { diningTables, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedCashSale,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
  seedZone,
} from "@waitron/db/testing/seed.js";
import { listBookings } from "./bookings.js";
import { BOOKINGS_CUSTOMERS } from "./customer-bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";
import { fakeCore } from "./testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import "./errors.js";

const RECORDER = "cccccccc-0000-4000-8000-000000000004";
const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
const inTx = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);

beforeEach(async () => {
  await seedVenue(suite.db);
  await seedPerson(suite.db, { id: RECORDER });
});

async function book(values: Partial<typeof bookings.$inferInsert> = {}): Promise<string> {
  const [booking] = await suite.db
    .insert(bookings)
    .values({
      bookingDate: "2026-12-14",
      bookingTime: "21:00:00",
      partySize: 4,
      contactName: "Marta Ruiz",
      contactPhone: "612 345 678",
      createdBy: RECORDER,
      ...values,
    })
    .returning({ id: bookings.id });
  return booking!.id;
}

const seatedOrder = async () => (await inTx((tx) => seedWorkingOrder(tx))).id;

it("gives the bookings of the orders named, as Bookings lists them, and of no other", async () => {
  const zone = await seedZone(suite.db, { name: "Terrace" });
  const [table] = await suite.db
    .insert(diningTables)
    .values({ zoneId: zone.id, label: "Terrace 3" })
    .returning({ id: diningTables.id });
  const tableId = table!.id;
  const [first, second, unbooked] = [await seatedOrder(), await seatedOrder(), await seatedOrder()];
  const later = await book({
    tabId: first,
    tableId,
    status: "seated",
    notes: "Window",
    bookingTime: "21:30:00",
  });
  const earlier = await book({ tabId: second, status: "cancelled", contactPhone: null });
  await book({ tabId: await seatedOrder(), status: "seated" });
  await book();

  const read = await inTx((tx) =>
    BOOKINGS_CUSTOMERS.read(tx, { orderIds: [first, second, unbooked] }),
  );

  expect(read).toMatchObject([
    {
      id: earlier,
      tabId: second,
      status: "cancelled",
      contactPhone: null,
      tableId: null,
      tableName: null,
    },
    {
      id: later,
      tabId: first,
      status: "seated",
      contactName: "Marta Ruiz",
      contactPhone: "612 345 678",
      partySize: 4,
      bookingDate: "2026-12-14",
      bookingTime: "21:30:00",
      notes: "Window",
      tableId,
      tableName: "Terrace 3",
    },
  ]);
  const listed = await inTx((tx) =>
    listBookings(tx, { date: "2026-12-14" }, fakeCore({ nodeId: randomUUID() }).bookingAdvances),
  );
  expect(listed).toContainEqual({ ...read[1], payments: [] });
});

it("gives nothing for an order without one", async () => {
  await book();
  const orderId = await seatedOrder();
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, { orderIds: [orderId] }))).toEqual([]);
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, { orderIds: [] }))).toEqual([]);
});

it("gives bookings by their own ids, whether or not their guests sat down", async () => {
  const booked = await book();
  await book();
  expect(
    await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, { bookingIds: [booked, randomUUID()] })),
  ).toMatchObject([{ id: booked, tabId: null, status: "booked" }]);
});

it("gives each booking its own payments, the first recorded first", async () => {
  const [paid, unpaid, other] = [await book(), await book(), await book()];
  const pay = async (bookingId: string, purpose: "deposit" | "advance", minute: number) => {
    const { saleId } = await seedCashSale(suite.db);
    await suite.db.insert(bookingAdvances).values({
      bookingId,
      advanceSaleId: saleId,
      recordedBy: RECORDER,
      submissionId: randomUUID(),
      fingerprint: "seeded",
      purpose,
      createdAt: `2026-12-01T10:0${minute}:00.000Z`,
    });
    return saleId;
  };
  const second = await pay(paid, "advance", 2);
  const first = await pay(paid, "deposit", 1);
  await pay(other, "deposit", 0);

  const payments = await inTx((tx) =>
    BOOKINGS_CUSTOMERS.payments(
      tx,
      [paid, unpaid],
      fakeCore({ nodeId: randomUUID() }).bookingAdvances,
    ),
  );

  expect([...payments.keys()]).toEqual([paid]);
  expect(payments.get(paid)).toMatchObject([
    { saleId: first, purpose: "deposit", waiting: true },
    { saleId: second, purpose: "advance", waiting: true },
  ]);
});
