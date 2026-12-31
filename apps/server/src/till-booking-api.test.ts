import { readBillEditState } from "./bill-editing.js";
import { compWholeBill } from "./testing/cancel-line.js";
import { readPendingDiscounts } from "@waitron/adjustments";
import { joinTables } from "./testing/table-action-fixture.js";
import {
  bookingSlot,
  keptFor,
  paintDay,
  seedBooking,
  type BookingSeed,
} from "@waitron/bookings/testing/booking-slot.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { confineTo } from "./testing/session-holding.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { createPartyBill } from "./parties.js";
import { clockAt, deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { guestBillBalance } from "./guest-table.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { bookingAdvanceServices } from "./booking-advance.js";
import { bookingReleaseDetail } from "./booking-release.js";
import { BOOKINGS_CUSTOMERS, bookingTables, bookings } from "@waitron/bookings";
import { seedZone } from "@waitron/db/testing/seed.js";
import {
  departments,
  readVenueClock,
  refunds,
  invoiceSeries,
  printJobs,
  ticketItems,
  invoiceCorrections,
  taxpayer,
  captureError,
  triggerRaised,
  billPayments,
  parties,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createPinThrottle,
  loginWithPin,
  registerModulePermissions,
  tillSessions,
} from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import * as advances from "./bill-advances.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import {
  AppError,
  businessDayAt,
  addDay,
  formatClockTime,
  saleId as brandSaleId,
} from "@waitron/shared";
import { ALL_MODULE_PERMISSIONS } from "./modules.js";
import * as pinCheck from "./pin-check-ahead.js";
import {
  cashPayment,
  inTx,
  partyRevisionOf,
  refundAsManager,
  seatedWith,
  statusOf,
  send,
  strandedPending,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  billRevisionOf,
  finishTable,
  balanceOf,
  printed,
  payInCash,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { createTable, switchOff } from "./testing/live-table.js";
import {
  onlyCounter,
  parked,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { SESSION_COOKIE } from "./till-session.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let venue: OrderVenue;
let terrace: string;
let day: string;
beforeAll(() => registerModulePermissions(ALL_MODULE_PERMISSIONS));
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
  day = addDay(venueToday(), 1);
  terrace = await table("Terrace 3", venue.zoneId);
});

const table = async (label: string, zoneId: string) =>
  (await inTx(venue, (tx) => createTable(tx, { label, zoneId }))).id;

const book = (values: Partial<BookingSeed> = {}) =>
  inTx(venue, async (tx) => {
    return seedBooking(tx, {
      ...(await bookingSlot(tx, values.bookingDate ?? day, values.bookingTime ?? "21:00:00")),
      partySize: 4,
      contactName: "Marta Ruiz",
      contactPhone: "612 345 678",
      notes: "Window",
      tableId: terrace,
      createdBy: venue.adminId,
      ...values,
    });
  });
const stored = async (id: string) => {
  const [row] = await suite.db.select().from(bookings).where(eq(bookings.id, id));
  const held = await suite.db.select().from(bookingTables).where(eq(bookingTables.bookingId, id));
  return { ...row!, tableId: held[0]?.tableId ?? null };
};

const deposit = (bookingId: string) =>
  issueBookingPayment(
    { venue },
    { bookingId, tableId: terrace, day: venueToday() },
    { invoice: "ticket", amount: "40.00" },
  );

const approve = (pin = "1234") => ({ override: { personId: venue.adminId, pin } });
const read = (id: string) => send(venue.app, venue.cookie, "GET", `/api/bookings/${id}`);
const change = (id: string, body: object, cookie = venue.cookie) =>
  send(venue.app, cookie, "PATCH", `/api/bookings/${id}`, body);
const cancel = (id: string, body: object = approve(), cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/bookings/${id}/cancel`, body);

const refused = (status: number, code: string, params: object = {}) => ({
  status,
  json: { code, params },
});

it("shows only the chosen table's live bookings that day, within the till's zones", async () => {
  const id = await book();
  const free = await book({ tableId: null });
  await book({ bookingDate: addDay(day, 1) });
  await book({ status: "cancelled" });
  await book({ status: "completed" });
  await book({ status: "seated", contactName: "Jo" });
  const list = () => read(`${id}/also-booked?tableId=${terrace}&date=${day}`);
  await book({ bookingTime: "14:00:00", contactName: "Ron", partySize: 6 });
  expect(await list()).toEqual({
    status: 200,
    json: [
      { time: "14:00", guestName: "Ron", partySize: 6 },
      { time: "21:00", guestName: "Jo", partySize: 4 },
    ],
  });
  await onlyCounter(venue);
  expect(await list()).toEqual(refused(404, "booking.not_found", { bookingId: id }));
  const near = await table("Counter", venue.counterZone);
  const atCounter = (key: string) => read(`${key}/also-booked?tableId=${near}&date=${day}`);
  expect(await atCounter(id)).toEqual(refused(404, "booking.not_found", { bookingId: id }));
  expect((await atCounter(randomUUID())).status).toBe(404);
  expect(await atCounter(free)).toEqual({ status: 200, json: [] });
  expect((await read(`${free}/also-booked?tableId=${terrace}&date=${day}`)).status).toBe(403);
});

it("lists other bookings on the current group once each, or just on a replacement table", async () => {
  const other = await table("Terrace 4", venue.zoneId);
  const id = await book();
  const both = await book({ contactName: "Jo" });
  await suite.db
    .insert(bookingTables)
    .values([id, both].map((bookingId) => ({ bookingId, tableId: other, position: 1 })));
  await book({ contactName: "Ron", tableId: other, bookingTime: "14:00:00" });
  await book({ contactName: "Sue", bookingTime: "19:00:00" });
  const list = async (tableId: string) =>
    (await read(`${id}/also-booked?tableId=${tableId}&date=${day}`)).json;
  const ron = { time: "14:00", guestName: "Ron", partySize: 4 };
  const jo = { time: "21:00", guestName: "Jo", partySize: 4 };
  expect(await list(terrace)).toEqual([ron, { time: "19:00", guestName: "Sue", partySize: 4 }, jo]);
  expect(await list(other)).toEqual([ron, jo]);
  expect((await read(`${id}/also-booked?tableId=${terrace}&date=${day}&single=true`)).json).toEqual(
    [{ time: "19:00", guestName: "Sue", partySize: 4 }, jo],
  );
});

it("can keep just the first table of a pair when explicitly chosen", async () => {
  const id = await book();
  const other = await table("Terrace 4", venue.zoneId);
  await suite.db.insert(bookingTables).values({ bookingId: id, tableId: other, position: 1 });
  expect((await change(id, { tableId: terrace, single: true, ...approve() })).status).toBe(204);
  expect((await read(id)).json).toMatchObject({
    booking: { tables: [{ id: terrace, name: "Terrace 3" }] },
  });
});

it("names an automatic choice and a nonstandard end in venue time", async () => {
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid" });
  const id = await book({
    chosenBy: "waitron",
    arrivesAt: "2027-01-09T20:00:00.000Z",
    untilAt: "2027-01-09T22:30:00.000Z",
  });
  expect((await read(id)).json).toMatchObject({ booking: { chosenBy: "waitron", until: "23:30" } });
});

it("names no end for the stay painted at the arrival, and names two hours there", async () => {
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid" });
  const bookingDate = "2027-01-09";
  const at = { bookingDate, arrivesAt: "2027-01-09T20:00:00.000Z" };
  const usual = await book({ ...at, untilAt: "2027-01-09T21:30:00.000Z" });
  const longer = await book({ ...at, untilAt: "2027-01-09T22:00:00.000Z" });
  const { departmentId } = await stored(usual);
  await inTx(venue, (tx) =>
    paintDay(tx, departmentId, bookingDate, { "20:00-23:00": keptFor(90) }),
  );
  expect((await read(usual)).json).not.toHaveProperty("booking.until");
  expect((await read(longer)).json).toMatchObject({ booking: { until: "23:00" } });
});

it("everybody reads name, phone and note, the payments, and who may approve a change", async () => {
  const id = await book();
  const saleId = await deposit(id);
  const { status, json } = await read(id.toUpperCase());
  expect(status, JSON.stringify(json)).toBe(200);
  expect(json).toEqual({
    booking: {
      id,
      bookingDate: day,
      chosenBy: "person",
      paymentDay: false,
      bookingTime: "21:00:00",
      partySize: 4,
      contactName: "Marta Ruiz",
      contactPhone: "612 345 678",
      notes: "Window",
      tables: [{ id: terrace, name: "Terrace 3" }],
      status: "booked",
      payments: [
        expect.objectContaining({
          saleId,
          total: "40.00",
          waiting: true,
          left: "40.00",
        }),
      ],
    },
    authorizers: expect.arrayContaining([expect.objectContaining({ personId: venue.adminId })]),
  });
  expect(json).not.toHaveProperty("booking.payments.0.purpose");
  expect(JSON.stringify(json.authorizers)).not.toContain(venue.operatorId);
});

it("answers not found for an id that is no booking's, a payment's sale included", async () => {
  const saleId = await deposit(await book());
  for (const id of [randomUUID(), saleId]) {
    const missing = refused(404, "booking.not_found", { bookingId: id });
    expect(await read(id)).toEqual(missing);
    expect(await change(id, { partySize: 6, ...approve() })).toEqual(missing);
    expect(await cancel(id)).toEqual(missing);
  }
  expect((await read("not-an-id")).status).toBe(400);
});

it("keeps an unplanned table for staff alone until it leaves service", async () => {
  const id = await book({ tableId: null, chosenBy: "waitron" });
  expect((await change(id, { partySize: 1, ...approve() })).status).toBe(204);
  expect((await stored(id)).tableId).toBeNull();
  expect((await change(id, { tableId: terrace, ...approve() })).status).toBe(204);
  expect(await stored(id)).toMatchObject({ tableId: terrace, chosenBy: "person" });
  await switchOff(suite, terrace);
  const other = await book({ tableId: null });
  expect((await change(other, { partySize: 2, ...approve() })).status).toBe(204);
  expect((await stored(id)).tableId).toBeNull();
});

it("rechecks the remaining bookings on that day after a till cancellation", async () => {
  const waiting = await book();
  await switchOff(suite, terrace);
  const id = await book({ tableId: null });
  expect((await cancel(id)).status).toBe(204);
  expect((await stored(waiting)).tableId).toBeNull();
});

it("without the permission, nothing changes until an approver's PIN", async () => {
  const id = await book();
  const before = await stored(id);
  const denied = expect.objectContaining({ status: 403 });
  for (const act of [
    (body: object) => change(id, { partySize: 6, ...body }),
    (body: object) => cancel(id, body),
  ]) {
    const none = await act({});
    expect(none).toEqual(denied);
    expect(none.json.code).toBe("authorization.not_permitted");
    expect(await act(approve("9999"))).toMatchObject(refused(401, "pin.invalid"));
    const own = { override: { personId: venue.operatorId, pin: "5555" } };
    expect((await act(own)).json.code).toBe("authorization.not_permitted");
    expect(await stored(id)).toEqual(before);
  }
  expect((await change(id, { partySize: 6, ...approve() })).status).toBe(204);
  expect((await cancel(id)).status).toBe(204);
  expect(await stored(id)).toEqual({ ...before, partySize: 6, status: "cancelled" });
});

it("a manager signed in needs no PIN", async () => {
  const id = await book();
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.device2Id, personId: venue.adminId, pin: "1234" }),
  );
  const cookie = [`${SESSION_COOKIE}=${token}`, ...venue.cookie2.split("; ").slice(1)].join("; ");
  expect((await change(id, { partySize: 6 }, cookie)).status).toBe(204);
  expect((await cancel(id, {}, cookie)).status).toBe(204);
  expect(await stored(id)).toMatchObject({ partySize: 6, status: "cancelled" });
});

it("stops taking PINs after too many wrong ones", async () => {
  const id = await book();
  const app = venue.appWith({ pinThrottle: createPinThrottle({ now: () => 0 }) });
  const path = `/api/bookings/${id}`;
  const wrong = () => send(app, venue.cookie, "POST", `${path}/cancel`, approve("9999"));
  let answer = await wrong();
  for (let tries = 0; tries < 20 && answer.status === 401; tries++) answer = await wrong();
  expect(answer.json.code).toBe("pin.throttled");
  const right = await send(app, venue.cookie, "PATCH", path, { partySize: 6, ...approve() });
  expect(right.json.code).toBe("pin.throttled");
  expect(await stored(id)).toMatchObject({ partySize: 4, status: "booked" });
});

it("hides another department's booking without a table on every till route", async () => {
  const [other] = await suite.db
    .insert(departments)
    .values({ name: "Roof", tradingName: "Roof" })
    .returning();
  const id = await book({ departmentId: other!.id, tableId: null });
  await onlyCounter(venue);
  const missing = refused(404, "booking.not_found", { bookingId: id });
  const near = await table("Counter", venue.counterZone);
  expect(await read(id)).toEqual(missing);
  expect(await read(`${id}/also-booked?tableId=${near}&date=${day}`)).toEqual(missing);
  expect(await change(id, { partySize: 6, ...approve() })).toEqual(missing);
  expect(await cancel(id)).toEqual(missing);
  expect(await stored(id)).toMatchObject({ status: "booked", partySize: 4 });
});

it("hides a booking when only its second table is outside the profile", async () => {
  const id = await book({ tableId: await table("Bar 1", venue.counterZone) });
  await suite.db.insert(bookingTables).values({ bookingId: id, tableId: terrace, position: 1 });
  await onlyCounter(venue);
  expect(await read(id)).toEqual(refused(404, "booking.not_found", { bookingId: id }));
});

it("refuses a table outside the zones, now or chosen", async () => {
  const hidden = await book();
  const free = await book({ tableId: null });
  await onlyCounter(venue);
  const outside = refused(403, "service_zone.not_allowed", { zoneId: venue.zoneId });
  const missing = refused(404, "booking.not_found", { bookingId: hidden });
  expect(await read(hidden)).toEqual(missing);
  expect(await change(hidden, { partySize: 6, ...approve() })).toEqual(missing);
  expect(await change(hidden, { tableId: null, ...approve() })).toEqual(missing);
  expect(await cancel(hidden)).toEqual(missing);
  expect(await change(free, { tableId: terrace, ...approve() })).toEqual(outside);
  expect(await stored(hidden)).toMatchObject({ partySize: 4, status: "booked", tableId: terrace });
  expect((await stored(free)).tableId).toBeNull();

  const near = await table("Bar 1", venue.counterZone);
  expect((await read(free)).status).toBe(200);
  expect((await change(free, { tableId: near, ...approve() })).status).toBe(204);
  expect((await cancel(free)).status).toBe(204);
  expect(await stored(free)).toMatchObject({ tableId: near, status: "cancelled" });
});

it.each([
  [
    "a booking moved to a hidden table",
    "booking.not_found",
    (tx: Transaction, id: string) =>
      tx.insert(bookingTables).values({ bookingId: id, tableId: terrace, position: 0 }),
  ],
  [
    "a session that ended",
    "session.required",
    (tx: Transaction) => tx.update(tillSessions).set({ endedAt: new Date().toISOString() }),
  ],
] as const)("refuses %s while the PIN was checked", async (_what, code, meanwhile) => {
  const id = await book({ tableId: null });
  await onlyCounter(venue);
  const ahead = pinCheck.withPinCheckAhead;
  const spy = vi.spyOn(pinCheck, "withPinCheckAhead").mockImplementation(async (...args) => {
    await inTx(venue, async (tx) => {
      await meanwhile(tx, id);
    });
    return ahead(...args);
  });
  try {
    expect((await cancel(id)).json.code).toBe(code);
  } finally {
    spy.mockRestore();
  }
  expect((await stored(id)).status).toBe("booked");
});

it("keeps the original booking when the new minute is skipped", async () => {
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid" });
  const id = await book();
  const before = await stored(id);
  expect(
    await change(id, { bookingDate: "2027-03-28", bookingTime: "02:30", ...approve() }),
  ).toEqual(refused(400, "booking.invalid", { field: "bookingTime" }));
  expect(await stored(id)).toEqual(before);
});

it("changes only what was sent, a date and its time together", async () => {
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid" });
  const first = "2026-12-23";
  const later = "2026-12-30";
  const id = await book({ bookingDate: first });
  const before = await stored(id);
  const other = await table("Terrace 4", venue.zoneId);
  for (const [sent, written] of [
    [{ partySize: 6 }, { partySize: 6 }],
    [
      { bookingDate: later, bookingTime: "21:00" },
      {
        bookingDate: later,
        businessDay: later,
        arrivesAt: "2026-12-30T20:00:00.000Z",
        untilAt: "2026-12-30T22:00:00.000Z",
      },
    ],
    // Sent from a screen that still shows the first day.
    [
      { bookingDate: first, bookingTime: "19:30" },
      {
        bookingDate: first,
        bookingTime: "19:30:00",
        businessDay: first,
        arrivesAt: "2026-12-23T18:30:00.000Z",
        untilAt: "2026-12-23T20:30:00.000Z",
      },
    ],
    [{ tableId: other }, { tableId: other }],
    [{ tableId: null }, { tableId: null, chosenBy: "waitron" }],
  ] as const) {
    expect(await change(id, { ...sent, ...approve() })).toMatchObject({ status: 204 });
    expect(await stored(id)).toEqual(Object.assign(before, written));
  }
});

it("refuses a change that holds nothing, or something no booking can be", async () => {
  const id = await book();
  const before = await stored(id);
  for (const [sent, field] of [
    [{}, "patch"],
    [{ contactName: "Bo Li" }, "patch"],
    [{ partySize: 0 }, "partySize"],
    [{ partySize: 1000 }, "partySize"],
    [{ bookingDate: "2027-02-30", bookingTime: "19:30" }, "bookingDate"],
    [{ bookingDate: day, bookingTime: "25:00" }, "bookingTime"],
    [{ bookingDate: addDay(day, 7), partySize: 6 }, "bookingTime"],
    [{ bookingTime: "19:30", partySize: 6 }, "bookingDate"],
    [{ tableId: "Terrace" }, "tableId"],
  ] as const)
    expect(await change(id, { ...sent, ...approve() })).toEqual(
      refused(400, "management.request_invalid", { field }),
    );
  const tableId = randomUUID();
  expect(await change(id, { tableId, ...approve() })).toEqual(
    refused(400, "table.not_found", { tableId }),
  );
  expect(await stored(id)).toEqual(before);
});

it("refuses to change or cancel a booking whose guests have sat down, and leaves their bill", async () => {
  const party = await seatedWith(venue, TORTE);
  const id = await book({ tableId: party.tableId, tabId: party.tabId, status: "seated" });
  const before = await stored(id);
  const over = refused(409, "booking.invalid_transition", { bookingId: id });
  expect(await change(id, { partySize: 6, ...approve() })).toEqual(over);
  expect(await cancel(id)).toEqual(over);
  expect(await stored(id)).toEqual(before);
  const [bill] = await suite.db
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.id, party.tabId));
  expect(bill!.status).toBe("open");
});

it("refuses to cancel while a payment waits, also one paid since the read, and credits nothing", async () => {
  const id = await book();
  expect((await read(id)).json.booking).toMatchObject({ payments: [] });
  await deposit(id);
  const filed = await suite.db.select({ id: sales.id }).from(sales);
  expect(await cancel(id)).toEqual(refused(409, "booking.payments_changed"));
  expect((await stored(id)).status).toBe("booked");
  expect(await suite.db.select({ id: sales.id }).from(sales)).toEqual(filed);
});

it.each(["kept", "given_back"] as const)(
  "cancels when its only payment was %s",
  async (outcome) => {
    const id = await book();
    const { credit } = bookingPaymentCredit(
      () => venue,
      () => venue.adminDashboard.split("=")[1]!,
    );
    await credit([await deposit(id)], { outcome });
    expect((await cancel(id)).status).toBe(204);
    expect((await stored(id)).status).toBe("cancelled");
  },
);

it.each([
  ["21:00:00", [0, -3], -2],
  ["00:30:00", [1, -2], 0],
] as const)(
  "checks the business day of a %s booking before cutover",
  async (bookingTime, denied, allowed) => {
    await seedBusinessDay(suite.db, { dayCutover: "15:00" });
    const { partyId, revision, tabId } = await seatedWith(venue);
    for (const offset of [...denied, allowed]) {
      const id = await book({ bookingDate: addDay(venueToday(), offset), bookingTime });
      expect
        .soft((await read(id)).json)
        .toMatchObject({ booking: { paymentDay: offset === allowed } });
      const answer = await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
        submissionId: randomUUID(),
        workingOrderId: tabId,
        revision: await billRevisionOf(venue, tabId),
        partyId,
        expectedPartyRevision: revision,
        payments: [{ saleId: await deposit(id), left: "40.00" }],
      });
      if (offset === allowed) expect(answer.status).toBe(200);
      else expect(answer).toEqual(refused(409, "booking.invalid_transition", { bookingId: id }));
    }
  },
);

it.each(["open", "placed"])("completes paying bookings at close (%s Counter)", async (state) => {
  const today = addDay(venueToday(), -1);
  const counter = await parked(venue, TORTE);
  if (state === "placed")
    await placeOrder(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      counter,
      venue.operatorId,
    );
  const party = await seatedWith(venue, TORTE);
  const host = await book({ status: "seated", tableId: party.tableId, tabId: party.tabId });
  async function assign(
    billId: string,
    target: object,
    bookingDate = today,
    applied = [100],
    bookingTime = "21:00:00",
  ) {
    const bookingId = await book({ bookingDate, bookingTime });
    const sale = await issueBookingPayment(
      { venue },
      { bookingId, tableId: terrace, day: venueToday() },
      { invoice: "ticket", amount: "1.00" },
    );
    const page = await send(venue.app, venue.cookie, "GET", "/api/transactions?type=open");
    expect(page.json.rows).toContainEqual(
      expect.objectContaining({
        bill: expect.objectContaining({
          workingOrderId: billId,
          revision: await billRevisionOf(venue, billId),
          ...target,
        }),
      }),
    );
    const body = {
      submissionId: randomUUID(),
      workingOrderId: billId,
      revision: await billRevisionOf(venue, billId),
      ...target,
      payments: [{ saleId: sale, left: "1.00" }],
    };
    const put = () =>
      send(venue.app, venue.cookie, "POST", `/api/bookings/${bookingId}/assign`, body);
    const result = await put();
    expect(result).toEqual({ status: 200, json: { workingOrderId: billId } });
    expect(await put()).toEqual(result);
    expect(
      await suite.db
        .select({ applied: billPayments.applied })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, billId)),
    ).toEqual(applied.map((amount) => ({ applied: amount })));
    expect(await stored(bookingId)).toMatchObject({ status: "booked", tabId: null });
    return bookingId;
  }
  const deferred = await parked(venue, TORTE);
  const debtor = await assign(deferred, {});
  const kit = deferredCloseKit(venue, venue.zoneId);
  await kit.close(await kit.requestFor(deferred, "18.00", null));
  expect((await read(debtor)).json.booking).toHaveProperty("payments.0.usedOn", { table: null });
  const guest = await assign(party.tabId, {
    partyId: party.partyId,
    expectedPartyRevision: party.revision,
  });
  const walkIn = await assign(counter, {});
  const early = await assign(counter, {}, venueToday(), [100, 100], "00:30:00");
  const future = await assign(counter, {}, venueToday(), [100, 100, 100]);
  expect(await statusOf(venue, counter)).toBe(state);
  async function settle(billId: string) {
    const answer = await cashPayment(venue, venue.cookie, billId, "20.00");
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  }
  await seedBusinessDay(suite.db, { dayCutover: "15:00" });
  await settle(counter);
  expect.soft((await stored(early)).status).toBe("completed");
  expect.soft((await stored(future)).status).toBe("booked");
  expect.soft((await stored(walkIn)).status).toBe("completed");
  expect((await stored(guest)).status).toBe("booked");
  await settle(party.tabId);
  const [bill] = await inTx(venue, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, party.tabId)),
  );
  expect((await read(guest)).json.booking).toMatchObject({
    payments: [{ usedOn: { paidTime: formatClockTime(bill!.settledAt!, "Europe/Madrid") } }],
  });
  const tomorrow = venue.appAt(clockAt(Date.parse(bill!.settledAt!) + 86400000));
  const later = await send(tomorrow, venue.cookie, "GET", `/api/bookings/${guest}`);
  expect(later.json.booking).toHaveProperty("payments.0.usedOn.paidDay", "yesterday");
  expect((await stored(guest)).status).toBe("completed");
  expect(await stored(host)).toMatchObject({ status: "seated", tabId: party.tabId });
});

it.each(["bill.other_party", "order.payment_in_flight"])(
  "refuses booking assignment with %s",
  async (code) => {
    const party = await seatedWith(venue, TORTE);
    const workingOrderId =
      code === "bill.other_party" ? (await seatedWith(venue, TORTE)).tabId : party.tabId;
    if (code === "order.payment_in_flight") await strandedPending(venue, workingOrderId, 1800);
    const id = await book({ bookingDate: venueToday() });
    const payments = [{ saleId: await deposit(id), left: "40.00" }];
    const answer = await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      workingOrderId,
      revision: await billRevisionOf(venue, workingOrderId),
      partyId: party.partyId,
      expectedPartyRevision: party.revision,
      payments,
    });
    expect(answer).toEqual(refused(409, code, { workingOrderId }));
  },
);

it("keeps the original Dashboard choices separate from another booking on the bill", async () => {
  const { tabId } = await seatedWith(venue, TORTE);
  const bookingId = await book();
  const other = await book();
  const first = await deposit(bookingId);
  const second = await deposit(bookingId);
  const services = bookingAdvanceServices(venue.cfg, {
    ...venue,
    admission: testTradingAdmission(),
  });
  const put = (saleIds: string[]) =>
    inTx(venue, (tx) => services.applySeatedAdvances(tx, tabId, venue.adminId, saleIds));
  const detail = (id: string) =>
    inTx(venue, (tx) => bookingReleaseDetail(tx, BOOKINGS_CUSTOMERS, tabId, id));
  const changed = { code: "booking.payments_changed" };
  await expect(detail(bookingId)).rejects.toMatchObject(changed);
  await put([first, second]);
  const rows = await suite.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, tabId));
  const choices = [first, second].map((advanceSaleId) => {
    const row = rows.find((p) => p.fingerprint === `booking_advance:${advanceSaleId}:take`)!;
    return {
      advanceSaleId,
      billPaymentId: row.id,
      applied: 4000,
      requestedBy: venue.adminId,
      source: "dashboard",
      deviceId: null,
      receivedAt: row.receivedAt,
    };
  });
  const saved = await detail(bookingId);
  expect(saved.bookingId).toBe(bookingId);
  expect(saved.payments).toHaveLength(2);
  expect(saved.payments).toEqual(expect.arrayContaining(choices));
  await expect(detail(other)).rejects.toMatchObject(changed);
  await put([await deposit(other)]);
  expect(await detail(bookingId)).toEqual(saved);
});

it.each([false, true])(
  "releases both exact choices only without an open invoice correction (open %s)",
  async (open) => {
    const { tabId } = await seatedWith(venue, TORTE);
    const bookingId = await book();
    const ids = [await deposit(bookingId), await deposit(bookingId)];
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" }),
    );
    const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    const { invoiceSaleId } = await makeFullInvoice(venue.app, cookie, ids[0]!);
    const services = bookingAdvanceServices(venue.cfg, {
      ...venue,
      admission: testTradingAdmission(),
    });
    const saved = await inTx(venue, async (tx) => {
      await services.applySeatedAdvances(tx, tabId, venue.adminId, ids);
      return bookingReleaseDetail(tx, BOOKINGS_CUSTOMERS, tabId, bookingId);
    });
    const db = suite.db;
    const invoices = await db.select().from(sales);
    const release = (payments: typeof saved.payments) =>
      db.run(sql`
    insert into order_events(id, kind, at, actor_id, from_order_id, detail)
    values (${randomUUID()}, 'booking.released', ${new Date().toISOString()}, ${venue.operatorId},
            ${tabId}, ${JSON.stringify({ bookingId, payments })})`);
    if (open) {
      await inTx(venue, (tx) =>
        tx.insert(invoiceCorrections).values({
          originalSaleId: invoiceSaleId,
          submissionId: randomUUID(),
          fingerprint: "seeded",
          gross: 100,
          reason: "Goodwill",
          requestedBy: venue.adminId,
          authorizedBy: venue.adminId,
          viaOverride: false,
          source: "device",
          deviceId: venue.deviceId,
          nodeId: venue.cfg.nodeId,
          state: "open",
        }),
      );
      expect(
        triggerRaised(await captureError(() => release(saved.payments)), "booking release refused"),
      ).toBe(true);
      return;
    }
    const first = saved.payments[0]!,
      second = saved.payments[1]!;
    for (const invalid of [
      [{ ...first, billPaymentId: randomUUID() }],
      [first, first],
      [first, { ...second, applied: 3999 }],
      [first, { ...second, requestedBy: venue.operatorId }],
    ]) {
      expect(
        triggerRaised(await captureError(() => release(invalid)), "booking release refused"),
      ).toBe(true);
    }
    const links = () => db.all(sql`select * from bill_advances where working_order_id=${tabId}`);
    const rows = () => db.all(sql`select * from bill_payments where working_order_id=${tabId}`);
    expect(links()).toHaveLength(2);
    expect(rows()).toHaveLength(2);
    release(saved.payments);
    expect(links()).toEqual([]);
    expect(rows()).toEqual([]);
    expect(await db.select().from(sales)).toEqual(invoices);
    expect(
      db.all(
        sql`select actor_id,detail from order_events where from_order_id=${tabId} and kind='booking.released'`,
      ),
    ).toEqual([{ actor_id: venue.operatorId, detail: JSON.stringify(saved) }]);
    expect(
      triggerRaised(await captureError(() => release(saved.payments)), "booking release refused"),
    ).toBe(true);
  },
);

it("puts all waiting payments on a seated table’s bill once, only as seen", async () => {
  const {
    partyId,
    tableId,
    revision: expectedPartyRevision,
    tabId: workingOrderId,
  } = await seatedWith(venue, TORTE);
  await book({ status: "seated", tableId, tabId: workingOrderId });
  const [bill] = await suite.db
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  const id = await book({ bookingDate: venueToday() });
  const first = await deposit(id);
  const second = await deposit(id);
  const body = {
    submissionId: randomUUID(),
    workingOrderId,
    partyId,
    expectedPartyRevision,
    revision: bill!.revision,
    payments: [second, first].map((saleId) => ({ saleId, left: "40.00" })),
  };
  const put = (changes: object = {}) =>
    send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, { ...body, ...changes });
  expect(await put({ partyId: undefined, expectedPartyRevision: undefined })).toEqual(
    refused(409, "bill.other_party", { workingOrderId }),
  );
  expect(await put({ payments: body.payments.slice(1) })).toEqual(
    refused(409, "booking.payments_changed"),
  );
  expect(await put({ payments: [{ saleId: second, left: "39.00" }, body.payments[1]] })).toEqual(
    refused(409, "booking.payments_changed"),
  );
  expect(await put({ revision: bill!.revision + 1 })).toEqual(
    refused(409, "working_order.out_of_date", { workingOrderId, revision: bill!.revision }),
  );
  const result = await put();
  expect(result).toEqual({ status: 200, json: { workingOrderId } });
  expect(await put()).toEqual(result);
  expect(
    await put({
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
    }),
  ).toEqual(refused(409, "booking.payments_changed"));
  expect(
    await suite.db
      .select({ applied: billPayments.applied, person: billPayments.requestedBy })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, workingOrderId)),
  ).toEqual([
    { applied: 4000, person: venue.operatorId },
    { applied: 4000, person: venue.operatorId },
  ]);
  expect((await stored(id)).status).toBe("booked");
});

it.each(["existing", "missing", "seated", "completed"] as const)(
  "applies the payment and links only an unseated booking (%s)",
  async (kind) => {
    const { partyId, tableId, tabId, revision } = await seatedWith(venue);
    if (kind === "missing")
      await suite.db.update(parties).set({ name: "Team dinner" }).where(eq(parties.id, partyId));
    const original = kind === "seated" || kind === "completed" ? await seatedWith(venue) : null;
    const id = await book(
      original
        ? {
            bookingDate: addDay(venueToday(), -1),
            status: kind === "seated" ? "seated" : "completed",
            tableId: original.tableId,
            tabId: original.tabId,
          }
        : { bookingDate: venueToday() },
    );
    const saleId = await deposit(id);
    const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, tabId));
    const body = {
      submissionId: randomUUID(),
      partyId,
      expectedPartyRevision: revision,
      payments: [{ saleId, left: "40.00" }],
    };
    const put = (target: object) =>
      send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, { ...body, ...target });
    const target = kind === "missing" ? {} : { workingOrderId: tabId, revision: bill!.revision };
    if (kind === "missing") {
      expect(await put({})).toEqual(refused(409, "booking.payments_changed"));
      await suite.db
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, tabId));
      expect(await put({ payments: [{ saleId, left: "39.00" }] })).toEqual(
        refused(409, "booking.payments_changed"),
      );
      expect(
        await suite.db.select().from(workingOrders).where(eq(workingOrders.partyId, partyId)),
      ).toHaveLength(1);
    }
    const result = await put(target);
    expect(result).toEqual({
      status: 200,
      json: { workingOrderId: kind === "missing" ? expect.any(String) : tabId },
    });
    expect(await put(target)).toEqual(result);
    const assigned = result.json.workingOrderId as string;
    const [party] = await suite.db.select().from(parties).where(eq(parties.id, partyId));
    expect(party!.name).toBe(original ? null : kind === "missing" ? "Team dinner" : "Marta Ruiz");
    expect(await stored(id)).toMatchObject(
      original
        ? { status: kind, tableId: original.tableId, tabId: original.tabId }
        : { status: "seated", tableId, tabId: assigned },
    );
    expect(
      await suite.db
        .select({ applied: billPayments.applied })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, assigned)),
    ).toEqual([{ applied: 4000 }]);
  },
);

it("leaves a booking and its payment alone when the table bill was printed to pay", async () => {
  const { partyId, tabId } = await printed(venue, await seatedWith(venue, TORTE));
  const id = await book({ bookingDate: venueToday() });
  const saleId = await deposit(id);
  const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, tabId));
  const result = await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
    submissionId: randomUUID(),
    partyId,
    expectedPartyRevision: await partyRevisionOf(venue, tabId),
    workingOrderId: tabId,
    revision: bill!.revision,
    payments: [{ saleId, left: "40.00" }],
  });
  expect(result).toEqual(refused(409, "working_order.not_open", { workingOrderId: tabId }));
  expect(await stored(id)).toMatchObject({ status: "booked", tableId: terrace, tabId: null });
  expect(
    await suite.db.select().from(billPayments).where(eq(billPayments.workingOrderId, tabId)),
  ).toEqual([]);
});

it("adds another booking’s payment alongside cash without replacing the seated booking", async () => {
  const { partyId, tableId, tabId } = await seatedWith(venue, TORTE);
  const host = await book({ bookingDate: venueToday(), status: "seated", tableId, tabId });
  const guest = await book({ bookingDate: venueToday() });
  const saleId = await deposit(guest);
  await takeCashContribution(venue, tabId, "1.00");
  const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, tabId));
  const revision = await partyRevisionOf(venue, tabId);
  const submissionId = randomUUID();
  const put = (expectedPartyRevision: number) =>
    send(venue.app, venue.cookie, "POST", `/api/bookings/${guest}/assign`, {
      submissionId,
      partyId,
      expectedPartyRevision,
      workingOrderId: tabId,
      revision: bill!.revision,
      payments: [{ saleId, left: "40.00" }],
    });
  expect(await put(revision + 1)).toEqual(refused(409, "party.out_of_date", { partyId, revision }));
  const result = await put(revision);
  expect(result).toEqual({ status: 200, json: { workingOrderId: tabId } });
  expect(await put(revision)).toEqual(result);
  expect(await stored(host)).toMatchObject({ status: "seated", tableId, tabId });
  expect(await stored(guest)).toMatchObject({ status: "booked", tabId: null });
  expect(
    await suite.db
      .select({ method: billPayments.method, applied: billPayments.applied })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, tabId))
      .orderBy(billPayments.applied),
  ).toEqual([
    { method: "cash", applied: 100 },
    { method: "booking_advance", applied: 4000 },
  ]);
});

it("checks both the booking and destination zones before assignment", async () => {
  const far = await book({ bookingDate: venueToday() });
  const near = await book({ bookingDate: venueToday(), tableId: null });
  const counter = await parked(venue, TORTE);
  const party = await seatedWith(venue, TORTE);
  const assign = (id: string, saleId: string, target: object) =>
    send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      revision: 0,
      ...target,
      payments: [{ saleId, left: "40.00" }],
    });
  const a = await deposit(far);
  const b = await deposit(near);
  const bar = await inTx(venue, async (tx) =>
    offerProducts(tx, {
      zone: { zoneId: (await seedZone(tx, { name: "Terrace bar" })).id },
      orderStart: "counter",
      paidWhen: "ticket_then_pay",
    }),
  );
  const sent = await sentCounterOrder(venue, bar.zoneId, [TORTE]);
  await onlyCounter(venue);
  const outside = refused(403, "service_zone.not_allowed", { zoneId: venue.zoneId });
  expect(
    await assign(near, b, {
      workingOrderId: sent,
      revision: await billRevisionOf(venue, sent),
    }),
  ).toEqual(refused(403, "service_zone.not_allowed", { zoneId: bar.zoneId }));
  expect(await assign(far, a, { workingOrderId: counter })).toEqual(
    refused(404, "booking.not_found", { bookingId: far }),
  );
  expect(
    await assign(near, b, {
      workingOrderId: party.tabId,
      revision: await billRevisionOf(venue, party.tabId),
      partyId: party.partyId,
      expectedPartyRevision: party.revision,
    }),
  ).toEqual(outside);
  expect(
    await assign(near, b, {
      workingOrderId: counter,
      revision: await billRevisionOf(venue, counter),
    }),
  ).toEqual({ status: 200, json: { workingOrderId: counter } });
});

const moveCases = [
  "unused",
  "shared",
  "tip",
  "refund",
  "pending refund",
  "reopened",
  "restricted",
  "cash",
  "printed",
  "changed",
  "unanswered source",
  "unanswered target",
  "closed target",
];
it.each(moveCases)(
  "moves only the chosen booking’s unused payments once from the %s bill",
  async (state) => {
    const restricted = state === "restricted";
    const source = await seatedWith(venue, TORTE);
    const target = await seatedWith(venue, TORTE);
    const id = await book(
      restricted
        ? { bookingDate: venueToday(), tableId: null }
        : {
            bookingDate: venueToday(),
            status: "seated",
            tableId: source.tableId,
            tabId: source.tabId,
          },
    );
    const sourceId = restricted ? await parked(venue, TORTE) : source.tabId;
    if (state === "reopened") {
      await printed(venue, source);
      expect((await reopenInPlace(venue, sourceId)).status).toBe(200);
    }
    const pay = (amount: string) =>
      issueBookingPayment(
        { venue },
        { bookingId: id, tableId: source.tableId, day: venueToday() },
        { invoice: "ticket", amount },
      );
    const excess = state === "tip" || state === "refund";
    const ids = [await pay(excess ? "40.00" : "10.00")];
    if (state !== "shared" && !excess) ids.push(await pay("5.00"));
    const correct = async () =>
      fileCorrectiveOf(venue, brandSaleId(ids[0]!), "4.00", await adminSessionOf(venue));
    if (state === "unused") await correct();
    if (state === "cash") await takeCashContribution(venue, sourceId, "1.00");
    const services = bookingAdvanceServices(venue.cfg, {
      ...venue,
      admission: testTradingAdmission(),
    });
    await inTx(venue, (tx) => services.applySeatedAdvances(tx, sourceId, venue.adminId, ids));
    if (restricted) await onlyCounter({ ...venue, counterZone: venue.zoneId });
    if (state === "pending refund") {
      const tender = suite.db.get<{ id: string }>(
        sql`select id from tenders where sale_id = ${ids[0]!}`,
      );
      await suite.db.insert(refunds).values({
        saleId: ids[0]!,
        tenderId: tender!.id,
        nodeId: venue.cfg.nodeId,
        submissionId: randomUUID(),
        fingerprint: "card refund",
        appliedAmount: 1000,
        reason: "Dishes sent back",
        authorizedBy: venue.adminId,
        requestedBy: venue.adminId,
        source: "operator_script",
        method: "card",
        provider: "stub",
        providerPaymentRef: "pending",
        state: "pending",
      });
    }
    if (excess) {
      const payment = await suite.db
        .select()
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, sourceId))
        .get();
      const answer =
        state === "tip"
          ? await send(
              venue.app,
              venue.cookie,
              "POST",
              `/api/working-orders/${sourceId}/overpaid/keep-as-tip`,
              { submissionId: randomUUID(), overpaid: "22.00" },
            )
          : await refundAsManager(venue, sourceId, payment!.id, "22.00", {
              overpaid: true,
              outside: true,
            });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    }
    if (state === "shared") {
      const other = await issueBookingPayment(
        { venue },
        {
          bookingId: await book({ bookingDate: venueToday() }),
          tableId: terrace,
          day: venueToday(),
        },
        { invoice: "ticket", amount: "5.00" },
      );
      await inTx(venue, (tx) => services.applySeatedAdvances(tx, sourceId, venue.adminId, [other]));
      expect((await read(id)).json.booking).toMatchObject({ move: { fromOrderId: sourceId } });
    }
    if (state === "closed target") await payInCash(venue, target.tabId, "18.00");
    if (state === "changed") await correct();
    if (state === "printed") await printed(venue, source);
    const payments = ids.map((saleId, i) => ({
      saleId,
      left: excess
        ? "18.00"
        : i
          ? "5.00"
          : state === "unused" || state === "changed"
            ? "6.00"
            : "10.00",
    }));
    const body = {
      submissionId: randomUUID(),
      fromOrderId: sourceId,
      fromRevision: await billRevisionOf(venue, sourceId),
      partyId: target.partyId,
      expectedPartyRevision: await partyRevisionOf(venue, target.tabId),
      workingOrderId: target.tabId,
      revision: await billRevisionOf(venue, target.tabId),
      payments,
    };
    const move = (changes: object = {}) =>
      send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, { ...body, ...changes });
    const links = () =>
      suite.db.all<{ advance_sale_id: string; bill_payment_id: string; working_order_id: string }>(
        sql`select advance_sale_id, bill_payment_id, working_order_id from bill_advances order by advance_sale_id`,
      );
    const guest = (billId: string) =>
      suite.db.withReadTransaction((tx) =>
        guestBillBalance(tx, { billId, number: 1, name: null }, new Date(), venue.zoneId),
      );
    const original = links();
    expect(original).toHaveLength(excess ? 1 : 2);
    if (state === "closed target") {
      const stale = payments.map((payment) => ({ ...payment, left: "1.00" }));
      expect(await move({ reopen: true, payments: stale })).toEqual(
        refused(409, "booking.payments_changed"),
      );
      expect(links()).toEqual(original);
      expect(await statusOf(venue, target.tabId)).toBe("settled");
      expect(await move({ reopen: true })).toEqual({
        status: 200,
        json: { workingOrderId: target.tabId },
      });
      expect(links()).toEqual(
        original.map((row) =>
          expect.objectContaining({
            advance_sale_id: row.advance_sale_id,
            working_order_id: target.tabId,
          }),
        ),
      );
      expect((await read(id)).json.booking).not.toHaveProperty("move");
      return;
    }
    if (state === "shared") {
      const kept = suite.db.all(
        sql`select * from bill_advances where advance_sale_id <> ${ids[0]!}`,
      );
      expect(kept).toHaveLength(1);
      expect(await move()).toEqual({ status: 200, json: { workingOrderId: target.tabId } });
      expect(
        suite.db.all(sql`select * from bill_advances where advance_sale_id <> ${ids[0]!}`),
      ).toEqual(kept);
      expect(await guest(sourceId)).toMatchObject({ paid: "5.00", owed: "13.00" });
      expect(await guest(target.tabId)).toMatchObject({ paid: "10.00", owed: "8.00" });
      expect(
        triggerRaised(
          await captureError(() =>
            suite.db.run(sql`delete from bill_advances where working_order_id = ${sourceId}`),
          ),
          "bill_advances is append-only",
        ),
      ).toBe(true);
      return;
    }
    const at = ({ tableId, tabId }: typeof source) => ({
      status: "seated" as const,
      tableId,
      tabId,
    });
    if (state === "unanswered source" || state === "unanswered target") {
      const workingOrderId = state === "unanswered source" ? sourceId : target.tabId;
      await suite.db
        .update(workingOrders)
        .set({ beforeRestore: true })
        .where(eq(workingOrders.id, workingOrderId));
      expect(await move()).toEqual(refused(409, "copied_bill.unanswered", { workingOrderId }));
      expect(links()).toEqual(original);
      return;
    }
    const { json } = await read(id);
    expect(json.booking).toMatchObject({ payments: expect.any(Array) });
    expect((json.booking as { move?: unknown }).move).toEqual(
      state === "unused"
        ? {
            fromOrderId: sourceId,
            fromRevision: body.fromRevision,
            payments: expect.arrayContaining(payments),
          }
        : undefined,
    );
    if (state !== "unused") {
      expect(await move()).toEqual(
        restricted
          ? refused(403, "service_zone.not_allowed", { zoneId: venue.counterZone })
          : state === "printed"
            ? refused(409, "working_order.not_open", { workingOrderId: sourceId })
            : refused(409, "booking.payments_changed"),
      );
      expect(links()).toEqual(original);
      return;
    }
    expect(await move({ fromRevision: body.fromRevision + 1 })).toEqual(
      refused(409, "working_order.out_of_date", {
        workingOrderId: sourceId,
        revision: body.fromRevision,
      }),
    );
    expect(await move({ payments: payments.slice(1) })).toEqual(
      refused(409, "booking.payments_changed"),
    );
    expect(links()).toEqual(original);
    const link = advances.linkBookingAdvance;
    const failure = vi
      .spyOn(advances, "linkBookingAdvance")
      .mockImplementationOnce(link)
      .mockRejectedValueOnce(new AppError("advance.not_waiting", { advanceSaleId: ids[1]! }));
    try {
      expect(await move()).toEqual(refused(409, "advance.not_waiting", { advanceSaleId: ids[1] }));
      expect(links()).toEqual(original);
      expect(await stored(id)).toMatchObject(at(source));
      expect(
        await suite.db
          .select()
          .from(billPayments)
          .where(eq(billPayments.workingOrderId, target.tabId)),
      ).toEqual([]);
    } finally {
      failure.mockRestore();
    }
    const invoices = await suite.db.select().from(sales);
    const numbers = await suite.db.select().from(invoiceSeries);
    const jobs = await suite.db.select().from(printJobs);
    expect(await guest(sourceId)).toMatchObject({ paid: "11.00", owed: "7.00" });
    expect(await guest(target.tabId)).toMatchObject({ paid: "0.00", owed: "18.00" });
    const result = { status: 200, json: { workingOrderId: target.tabId } };
    expect(await move()).toEqual(result);
    expect(await move()).toEqual(result);
    expect(await stored(id)).toMatchObject(at(target));
    expect((await read(id)).json.booking).toMatchObject({ tables: [{ id: target.tableId }] });
    const party = await suite.db.select().from(parties).where(eq(parties.id, target.partyId)).get();
    expect(party?.name).toBe("Marta Ruiz");
    expect(await guest(sourceId)).toMatchObject({ paid: "0.00", owed: "18.00" });
    expect(await guest(target.tabId)).toMatchObject({ paid: "11.00", owed: "7.00" });
    expect(await suite.db.select().from(invoiceSeries)).toEqual(numbers);
    expect(await suite.db.select().from(printJobs)).toEqual(jobs);
    expect(links()).toEqual(
      ids.sort().map((advance_sale_id) => ({
        advance_sale_id,
        working_order_id: target.tabId,
        bill_payment_id: expect.any(String),
      })),
    );
    expect(await suite.db.select().from(sales)).toEqual(invoices);
    expect(
      suite.db.all(
        sql`select actor_id, to_order_id from order_events where kind='booking.released'`,
      ),
    ).toEqual([{ actor_id: venue.operatorId, to_order_id: target.tabId }]);
    expect(
      await move({
        submissionId: randomUUID(),
        fromOrderId: target.tabId,
        fromRevision: await billRevisionOf(venue, target.tabId),
        partyId: source.partyId,
        expectedPartyRevision: await partyRevisionOf(venue, sourceId),
        workingOrderId: sourceId,
        revision: await billRevisionOf(venue, sourceId),
      }),
    ).toEqual({ status: 200, json: { workingOrderId: sourceId } });
    const undone = links();
    expect(await move()).toEqual(result);
    expect(links()).toEqual(undone);
    const host = await book({ bookingDate: venueToday(), ...at(target) });
    expect(await stored(id)).toMatchObject(at(source));
    expect(
      await move({
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(venue, target.tabId),
      }),
    ).toEqual(result);
    expect(await stored(host)).toMatchObject(at(target));
    expect(await stored(id)).toMatchObject(at(source));
    expect((await cashPayment(venue, venue.cookie, sourceId, "18.00")).status).toBe(200);
    expect((await stored(id)).status).toBe("seated");
    expect((await cashPayment(venue, venue.cookie, target.tabId, "7.00")).status).toBe(200);
    expect((await stored(id)).status).toBe("completed");
  },
);

it("replaces and clears a table booking with its money, keeping the party name", async () => {
  const { partyId, tableId, tabId: workingOrderId } = await seatedWith(venue, TORTE);
  const first = await book({ bookingDate: venueToday() });
  const second = await book({ bookingDate: venueToday(), contactName: "Jo" });
  await deposit(first);
  const saleId = await deposit(second);
  const choose = async (id: string, previousBookingId: string | null, paid: string | null) => {
    const body = {
      submissionId: randomUUID(),
      partyId,
      workingOrderId,
      previousBookingId,
      paid,
      clear: id === previousBookingId,
      fromTableIds: [(await stored(id)).tableId].filter(Boolean),
      expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
      revision: await billRevisionOf(venue, workingOrderId),
    };
    const submit = () => send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, body);
    const answer = await submit();
    if (answer.status === 200) expect(await submit()).toEqual(answer);
    return answer;
  };
  const ok = { status: 200, json: { workingOrderId } };
  const released = { status: "booked", tableId: null, tabId: null };
  const linked = { status: "seated", tableId, tabId: workingOrderId };
  const rows = () =>
    suite.db.select().from(billPayments).where(eq(billPayments.workingOrderId, workingOrderId));
  expect(await choose(first, null, "40.00")).toEqual(ok);
  const original = await rows();
  expect(original).toHaveLength(1);
  expect(await choose(second, null, "40.00")).toEqual(refused(409, "booking.payments_changed"));
  expect(await choose(second, first, "35.00")).toEqual(refused(409, "booking.payments_changed"));
  expect(await stored(first)).toMatchObject(linked);
  expect(await rows()).toEqual(original);
  expect(await choose(second, first, "40.00")).toEqual(ok);
  expect(await stored(first)).toMatchObject(released);
  expect(await stored(second)).toMatchObject(linked);
  expect(await rows()).toMatchObject([{ fingerprint: `booking_advance:${saleId}:take` }]);
  expect(await choose(second, second, null)).toEqual(ok);
  expect(await stored(second)).toMatchObject(released);
  expect(await rows()).toEqual([]);
  expect(await suite.db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({
    name: "Marta Ruiz",
  });
  expect((await read(second)).json.booking).toMatchObject({
    payments: [{ saleId, waiting: true, left: "40.00" }],
  });
  expect(await choose(second, null, "40.00")).toEqual(ok);
  expect(await stored(second)).toMatchObject(linked);
  expect(await rows()).toMatchObject([
    { fingerprint: `booking_advance:${saleId}:take`, applied: 4000 },
  ]);
});

it.each([false, true])(
  "clears an unpaid booking but protects a payment alongside cash (paid %s)",
  async (paid) => {
    const { partyId, tableId, tabId: workingOrderId } = await seatedWith(venue, TORTE);
    const id = await book({ bookingDate: venueToday() });
    if (paid) {
      await deposit(id);
      await takeCashContribution(venue, workingOrderId, "1.00");
    }
    const choose = async (clear: boolean) =>
      send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
        submissionId: randomUUID(),
        partyId,
        workingOrderId,
        clear,
        previousBookingId: clear ? id : null,
        fromTableIds: [clear ? tableId : terrace],
        paid: paid && !clear ? "40.00" : null,
        expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
        revision: await billRevisionOf(venue, workingOrderId),
      });
    const ok = { status: 200, json: { workingOrderId } };
    expect(await choose(false)).toEqual(ok);
    expect(await stored(id)).toMatchObject({ status: "seated", tableId });
    expect(await choose(true)).toEqual(paid ? refused(409, "booking.payments_changed") : ok);
    expect((await stored(id)).status).toBe(paid ? "seated" : "booked");
    expect(
      await suite.db
        .select()
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, workingOrderId)),
    ).toHaveLength(paid ? 2 : 0);
  },
);

it("moves the same booking to the displayed bill and replaces it from the first bill", async () => {
  const { partyId, tableId, tabId } = await seatedWith(venue, TORTE);
  const expectedPartyRevision = await partyRevisionOf(venue, tabId);
  const { billId } = await inTx(venue, (tx) =>
    createPartyBill(tx, venue.cfg, partyId, { expectedPartyRevision }),
  );
  const first = await book({ bookingDate: venueToday() });
  const second = await book({ bookingDate: venueToday() });
  const sale = await deposit(first);
  const choose = async (id: string, workingOrderId: string, fromOrderId?: string) =>
    send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      partyId,
      workingOrderId,
      fromOrderId,
      fromRevision: fromOrderId && (await billRevisionOf(venue, fromOrderId)),
      previousBookingId: fromOrderId ? first : null,
      fromTableIds: [fromOrderId && id === first ? tableId : terrace],
      paid: id === first ? "40.00" : null,
      revision: await billRevisionOf(venue, workingOrderId),
      expectedPartyRevision: await partyRevisionOf(venue, tabId),
    });
  expect((await choose(first, tabId)).status).toBe(200);
  expect(await choose(first, billId, tabId)).toEqual({
    status: 200,
    json: { workingOrderId: billId },
  });
  expect(await stored(first)).toMatchObject({ tabId: billId, status: "seated" });
  const rows = () =>
    suite.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.fingerprint, `booking_advance:${sale}:take`));
  expect(await rows()).toMatchObject([{ workingOrderId: billId }]);
  const bills = async () =>
    (await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`)).json;
  const linkedBills = async () =>
    ((await bills()) as unknown as { workingOrderId: string; seatedBookingId?: string }[]).filter(
      (b) => b.seatedBookingId,
    );
  expect(await linkedBills()).toMatchObject([{ workingOrderId: billId, seatedBookingId: first }]);
  expect(await choose(second, tabId, billId)).toEqual({
    status: 200,
    json: { workingOrderId: tabId },
  });
  expect(await linkedBills()).toMatchObject([{ workingOrderId: tabId, seatedBookingId: second }]);
  expect(await rows()).toEqual([]);
  expect(await stored(first)).toMatchObject({ tabId: null, status: "booked" });
  expect(await stored(second)).toMatchObject({ tabId, status: "seated" });
});

it("completes the booking when a reopened bill closes after giving back the extra cash", async () => {
  const { partyId, tabId: workingOrderId } = await seatedWith(venue, TORTE);
  const cash = await payInCash(venue, workingOrderId, "18.00");
  expect((await reopenInPlace(venue, workingOrderId)).status).toBe(200);
  const bookingId = await book({ bookingDate: venueToday() });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId: terrace, day: venueToday() },
    { invoice: "ticket", amount: "10.00" },
  );
  const choice = await send(venue.app, venue.cookie, "POST", `/api/bookings/${bookingId}/assign`, {
    submissionId: randomUUID(),
    workingOrderId,
    partyId,
    expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
    revision: await billRevisionOf(venue, workingOrderId),
    payments: [{ saleId, left: "10.00" }],
  });
  expect(choice.status).toBe(200);
  expect(
    (await refundAsManager(venue, workingOrderId, cash, "10.00", { overpaid: true })).status,
  ).toBe(200);
  expect((await stored(bookingId)).status).toBe("seated");
  expect((await pressClose(venue, venue.cookie, workingOrderId)).status).toBe(200);
  expect((await stored(bookingId)).status).toBe("completed");
});

it("moves a mistaken payment off a sent Counter order without sending it again", async () => {
  const bar = await inTx(venue, async (tx) =>
    offerProducts(tx, {
      zone: { zoneId: (await seedZone(tx, { name: "Terrace bar" })).id },
      orderStart: "counter",
      paidWhen: "ticket_then_pay",
    }),
  );
  const id = await book({ bookingDate: venueToday(), tableId: null });
  const saleId = await deposit(id);
  const sent = await sentCounterOrder(venue, bar.zoneId, [TORTE]);
  const target = await parked(venue, TORTE);
  const tickets = () => suite.db.select({ id: ticketItems.id }).from(ticketItems).all();
  const before = tickets();
  expect(before.length).toBeGreaterThan(0);
  const assign = async (workingOrderId: string, source = {}) =>
    send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      workingOrderId,
      revision: await billRevisionOf(venue, workingOrderId),
      payments: [{ saleId, left: "40.00" }],
      ...source,
    });
  const revision = await billRevisionOf(venue, sent);
  expect(await assign(sent, { revision: revision + 1 })).toEqual(
    refused(409, "working_order.out_of_date", { workingOrderId: sent, revision }),
  );
  expect(await statusOf(venue, sent)).toBe("placed");
  expect((await assign(sent)).status).toBe(200);
  const source = { fromOrderId: sent, fromRevision: await billRevisionOf(venue, sent) };
  expect.soft((await read(id)).json.booking).toMatchObject({ move: source });
  expect(await assign(target, source)).toEqual({ status: 200, json: { workingOrderId: target } });
  expect(
    await suite.db.select().from(workingOrders).where(eq(workingOrders.id, sent)).get(),
  ).toMatchObject({ status: "placed" });
  expect(tickets()).toEqual(before);
  expect(
    await suite.db.select().from(billPayments).where(eq(billPayments.workingOrderId, target)),
  ).toMatchObject([{ applied: 4000 }]);
});

it("clears the named unpaid booking from the party’s other bill", async () => {
  const { partyId, tableId, tabId } = await seatedWith(venue, TORTE);
  const id = await book({ bookingDate: venueToday(), status: "seated", tableId, tabId });
  const expectedPartyRevision = await partyRevisionOf(venue, tabId);
  const { billId } = await inTx(venue, (tx) =>
    createPartyBill(tx, venue.cfg, partyId, { expectedPartyRevision }),
  );
  expect(
    await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      partyId,
      workingOrderId: billId,
      previousBookingId: id,
      clear: true,
      fromTableIds: [tableId],
      paid: null,
      expectedPartyRevision: await partyRevisionOf(venue, tabId),
      revision: await billRevisionOf(venue, billId),
    }),
  ).toEqual({ status: 200, json: { workingOrderId: billId } });
  expect(await stored(id)).toMatchObject({ status: "booked", tabId: null });
});

it.each(["two bookings", "both tables", "second table"] as const)(
  "keeps every booking table when joined (%s)",
  async (scenario) => {
    const booked = scenario === "two bookings";
    const a = await seatedWith(venue, TORTE);
    const b = await seatedWith(venue, TORTE);
    const link = (seat: typeof a) =>
      book({
        bookingDate: venueToday(),
        status: "seated",
        tabId: seat.tabId,
        tableId: seat.tableId,
      });
    const first = booked ? await link(a) : null;
    const second = booked ? await link(b) : null;
    await inTx(venue, (tx) =>
      joinTables(tx, venue.cfg, a.partyId, b.tableId, {
        expectedPartyRevision: a.revision,
        operatorId: venue.operatorId,
        otherPartyId: b.partyId,
        expectedOtherPartyRevision: b.revision,
      }),
    );
    const id = await book({ bookingDate: venueToday(), tableId: b.tableId });
    const held = scenario === "second table" ? [b.tableId] : [b.tableId, a.tableId];
    if (held.length > 1)
      await suite.db
        .insert(bookingTables)
        .values({ bookingId: id, tableId: a.tableId, position: 1 });
    const saleId = await deposit(id);
    const answer = await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      partyId: a.partyId,
      workingOrderId: a.tabId,
      previousBookingId: first,
      fromTableIds: held,
      paid: "40.00",
      revision: await billRevisionOf(venue, a.tabId),
      expectedPartyRevision: await partyRevisionOf(venue, a.tabId),
    });
    if (first && second) {
      expect(answer).toEqual(refused(409, "booking.payments_changed"));
      expect((await stored(first)).tabId).toBe(a.tabId);
      expect((await stored(second)).tabId).toBe(b.tabId);
      expect((await stored(id)).status).toBe("booked");
      expect(await suite.db.select().from(billPayments)).toEqual([]);
      const floor = await send(venue.app, venue.cookie, "GET", "/api/tables/state");
      expect(floor.json).toContainEqual(
        expect.objectContaining({
          id: a.tableId,
          party: expect.objectContaining({ multipleBookings: true }),
        }),
      );
    } else {
      expect(answer.status).toBe(200);
      expect((await read(id)).json.booking).toMatchObject({
        status: "seated",
        tables: held.map((id) => ({ id })),
      });
      const move = await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
        submissionId: randomUUID(),
        partyId: a.partyId,
        workingOrderId: b.tabId,
        expectedPartyRevision: await partyRevisionOf(venue, a.tabId),
        revision: await billRevisionOf(venue, b.tabId),
        fromOrderId: a.tabId,
        fromRevision: await billRevisionOf(venue, a.tabId),
        payments: [{ saleId, left: "40.00" }],
      });
      expect(move.status).toBe(200);
      expect((await stored(id)).tabId).toBe(b.tabId);
      expect((await read(id)).json.booking).toMatchObject({
        tables: held.map((id) => ({ id })),
      });
    }
  },
);

it("reopens yesterday's bill and applies the booking once, only with approval and the agreed amount", async () => {
  const { partyId, tabId: workingOrderId } = await seatedWith(venue, TORTE);
  await payInCash(venue, workingOrderId, "18.00");
  const tomorrow = await clockDayAfter(venue, workingOrderId);
  const bookingDate = await inTx(venue, async (tx) =>
    businessDayAt(await readVenueClock(tx), tomorrow.now().instant),
  );
  const bookingId = await book({ bookingDate });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId: terrace, day: venueToday() },
    { invoice: "ticket", amount: "10.00" },
  );
  const app = venue.appAt(tomorrow);
  const body = {
    submissionId: randomUUID(),
    reopen: true,
    workingOrderId,
    partyId,
    expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
    revision: await billRevisionOf(venue, workingOrderId),
  };
  const submit = (left: string, approver?: object) =>
    send(app, venue.cookie, "POST", `/api/bookings/${bookingId}/assign`, {
      ...body,
      approver,
      payments: [{ saleId, left }],
    });
  await confineTo(suite.db, venue.operatorId, []);
  expect(await submit("10.00")).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
  });
  await confineTo(suite.db, venue.operatorId, ["payment.take"]);
  expect(await submit("10.00")).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
  });
  const approver = { personId: venue.supervisorId, pin: "7777" };
  expect(await submit("9.00", approver)).toEqual(refused(409, "booking.payments_changed"));
  expect(await statusOf(venue, workingOrderId)).toBe("settled");
  expect(await partyRevisionOf(venue, workingOrderId)).toBe(body.expectedPartyRevision);
  const applied = await submit("10.00", approver);
  expect(applied).toEqual({ status: 200, json: { workingOrderId } });
  expect(await submit("10.00", approver)).toEqual(applied);
  expect(await statusOf(venue, workingOrderId)).toBe("open");
  expect(
    await suite.db
      .select({ applied: billPayments.applied })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, workingOrderId))
      .orderBy(billPayments.applied),
  ).toEqual([{ applied: 1000 }, { applied: 1800 }]);
});

it("puts a booking payment on a reopened bill after Finish table without seating the booking", async () => {
  const party = await printed(venue, await seatedWith(venue, TORTE));
  const { partyId, tabId: workingOrderId } = party;
  await payInCash(venue, workingOrderId, "18.00");
  await finishTable(venue, party);
  expect((await reopenInPlace(venue, workingOrderId)).status).toBe(200);
  const bookingId = await book({ bookingDate: venueToday() });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId: terrace, day: venueToday() },
    { invoice: "ticket", amount: "10.00" },
  );
  const answer = await send(venue.app, venue.cookie, "POST", `/api/bookings/${bookingId}/assign`, {
    submissionId: randomUUID(),
    workingOrderId,
    partyId,
    expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
    revision: await billRevisionOf(venue, workingOrderId),
    payments: [{ saleId, left: "10.00" }],
  });
  expect(answer).toEqual({ status: 200, json: { workingOrderId } });
  expect((await balanceOf(venue, workingOrderId)).json).toMatchObject({ overpaid: "10.00" });
  expect((await stored(bookingId)).status).toBe("booked");
});

async function reopenedBookingPayment() {
  const { partyId, tabId: workingOrderId } = await seatedWith(venue, "House salad", "House salad");
  await payInCash(venue, workingOrderId, "24.00");
  const bookingId = await book({ bookingDate: venueToday() });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId: terrace, day: venueToday() },
    { invoice: "ticket", amount: "10.00" },
  );
  const answer = await send(venue.app, venue.cookie, "POST", `/api/bookings/${bookingId}/assign`, {
    submissionId: randomUUID(),
    workingOrderId,
    partyId,
    reopen: true,
    expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
    revision: await billRevisionOf(venue, workingOrderId),
    payments: [{ saleId, left: "10.00" }],
  });
  expect(answer.status).toBe(200);
  const payment = suite.db.get<{ id: string }>(
    sql`select id from bill_payments where working_order_id=${workingOrderId} and method='booking_advance'`,
  )!;
  return { workingOrderId, saleId, payment };
}

it("emails the whole correction when the till refunds the rest after a Dashboard refund", async () => {
  const { workingOrderId, saleId, payment } = await reopenedBookingPayment();
  suite.db.run(
    sql`update departments set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`,
  );
  const first = await send(
    venue.orders,
    venue.adminDashboard,
    "POST",
    `/management-api/orders/${workingOrderId}/payments/${payment.id}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: "4.00",
      tipAmount: "0.00",
      reason: "Extra",
      overpaid: true,
      outside: true,
      outsideNote: "TX1",
      balanceSeen: "10.00",
    },
  );
  expect(first.status).toBe(200);
  const recipient = "guest@example.test";
  const refund = await refundAsManager(
    { ...venue, app: venue.appWith({ invoiceEmailAvailable: async () => true }) },
    workingOrderId,
    payment.id,
    "6.00",
    { overpaid: true, outside: true, receipt: { medium: "email", recipient } },
  );
  expect(refund.status).toBe(200);
  expect(
    suite.db.all(sql`select s.total, d.medium, d.recipient from sales s
    left join invoice_deliveries d on d.sale_id=s.id where s.corrects_sale_id=${saleId}`),
  ).toEqual([{ total: -1000, medium: "email", recipient }]);
});

it("prints the refund of a booking added at reopening without changing the meal receipt", async () => {
  const { workingOrderId, saleId, payment } = await reopenedBookingPayment();
  const options = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/invoice-delivery-options?orderId=${workingOrderId}&refund=booking`,
  );
  expect
    .soft(options.json.bookingCorrections)
    .toEqual({ [payment.id]: { fullInvoice: false, emailAvailable: false } });
  const refund = await refundAsManager(venue, workingOrderId, payment.id, "10.00", {
    overpaid: true,
    outside: true,
    receipt: { medium: "print" },
  });
  expect(refund).toMatchObject({
    status: 200,
    json: { balance: { received: "24.00", overpaid: "0.00", status: "open" } },
  });
  const corrections = () =>
    suite.db.all(
      sql`select corrects_sale_id, total, (select count(*) from print_jobs where sale_id=sales.id and kind='document') as printed from sales where corrects_sale_id is not null`,
    );
  const expected = [{ corrects_sale_id: saleId, total: -1000, printed: 1 }];
  expect(corrections()).toEqual(expected);
  expect((await pressClose(venue, venue.cookie, workingOrderId)).status).toBe(200);
  expect(corrections()).toEqual(expected);
});

it("refuses to reopen a paid Counter order before handover for a booking payment", async () => {
  const bar = await inTx(venue, async (tx) =>
    offerProducts(tx, {
      zone: { zoneId: (await seedZone(tx, { name: "Terrace bar" })).id },
      orderStart: "counter",
      paidWhen: "ticket_then_pay",
    }),
  );
  const id = await book({ bookingDate: venueToday(), tableId: null });
  const saleId = await deposit(id);
  const workingOrderId = await sentCounterOrder(venue, bar.zoneId, [TORTE]);
  await payInCash(venue, workingOrderId, "18.00");
  expect(
    await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      workingOrderId,
      revision: await billRevisionOf(venue, workingOrderId),
      reopen: true,
      payments: [{ saleId, left: "40.00" }],
    }),
  ).toEqual(refused(409, "working_order.not_handed_over", { workingOrderId }));
});

it("holds the receipt's discount again when putting a booking payment on it", async () => {
  const { partyId, tabId: workingOrderId } = await seatedWith(venue, TORTE);
  await compWholeBill(venue, workingOrderId, 1000);
  await payInCash(venue, workingOrderId, "16.20");
  const id = await book({ bookingDate: venueToday() });
  const saleId = await deposit(id);
  expect(
    (
      await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
        submissionId: randomUUID(),
        workingOrderId,
        partyId,
        expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
        revision: await billRevisionOf(venue, workingOrderId),
        reopen: true,
        payments: [{ saleId, left: "40.00" }],
      })
    ).status,
  ).toBe(200);
  expect(await inTx(venue, (tx) => readPendingDiscounts(tx, [workingOrderId]))).toMatchObject([
    { percentBp: 1000 },
  ]);
});

it("explains why a booking cannot be put on a bill paid on the old box", async () => {
  const { partyId, tabId: workingOrderId } = await printed(venue, await seatedWith(venue, TORTE));
  await suite.db
    .update(workingOrders)
    .set({ beforeRestore: true })
    .where(eq(workingOrders.id, workingOrderId));
  const { draftId, editorVersion, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, workingOrderId),
  );
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${workingOrderId}/copied-bill-answer`,
    {
      answer: "paid_on_old_box",
      oldInvoiceNumber: null,
      expectedRevision: await billRevisionOf(venue, workingOrderId),
      expectedEdit: { billId: workingOrderId, draftId, editorVersion, draftRevision },
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const id = await book({ bookingDate: venueToday() });
  const saleId = await deposit(id);
  expect(
    await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {
      submissionId: randomUUID(),
      workingOrderId,
      partyId,
      expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
      revision: await billRevisionOf(venue, workingOrderId),
      reopen: true,
      payments: [{ saleId, left: "40.00" }],
    }),
  ).toEqual(refused(409, "copied_bill.already_paid", { workingOrderId }));
});

it("shows a deferred bill as paid once a booking covers it and it closes again", async () => {
  const { tabId: workingOrderId, partyId } = await seatedWith(venue, TORTE);
  const kit = deferredCloseKit(venue, venue.zoneId);
  await kit.close(await kit.requestFor(workingOrderId, "18.00", partyId));
  const bookingId = await book({ bookingDate: venueToday() });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId: terrace, day: venueToday() },
    { invoice: "ticket", amount: "18.00" },
  );
  const put = await send(venue.app, venue.cookie, "POST", `/api/bookings/${bookingId}/assign`, {
    submissionId: randomUUID(),
    workingOrderId,
    partyId,
    expectedPartyRevision: await partyRevisionOf(venue, workingOrderId),
    revision: await billRevisionOf(venue, workingOrderId),
    reopen: true,
    payments: [{ saleId, left: "18.00" }],
  });
  expect(put.status, JSON.stringify(put.json)).toBe(200);
  const again = await pressClose(venue, venue.cookie, workingOrderId);
  expect(again.status, JSON.stringify(again.json)).toBe(200);
  expect(
    (await send(venue.app, venue.cookie, "GET", `/api/working-orders/${workingOrderId}/reopening`))
      .json,
  ).toMatchObject({ settlement: { at: expect.any(String) } });
});
