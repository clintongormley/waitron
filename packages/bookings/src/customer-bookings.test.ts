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

  const read = await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, [first, second, unbooked]));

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
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, [orderId]))).toEqual([]);
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, []))).toEqual([]);
});

async function pay(bookingId: string, purpose: "deposit" | "advance", second = 0) {
  const { saleId } = await seedCashSale(suite.db);
  await suite.db.insert(bookingAdvances).values({
    createdAt: new Date(Date.UTC(2026, 11, 1, 10, 0, second)).toISOString(),
    bookingId,
    advanceSaleId: saleId,
    recordedBy: RECORDER,
    submissionId: randomUUID(),
    fingerprint: "seeded",
    purpose,
  });
  return saleId;
}

it("finds a booking by its own id or by a payment's sale, once, with all its payments' sales", async () => {
  const [paid, unpaid] = [await book(), await book({ bookingTime: "22:00:00" })];
  const sales = [await pay(paid, "deposit"), await pay(paid, "advance", 1)];
  await pay(await book(), "deposit");
  const find = (...ids: string[]) => inTx((tx) => BOOKINGS_CUSTOMERS.find(tx, ids));

  expect(await find(paid, sales[1]!, unpaid, randomUUID())).toMatchObject([
    { id: paid, contactName: "Marta Ruiz", paymentSaleIds: sales },
    { id: unpaid, paymentSaleIds: [] },
  ]);
  expect(await find(sales[1]!)).toMatchObject([{ id: paid, paymentSaleIds: sales }]);
  expect(await find()).toEqual([]);
});

it("gives bookings their payments as Bookings lists them", async () => {
  const [paid, unpaid] = [await book(), await book({ bookingTime: "22:00:00" })];
  await pay(paid, "deposit");
  const { bookingAdvances: core } = fakeCore({ nodeId: randomUUID() });
  await inTx(async (tx) => {
    const found = await BOOKINGS_CUSTOMERS.find(tx, [unpaid, paid]);
    const given = await BOOKINGS_CUSTOMERS.withPayments(tx, found, core);
    const listed = await listBookings(tx, { date: "2026-12-14" }, core);
    expect(given.map(({ payments }) => payments)).toEqual(listed.map(({ payments }) => payments));
    expect(given).toMatchObject([
      { id: paid, payments: [{ purpose: "deposit" }] },
      { id: unpaid, payments: [] },
    ]);
  });
});
