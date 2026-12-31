import {
  bookingSlot,
  keptFor,
  paintDay,
  seedBooking,
  type BookingSeed,
} from "@waitron/bookings/testing/booking-slot.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { bookings, bookingTables } from "@waitron/bookings";
import { departments, sales, workingOrders, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createPinThrottle,
  loginWithPin,
  registerModulePermissions,
  tillSessions,
} from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addDay } from "@waitron/shared";
import { ALL_MODULE_PERMISSIONS } from "./modules.js";
import * as pinCheck from "./pin-check-ahead.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { createTable, switchOff } from "./testing/live-table.js";
import { onlyCounter, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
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
    untilSet: true,
  });
  expect((await read(id)).json).toMatchObject({
    booking: { chosenBy: "waitron", until: "23:30", dayStart: "05:00" },
  });
});

it("names an end only when a person set it, the usual one too", async () => {
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid" });
  const bookingDate = "2027-01-09";
  const at = { bookingDate, arrivesAt: "2027-01-09T20:00:00.000Z" };
  const usual = await book({ ...at, untilAt: "2027-01-09T21:30:00.000Z" });
  const beforePainting = await book({ ...at, untilAt: "2027-01-09T22:00:00.000Z" });
  const paintedDifferently = await book({ ...at, untilAt: "2027-01-09T22:15:00.000Z" });
  const byHand = await book({ ...at, untilAt: "2027-01-09T21:30:00.000Z", untilSet: true });
  const { departmentId } = await stored(usual);
  await inTx(venue, (tx) =>
    paintDay(tx, departmentId, bookingDate, { "20:00-23:00": keptFor(90) }),
  );
  for (const id of [usual, beforePainting, paintedDifferently]) {
    const { status, json } = await read(id);
    expect(status).toBe(200);
    expect(json).not.toHaveProperty("booking.until");
    expect(json).toMatchObject({ booking: { dayStart: "05:00" } });
  }
  expect((await read(byHand)).json).toMatchObject({ booking: { until: "22:30" } });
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
      dayStart: "05:00",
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

it.each(["cancel", "date"])("refuses %s on a guest's request and leaves it", async (action) => {
  const id = await book({ status: "requested" });
  const before = await stored(id);
  const answer =
    action === "cancel"
      ? await cancel(id)
      : await change(id, { bookingDate: venueToday(), bookingTime: "20:00", ...approve() });
  expect(answer).toEqual(refused(409, "booking.invalid_transition", { bookingId: id }));
  expect(await stored(id)).toEqual(before);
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
