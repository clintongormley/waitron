import { bookingSlot } from "./testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { diningTables, withTransaction, workingOrders, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedBusinessDay,
  seedCashSale,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
  seedZone,
} from "@waitron/db/testing/seed.js";
import { listBookings } from "./booking-list.js";
import { getBooking } from "./bookings.js";
import { BOOKINGS_CUSTOMERS } from "./customer-bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookingTables, bookings } from "./schema/bookings.js";
import { fakeCore } from "./testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import "./errors.js";

const RECORDER = "cccccccc-0000-4000-8000-000000000004";
const { bookingRoom } = fakeCore({ nodeId: randomUUID() });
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
      ...(await bookingSlot(
        suite.db,
        values.bookingDate ?? "2026-12-14",
        values.bookingTime ?? "21:00:00",
      )),
      partySize: 4,
      contactName: "Marta Ruiz",
      contactPhone: "612 345 678",
      createdBy: RECORDER,
      ...values,
    })
    .returning({ id: bookings.id });
  return booking!.id;
}

it("keeps the original day of past and cancelled bookings when the day start changes", async () => {
  const fields = { bookingTime: "01:00:00", businessDay: "2026-12-13" };
  const past = await book(fields);
  const next = await book({ ...fields, bookingDate: "2026-12-15", businessDay: "2026-12-14" });
  const cancelled = await book({
    ...fields,
    bookingDate: "2026-12-15",
    businessDay: "2026-12-14",
    status: "cancelled",
  });
  await seedBusinessDay(suite.db, { timeZone: "UTC", dayCutover: "00:00" });
  await inTx((tx) => BOOKINGS_CUSTOMERS.refreshBusinessDays(tx, new Date("2026-12-14T12:00Z")));
  expect((await inTx((tx) => getBooking(tx, next)))?.businessDay).toBe("2026-12-15");
  expect((await inTx((tx) => getBooking(tx, past)))?.businessDay).toBe("2026-12-13");
  expect((await inTx((tx) => getBooking(tx, cancelled)))?.businessDay).toBe("2026-12-14");
});

it("gives a request still to come its new day when the day start changes", async () => {
  const id = await book({
    bookingDate: "2026-12-15",
    bookingTime: "01:00:00",
    businessDay: "2026-12-14",
    status: "requested",
  });
  await seedBusinessDay(suite.db, { timeZone: "UTC", dayCutover: "00:00" });
  await inTx((tx) => BOOKINGS_CUSTOMERS.refreshBusinessDays(tx, new Date("2026-12-14T12:00Z")));
  expect((await inTx((tx) => getBooking(tx, id)))?.businessDay).toBe("2026-12-15");
});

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
    status: "seated",
    notes: "Window",
    bookingTime: "21:30:00",
  });
  await suite.db.insert(bookingTables).values({ bookingId: later, tableId, position: 0 });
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
      tables: [],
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
      tables: [{ id: tableId, name: "Terrace 3" }],
    },
  ]);
  const listed = await inTx((tx) =>
    listBookings(tx, { date: "2026-12-14" }, fakeCore({ nodeId: randomUUID() }).bookingAdvances),
  );
  expect(listed).toContainEqual({ ...read[1], payments: [], lateAt: null });
});

it("gives nothing for an order without one", async () => {
  await book();
  const orderId = await seatedOrder();
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, [orderId]))).toEqual([]);
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.read(tx, []))).toEqual([]);
});

async function pay(bookingId: string, second = 0) {
  const { saleId } = await seedCashSale(suite.db);
  await suite.db.insert(bookingAdvances).values({
    createdAt: new Date(Date.UTC(2026, 11, 1, 10, 0, second)).toISOString(),
    bookingId,
    advanceSaleId: saleId,
    recordedBy: RECORDER,
    submissionId: randomUUID(),
    fingerprint: "seeded",
  });
  return saleId;
}

it("returns the stored business day's limits for a customer arriving after midnight", async () => {
  const id = await book({
    bookingDate: "2026-12-15",
    bookingTime: "01:00:00",
    businessDay: "2026-12-14",
  });
  const { found } = await inTx((tx) => BOOKINGS_CUSTOMERS.find(tx, [id]));
  expect(found).toMatchObject([
    {
      id,
      seatDay: {
        startAt: "2026-12-14T05:00:00.000Z",
        endAt: "2026-12-15T05:00:00.000Z",
      },
    },
  ]);
});

it("finds a booking by its own id or by a payment's sale, once, and gives it its payments as Bookings lists them", async () => {
  const [paid, unpaid] = [await book(), await book({ bookingTime: "22:00:00" })];
  const sales = [await pay(paid), await pay(paid, 1)];
  await pay(await book());
  const { bookingAdvances: core } = fakeCore({ nodeId: randomUUID() });
  await inTx(async (tx) => {
    const ids = [unpaid, paid, sales[1]!, randomUUID()];
    const { found, bookingOf } = await BOOKINGS_CUSTOMERS.find(tx, ids);
    expect(found.map(({ id }) => id)).toEqual([paid, unpaid]);
    expect(bookingOf).toEqual(new Map([[sales[1], paid]]));
    const given = await BOOKINGS_CUSTOMERS.withPayments(tx, found, core);
    expect(given.map(({ payments }) => payments.map(({ saleId }) => saleId))).toEqual([sales, []]);
    expect(await listBookings(tx, { date: "2026-12-14" }, core)).toEqual(
      expect.arrayContaining(
        given.map((row, i) => ({
          ...row,
          lateAt: ["2026-12-14T21:15:00.000Z", "2026-12-14T22:15:00.000Z"][i],
        })),
      ),
    );
    expect(await BOOKINGS_CUSTOMERS.find(tx, [sales[0]!])).toMatchObject({
      found: [{ id: paid }],
      bookingOf: new Map([[sales[0], paid]]),
    });
    expect(await BOOKINGS_CUSTOMERS.find(tx, [])).toEqual({ found: [], bookingOf: new Map() });
  });
});

const stored = async (id: string) => (await inTx((tx) => getBooking(tx, id)))!;

it("gives the bookings still to come among those named, the soonest first", async () => {
  const today = await book({ bookingDate: "2026-12-14" });
  const later = await book({ bookingDate: "2027-01-08" });
  const sooner = await book({ bookingDate: "2027-01-08", bookingTime: "13:00:00" });
  const sale = await pay(later);
  const others = [
    await book({ bookingDate: "2026-12-13" }),
    await book({ status: "seated", tabId: await seatedOrder() }),
    await book({ status: "cancelled" }),
  ];
  await book({ bookingDate: "2027-01-09" });
  const named = [...others, sale, today, sooner];
  const read = await inTx((tx) => BOOKINGS_CUSTOMERS.upcoming(tx, named, "2026-12-14"));
  expect(read.map(({ id }) => id)).toEqual([today, sooner, later]);
});

it("finds a guest's request with their details, but neither lists it as payable nor cancels it", async () => {
  const guest: Partial<typeof bookings.$inferInsert> = {
    source: "online",
    status: "requested",
    createdBy: null,
    email: "marta@example.com",
    language: "ca-ES",
    allergens: ["nuts"],
  };
  const id = await book(guest);
  await pay(id);
  const { found } = await inTx((tx) => BOOKINGS_CUSTOMERS.find(tx, [id]));
  expect(found).toMatchObject([{ id, ...guest }]);
  expect(await inTx((tx) => BOOKINGS_CUSTOMERS.upcoming(tx, [id], "2026-12-14"))).toEqual([]);
  await expect(cancel(id)).rejects.toMatchObject({ code: "booking.invalid_transition" });
});

it("changes only the fields given, asking whether the table is out on that day", async () => {
  const zone = await seedZone(suite.db, { name: "Terrace" });
  const [table] = await suite.db
    .insert(diningTables)
    .values({ zoneId: zone.id, label: "Terrace 3", onFloor: true })
    .returning({ id: diningTables.id });
  const id = await book({ notes: "Window" });
  const before = await stored(id);
  await inTx((tx) =>
    BOOKINGS_CUSTOMERS.change(tx, id, { partySize: 6 }, async () => undefined, bookingRoom),
  );
  expect(await stored(id)).toEqual({ ...before, partySize: 6 });

  const change = { tableId: table!.id, bookingTime: "20:30" };
  const refused = inTx((tx) =>
    BOOKINGS_CUSTOMERS.change(tx, id, change, async () => "Winter", bookingRoom),
  );
  await expect(refused).rejects.toMatchObject({
    code: "booking.table_off_layout",
    params: { field: "tableId", layoutName: "Winter" },
  });
  await inTx((tx) => BOOKINGS_CUSTOMERS.change(tx, id, change, async () => undefined, bookingRoom));
  expect(await stored(id)).toEqual({
    ...before,
    partySize: 6,
    tables: [{ id: table!.id, name: "Terrace 3" }],
    bookingTime: "20:30:00",
    arrivesAt: "2026-12-14T20:30:00.000Z",
    untilAt: "2026-12-14T22:30:00.000Z",
  });
});

it("refuses to change a booking whose guests have sat down", async () => {
  const id = await book({ status: "seated", tabId: await seatedOrder() });
  const before = await stored(id);
  const change = inTx((tx) =>
    BOOKINGS_CUSTOMERS.change(tx, id, { partySize: 6 }, async () => undefined, bookingRoom),
  );
  await expect(change).rejects.toMatchObject({
    code: "booking.invalid_transition",
    params: { bookingId: id },
  });
  expect(await stored(id)).toEqual(before);
});

const cancel = (id: string, core = fakeCore({ nodeId: randomUUID() }).bookingAdvances) =>
  inTx((tx) => BOOKINGS_CUSTOMERS.cancel(tx, id, core));

it("refuses to cancel one, and leaves the bill open", async () => {
  const tabId = await seatedOrder();
  const id = await book({ status: "seated", tabId });
  await expect(cancel(id)).rejects.toMatchObject({
    code: "booking.invalid_transition",
    params: { bookingId: id },
  });
  expect(await stored(id)).toMatchObject({ status: "seated", tabId });
  const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, tabId));
  expect(bill!.status).toBe("open");
});

it("refuses to cancel once an advance waits, also one paid since the window opened", async () => {
  const id = await book();
  const { bookingAdvances: core } = fakeCore({ nodeId: randomUUID() });
  const [seen] = await inTx(async (tx) =>
    BOOKINGS_CUSTOMERS.withPayments(tx, (await BOOKINGS_CUSTOMERS.find(tx, [id])).found, core),
  );
  expect(seen!.payments).toEqual([]);
  await pay(id);
  await expect(cancel(id, core)).rejects.toMatchObject({ code: "booking.payments_changed" });
  expect((await stored(id)).status).toBe("booked");
});

it("cancels when its only advance was refunded", async () => {
  const id = await book();
  const saleId = await pay(id);
  const fake = fakeCore({ nodeId: randomUUID() });
  const core = fake.bookingAdvances;
  await inTx(async (tx) => {
    const [payment] = await core.describeAdvances(tx, [saleId]);
    await core.creditBookingAdvances(tx, {
      saleIds: [saleId],
      payments: [{ saleId, amount: payment!.left!, invoiceNumber: payment!.invoiceNumber }],
      outcome: "given_back",
      authz: { managementSessionId: "m" },
      personId: RECORDER,
    });
  });
  await cancel(id, core);
  expect((await stored(id)).status).toBe("cancelled");
  expect(fake.credited).toHaveLength(1);
});

it("answers not found when it cancels a booking that is not there", async () => {
  const id = randomUUID();
  await expect(cancel(id)).rejects.toMatchObject({
    code: "booking.not_found",
    params: { bookingId: id },
  });
});
