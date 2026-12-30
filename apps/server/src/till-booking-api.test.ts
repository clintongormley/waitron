import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import {
  resumeTenderRefund,
  attestTenderRefund,
  tenderRefundIsLive,
} from "./tender-refund-sends.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { Hono } from "hono";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { moduleCoreServices } from "./parties.js";
import { confineTo, personHolding, sessionHolding } from "./testing/session-holding.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { readBillEditState } from "./bill-editing.js";
import { openStuckBills } from "./overpaid-bills.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { clockAt, deferredCloseKit, RECIPIENT } from "./testing/deferred-close-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { joinTables } from "./testing/table-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import { partyRevisionOfOrder } from "./parties.js";
import { splitPartyBill, serveSent } from "./testing/serve-line.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { advanceBills } from "./testing/advance-bills.js";
import { SimulatorPaymentProvider, insertAttempting, payments } from "@waitron/payments";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { BOOKINGS_ROUTES, bookings } from "@waitron/bookings";
import { seedBusinessDay, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  departments,
  advanceOutcomes,
  invoiceCorrectionRefunds,
  refunds,
  billPayments,
  invoiceDeliveries,
  printers,
  printJobs,
  readVenueClock,
  parties,
  sales,
  tenders,
  taxpayer,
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
import {
  addDay,
  businessDayAt,
  businessDayBounds,
  centsToDecimal,
  workingOrderId,
} from "@waitron/shared";
import { ALL_MODULES, enabledTableRemovals, ALL_MODULE_PERMISSIONS } from "./modules.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import * as pinCheck from "./pin-check-ahead.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import {
  refundAsManager,
  capturedPendingPayment,
  paymentRows,
  cashPayment,
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  strandedPending,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { billRevisionOf, printed } from "./testing/split-after-print-fixture.js";
import { createTable } from "./testing/live-table.js";
import {
  onlyCounter,
  parked,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { undeliveredSaleIds } from "./testing/undelivered-alerts.js";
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

const book = (values: Partial<typeof bookings.$inferInsert> = {}) =>
  inTx(venue, async (tx) => {
    const [booking] = await tx
      .insert(bookings)
      .values({
        ...(await bookingSlot(tx, values.bookingDate ?? day, values.bookingTime ?? "21:00:00")),
        partySize: 4,
        contactName: "Marta Ruiz",
        contactPhone: "612 345 678",
        notes: "Window",
        tableId: terrace,
        createdBy: venue.adminId,
        ...values,
      })
      .returning({ id: bookings.id });
    return booking!.id;
  });
const stored = async (id: string) =>
  (await suite.db.select().from(bookings).where(eq(bookings.id, id)))[0]!;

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

it("everybody reads name, phone and note, the payments, and who may approve a change", async () => {
  const id = await book();
  const saleId = await deposit(id);
  const { status, json } = await read(id.toUpperCase());
  expect(status, JSON.stringify(json)).toBe(200);
  expect(json).toEqual({
    booking: {
      id,
      bookingDate: day,
      paymentDay: false,
      bookingTime: "21:00:00",
      partySize: 4,
      contactName: "Marta Ruiz",
      contactPhone: "612 345 678",
      notes: "Window",
      tableId: terrace,
      tableName: "Terrace 3",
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
    emailAvailable: false,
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
  const { id, take } = await readerBooking({ departmentId: other!.id, tableId: null });
  await onlyCounter(venue);
  const missing = refused(404, "booking.not_found", { bookingId: id });
  const near = await table("Counter", venue.counterZone);
  expect(await read(id)).toEqual(missing);
  expect(await read(`${id}/also-booked?tableId=${near}&date=${day}`)).toEqual(missing);
  expect(await change(id, { partySize: 6, ...approve() })).toEqual(missing);
  expect(await send(venue.app, venue.cookie, "POST", `/api/bookings/${id}/assign`, {})).toEqual(
    missing,
  );
  expect(await take()).toEqual(missing);
  expect(await cancel(id)).toEqual(missing);
  expect(await stored(id)).toMatchObject({ status: "booked", partySize: 4 });
  expect(venue.card.collectCalls).toEqual([]);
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
      tx.update(bookings).set({ tableId: terrace }).where(eq(bookings.id, id)),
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
    [{ tableId: null }, { tableId: null }],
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

it("lists paid Cancel approvers with booking, correction and payout rights together", async () => {
  const rights = ["booking.manage", "sale.rectify", "sale.refund"];
  const all = await personHolding(venue.db, rights);
  const missing = [];
  for (const right of rights)
    missing.push(
      await personHolding(
        venue.db,
        rights.filter((each) => each !== right),
      ),
    );
  const result = await send(
    venue.app,
    venue.cookie,
    "GET",
    "/api/adjustment-approvers?permission=booking.manage&permission=sale.rectify&permission=sale.refund",
  );
  expect(result).toMatchObject({
    status: 200,
    json: expect.arrayContaining([expect.objectContaining({ personId: all })]),
  });
  for (const personId of missing)
    expect(result.json).not.toContainEqual(expect.objectContaining({ personId }));
});

it("paid Cancel checks rights and zone before refunding outside Waitron", async () => {
  const id = await book();
  const saleId = await deposit(id);
  const { shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  const body = {
    payments: await shownFor([saleId]),
    deposit: "give_back",
    place: "outside_waitron",
    ...approve(),
  };
  const rights = ["booking.manage", "sale.rectify", "sale.refund"];
  for (const permission of rights) {
    await confineTo(
      venue.db,
      venue.adminId,
      rights.filter((right) => right !== permission),
    );
    expect(await cancel(id, body)).toEqual(
      refused(403, "authorization.not_permitted", { permission }),
    );
  }
  await confineTo(venue.db, venue.operatorId, ["booking.manage"]);
  expect(await cancel(id, { ...body, ...approve("9999") })).toMatchObject(
    refused(401, "pin.invalid"),
  );
  await confineTo(venue.db, venue.adminId, rights);
  expect(
    await cancel(id, { ...body, payments: [{ ...body.payments[0], amount: "30.00" }] }),
  ).toEqual(refused(409, "booking.payments_changed"));
  await onlyCounter(venue);
  expect(await cancel(id, body)).toEqual(refused(404, "booking.not_found", { bookingId: id }));
  expect((await stored(id)).status).toBe("booked");
  expect(await suite.db.select().from(refunds)).toEqual([]);
  expect(await suite.db.select().from(advanceOutcomes)).toEqual([]);
});

it("reports a missing corrected receipt without undoing a paid cancellation", async () => {
  const id = await book();
  const saleId = await deposit(id);
  const { shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  await suite.db
    .update(printers)
    .set({ active: false, deletedAt: new Date().toISOString() })
    .where(eq(printers.id, venue.printerId));
  expect(
    await cancel(id, {
      payments: await shownFor([saleId]),
      deposit: "give_back",
      place: "outside_waitron",
      ...approve(),
    }),
  ).toEqual({ status: 200, json: { receiptFailed: true } });
  expect((await stored(id)).status).toBe("cancelled");
});

it.each(["keep", "outside_waitron", "cash"])(
  "settles paid Cancel by %s on the requesting till",
  async (way) => {
    const id = await book();
    const saleId = await deposit(id);
    const { shownFor } = bookingPaymentCredit(
      () => venue,
      () => venue.adminDashboard.split("=")[1]!,
    );
    const place = way === "cash" ? (await inTx(venue, readRefundDrawers))[0]!.id : way;
    if (way === "cash")
      expect(
        await cancel(id, {
          payments: await shownFor([saleId]),
          deposit: "give_back",
          place: randomUUID(),
          ...approve(),
        }),
      ).toEqual(refused(409, "drawer.assignment_changed"));
    const result = await cancel(id, {
      payments: await shownFor([saleId]),
      ...(way === "keep" ? { deposit: "keep" } : { deposit: "give_back", place }),
      ...approve(),
    });
    expect(result.status, JSON.stringify(result.json)).toBe(204);
    expect((await stored(id)).status).toBe("cancelled");
    const origin = { source: "device", deviceId: venue.deviceId, authorizedBy: venue.adminId };
    expect(await suite.db.select().from(advanceOutcomes)).toMatchObject([
      {
        advanceSaleId: saleId,
        outcome: way === "keep" ? "kept" : "given_back",
        amount: 4000,
        recordedBy: venue.operatorId,
      },
    ]);
    if (way !== "keep") {
      expect(await suite.db.select().from(refunds)).toMatchObject([
        {
          ...origin,
          requestedBy: venue.operatorId,
          method: way,
          appliedAmount: 4000,
          state: "completed",
        },
      ]);
    }
    expect(
      await suite.db.select().from(sales).where(eq(sales.correctsSaleId, saleId)),
    ).toMatchObject([origin]);
  },
);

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

it("completes each paying booking when its bill closes, even without its own tab", async () => {
  const today = addDay(venueToday(), -1);
  const counter = await parked(venue, TORTE);
  const party = await seatedWith(venue, TORTE);
  const host = await book({ status: "seated", tableId: party.tableId, tabId: party.tabId });
  const services = bookingAdvanceServices(venue.cfg, {
    ...venue,
    admission: testTradingAdmission(),
  });
  async function assign(billId: string, bookingDate = today, bookingTime = "21:00:00") {
    const bookingId = await book({ bookingDate, bookingTime });
    const sale = await issueBookingPayment(
      { venue },
      { bookingId, tableId: terrace, day: venueToday() },
      { invoice: "ticket", amount: "1.00" },
    );
    await inTx(venue, (tx) => services.applySeatedAdvances(tx, billId, venue.adminId, [sale]));
    expect(await stored(bookingId)).toMatchObject({ status: "booked", tabId: null });
    return bookingId;
  }
  const guest = await assign(party.tabId);
  const walkIn = await assign(counter);
  const early = await assign(counter, venueToday(), "00:30:00");
  const future = await assign(counter, venueToday());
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
  const counter = await parked(venue, TORTE);
  const [saved] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, counter));
  expect(
    await put({
      partyId: undefined,
      expectedPartyRevision: undefined,
      workingOrderId: counter,
      revision: saved!.revision,
    }),
  ).toEqual(refused(400, "management.request_invalid", { field: "partyId" }));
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
  await onlyCounter(venue);
  const outside = refused(403, "service_zone.not_allowed", { zoneId: venue.zoneId });
  expect(await assign(far, a, { workingOrderId: counter })).toEqual(
    refused(404, "booking.not_found", { bookingId: far }),
  );
  expect(await assign(near, b, { workingOrderId: counter })).toEqual(
    refused(400, "management.request_invalid", { field: "partyId" }),
  );
  expect(
    await assign(near, b, {
      workingOrderId: party.tabId,
      revision: await billRevisionOf(venue, party.tabId),
      partyId: party.partyId,
      expectedPartyRevision: party.revision,
    }),
  ).toEqual(outside);
});

it("checks a pending booking charge twice through the bill and shows one advance", async () => {
  const id = await book();
  const order = await seedWorkingOrder(suite.db, {
    source: "device",
    deviceId: venue.deviceId,
    nodeId: venue.cfg.nodeId,
    advanceBookingId: id,
    advanceBookingDate: day,
    advancePartySize: 4,
    advanceTableId: terrace,
    invoiceDelivery: { medium: "receipt", printerId: venue.printerId },
  });
  const paymentId = await capturedPendingPayment(venue, order.id, 4000, venue);
  const [payment] = await suite.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.id, paymentId));
  const submissionId = payment!.submissionId;
  expect.soft((await read(id)).json.booking).toHaveProperty("pendingReaderPayment", {
    billId: order.id,
    submissionId,
    createdAt: payment!.createdAt,
    amount: "40.00",
  });
  expect((await read(await book())).json.booking).not.toHaveProperty("pendingReaderPayment");
  expect(await cancel(id)).toEqual(refused(409, "booking.payments_changed"));
  const { tableId, tabId, partyId, revision } = await seatedWith(venue);
  await suite.db
    .update(bookings)
    .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
    .where(eq(bookings.id, id));
  const first = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    submissionId: randomUUID(),
    expectedPartyRevision: revision,
    groups: [{ lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }], release: "fire" }],
  });
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  expect(await inTx(venue, (tx) => openStuckBills(tx, [order.id, tabId]))).toMatchObject([
    { id: tabId },
  ]);
  expect(
    (await send(venue.app, venue.cookie, "GET", `/api/working-orders/${tabId}/payments`)).json,
  ).toMatchObject({ reserved: "40.00", outstanding: "0.00", overpaid: "0.00" });
  const url = `/api/working-orders/${order.id}/payments/${submissionId}/check`;
  expect
    .soft(
      await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${tabId}/payments/${submissionId}/check`,
        {},
      ),
    )
    .toMatchObject({
      status: 200,
      json: { outcome: "received", billId: order.id, sourceId: tabId },
    });
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await send(venue.app, venue.cookie, "POST", url, {})).toMatchObject({
      status: 200,
      json: { outcome: "received", billId: order.id },
    });
  }
  const { booking } = (await read(id)).json;
  expect(booking).not.toHaveProperty("pendingReaderPayment");
  expect(booking).toMatchObject({ payments: [{ total: "40.00", waiting: true }] });
  expect(await suite.db.select().from(sales)).toHaveLength(1);
});

async function readerBooking(values?: Partial<typeof bookings.$inferInsert>) {
  const id = await book(values);
  const submissionId = randomUUID();
  const take = (extra: object = approve(), cookie = venue.cookie) =>
    send(venue.app, cookie, "POST", `/api/bookings/${id}/payments`, {
      submissionId,
      amount: "40.00",
      invoice: { kind: "ticket" },
      delivery: { medium: "print", printerId: venue.printerId },
      ...extra,
    });
  return { id, submissionId, take };
}

it("takes one advance and returns the same invoice on retry after the booking changes", async () => {
  const { id, submissionId, take } = await readerBooking();
  const first = await take();
  expect(first).toMatchObject({
    status: 200,
    json: { outcome: "received", invoice: expect.any(Object) },
  });
  await suite.db.update(bookings).set({ status: "seated" }).where(eq(bookings.id, id));
  expect(await take()).toMatchObject({
    status: 200,
    json: { outcome: "received", invoice: first.json.invoice },
  });
  expect((await take({ ...approve(), amount: "41.00" })).json.code).toBe("submission.id_reused");
  expect((await take({ ...approve(), submissionId: randomUUID() })).json.code).toBe(
    "booking.invalid_transition",
  );
  expect(venue.card.collectCalls).toMatchObject([
    { amount: "40.00", workingOrderId: submissionId },
  ]);
  expect(await suite.db.select().from(sales)).toMatchObject([
    { total: 4000, workingOrderId: submissionId },
  ]);
  expect((await read(id)).json.booking).toMatchObject({
    payments: [{ total: "40.00", place: "card" }],
  });
});

it("checks booking approval, card access, amount, document and zone before sending anything", async () => {
  const { id, take } = await readerBooking();
  expect((await take({})).json.code).toBe("authorization.not_permitted");
  expect((await take(approve(), venue.cookieNoCard)).json.code).toBe("device.forbidden_action");
  for (const bad of [{ amount: "0.00" }, { delivery: null }, { invoice: { kind: "full" } }])
    expect((await take({ ...approve(), ...bad })).json.code).toBe("management.request_invalid");
  expect(
    (await take({ ...approve(), delivery: { medium: "print", printerId: randomUUID() } })).json
      .code,
  ).toBe("invoice_delivery.printer_invalid");
  await onlyCounter(venue);
  expect(await take()).toEqual(refused(404, "booking.not_found", { bookingId: id }));
  expect(venue.card.collectCalls).toEqual([]);
  expect(await suite.db.select().from(workingOrders)).toEqual([]);
});

it("keeps a single reservation during collection, then releases a decline for a fresh attempt", async () => {
  const { take, submissionId } = await readerBooking();
  venue.card.failNextCollect();
  const release = venue.card.holdNextCollect();
  const stop = () =>
    send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${submissionId}/payments/${submissionId}/cancel`,
      {},
    );
  const taking = take();
  try {
    await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
    venue.card.collectCalls[0]!.onReaderCheckout?.(async () => "requested");
    expect((await stop()).json.outcome).toBe("requested");
    expect((await take()).json.outcome).toBe("pending");
    expect((await take({ ...approve(), submissionId: randomUUID() })).json.code).toBe(
      "booking.payments_changed",
    );
  } finally {
    release();
  }
  expect((await taking).json.outcome).toBe("declined");
  expect((await stop()).json.outcome).toBe("unavailable");
  expect
    .soft(await suite.db.select().from(workingOrders))
    .toMatchObject([{ id: submissionId, status: "abandoned" }]);
  expect.soft((await take()).json.outcome).toBe("declined");
  expect(await suite.db.select().from(sales)).toEqual([]);
  expect((await take({ ...approve(), submissionId: randomUUID() })).json.outcome).toBe("received");
  expect(venue.card.collectCalls).toHaveLength(2);
});

it("issues a late charge after seating and lists the receipt when its printer has gone", async () => {
  const { id, take } = await readerBooking();
  const release = venue.card.holdNextCollect();
  const taking = take();
  try {
    await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
    await suite.db.update(bookings).set({ status: "seated" }).where(eq(bookings.id, id));
    await suite.db
      .update(printers)
      .set({ deletedAt: new Date().toISOString(), active: false })
      .where(eq(printers.id, venue.printerId));
  } finally {
    release();
  }
  expect((await taking).json).toMatchObject({ outcome: "received" });
  expect((await take()).json.outcome).toBe("received");
  const issued = await suite.db.select().from(sales);
  expect(issued).toHaveLength(1);
  const saleId = issued[0]!.id;
  expect((await read(id)).json.booking).toMatchObject({
    payments: [{ saleId, total: "40.00", waiting: true }],
  });
  expect(await undeliveredSaleIds(venue)).toEqual([saleId]);
  expect(await suite.db.select().from(invoiceDeliveries)).toMatchObject([
    { saleId, medium: "receipt", status: "failed" },
  ]);
  expect(venue.card.collectCalls).toHaveLength(1);
});

it("waits for clock confirmation before reserving or charging a booking", async () => {
  let waiting = true;
  venue.app = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => waiting) });
  const { take } = await readerBooking();
  expect(await take()).toEqual(refused(409, "clock.unconfirmed"));
  expect(venue.card.collectCalls).toEqual([]);
  expect(await suite.db.select().from(workingOrders)).toEqual([]);
  waiting = false;
  expect((await take()).json.outcome).toBe("received");
});

it("keeps a reader tip refundable without increasing the booking credit", async () => {
  const { id, take } = await readerBooking();
  const collect = venue.card.collect.bind(venue.card);
  vi.spyOn(venue.card, "collect").mockImplementationOnce((params) =>
    collect({ ...params, amount: centsToDecimal(1200) }),
  );
  expect((await take({ ...approve(), amount: "10.00" })).json.outcome).toBe("received");
  const [capture] = await suite.db.select().from(payments);
  const saleId = capture!.saleId!;
  expect((await read(id)).json.booking).toMatchObject({ payments: [{ saleId, total: "10.00" }] });
  expect(await suite.db.select().from(tenders)).toMatchObject([
    { saleId, amount: 1200, tipAmount: 200 },
  ]);
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const body = await pressBody(saleId, "10.00", await tenderOf(saleId), { extra: "2.00" });
  expect((await press(saleId, body)).status).toBe(200);
  expect(venue.card.refundCalls).toMatchObject([
    { amount: "2.00", processorRef: capture!.paymentRef },
    { amount: "10.00", processorRef: capture!.paymentRef },
  ]);
});

it.each([
  ["ticket", 1000, "given_back"],
  ["ticket", 1000, "kept"],
  ["full", 1000, "given_back"],
  ["full", 1000, "kept"],
  ["ticket", 4000, "till"],
  ["ticket", 4000, "cancel"],
  ["full", 4000, "no-show"],
  ["ticket", 4000, "completed"],
] as const)(
  "settles a stored card return once on a %s, %i before %s",
  async (kind, amount, action) => {
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 High Street, Madrid" });
    const { id, take } = await readerBooking();
    expect(
      (
        await take(
          kind === "ticket" ? approve() : { ...approve(), invoice: { kind, recipient: RECIPIENT } },
        )
      ).json.outcome,
    ).toBe("received");
    const [sale] = await suite.db.select().from(sales);
    const [payment] = await suite.db.select().from(payments);
    const ids = [sale!.id];
    const { services, shownFor, credit } = bookingPaymentCredit(
      () => venue,
      () => venue.adminDashboard.split("=")[1]!,
    );
    const stale = await shownFor(ids);
    const now = new Date();

    const [refundId] = await inTx(venue, (tx) =>
      storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, payment!.id, [
        {
          providerRefundRef: "app",
          amount: centsToDecimal(amount),
          at: new Date("2026-06-01T22:30:00Z"),
        },
      ]),
    );
    const [beforeClose] = await inTx(venue, (tx) => services().describeAdvances(tx, ids));
    expect(beforeClose!.correctionDue).toEqual(
      amount === 4000 ? [{ amount: "40.00", on: "2026-06-02" }] : undefined,
    );
    expect(await shownFor(ids)).toEqual(amount === 4000 ? [] : [{ ...stale[0], amount: "30.00" }]);
    await expect(credit(ids, { payments: stale })).rejects.toMatchObject({
      code: "booking.payments_changed",
    });
    expect(await cancel(id)).toEqual(refused(409, "booking.payments_changed"));
    if (action === "till") {
      expect((await read(id)).json.booking).toMatchObject({
        payments: [{ correctionDue: [{ amount: "40.00", on: "2026-06-02" }] }],
      });
      const close = () => cancel(id, { ...approve(), payments: [] });
      let waiting = true;
      venue.app = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => waiting) });
      expect(await close()).toEqual(refused(409, "clock.unconfirmed"));
      expect((await stored(id)).status).toBe("booked");
      expect(await suite.db.select().from(invoiceCorrectionRefunds)).toEqual([]);
      waiting = false;
      expect((await close()).status).toBe(204);
      expect((await stored(id)).status).toBe("cancelled");
    } else if (action === "cancel" || action === "no-show" || action === "completed") {
      const app = bookingDashboard(services());
      if (action === "completed") {
        const confirm = (value = "40.00", cookie = venue.adminDashboard) =>
          send(
            app,
            cookie,
            "POST",
            "/management-api/bookings/" + id + "/payments/" + sale!.id + "/give-back",
            {
              place: "already_returned",
              amount: value,
              invoiceNumber: stale[0]!.invoiceNumber,
            },
          );
        expect(await confirm()).toMatchObject({
          status: 409,
          json: { code: "booking.invalid_transition" },
        });
        await suite.db.update(bookings).set({ status: "completed" }).where(eq(bookings.id, id));
        expect(await confirm("30.00")).toMatchObject({
          status: 409,
          json: { code: "booking.payments_changed" },
        });
        const manager = await sessionHolding(venue.db, ["booking.manage"]);
        expect(await confirm("40.00", manager.cookie)).toEqual(
          refused(403, "authorization.not_permitted", { permission: "sale.rectify" }),
        );
        expect(await suite.db.select().from(invoiceCorrectionRefunds)).toEqual([]);
        await confineTo(venue.db, manager.personId, ["booking.manage", "sale.rectify"]);
        expect(await confirm("40.00", manager.cookie)).toMatchObject({
          status: 200,
          json: { correctives: [{ saleId: sale!.id }] },
        });
        expect((await read(id)).json).not.toHaveProperty("booking.payments.0.correctionDue");
        expect(await confirm()).toMatchObject({
          status: 409,
          json: { code: "advance.not_waiting" },
        });
        expect((await stored(id)).status).toBe("completed");
      } else {
        const close = (cookie: string) =>
          send(app, cookie, "POST", "/management-api/bookings/" + id + "/" + action, {
            payments: [],
          });
        const { cookie } = await sessionHolding(venue.db, ["booking.manage"]);
        expect(await close(cookie)).toMatchObject({
          status: 403,
          json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
        });
        expect((await stored(id)).status).toBe("booked");
        expect(await suite.db.select().from(invoiceCorrectionRefunds)).toEqual([]);
        expect(await close(venue.adminDashboard)).toMatchObject({
          status: 200,
          json: { correctives: [{ saleId: sale!.id }] },
        });
        expect((await stored(id)).status).toBe(action === "cancel" ? "cancelled" : "no_show");
      }
    } else {
      await credit(ids, { outcome: action });
      expect((await cancel(id)).status).toBe(204);
    }
    expect(await credit(ids)).toEqual([]);
    expect(await suite.db.select().from(invoiceCorrectionRefunds)).toMatchObject([
      { tenderRefundId: refundId },
    ]);
    expect(await suite.db.select().from(refunds)).toMatchObject([
      { id: refundId },
      ...(action !== "given_back" ? [] : [{ method: "outside_waitron", appliedAmount: 3000 }]),
    ]);
    expect(await suite.db.select().from(advanceOutcomes)).toMatchObject([
      { refundId, amount, outcome: "given_back" },
      ...(amount === 4000 ? [] : [{ amount: 3000, outcome: action }]),
    ]);
    expect(venue.card.refundCalls).toEqual([]);
    const correctives = await suite.db
      .select()
      .from(sales)
      .where(eq(sales.correctsSaleId, sale!.id));
    expect(correctives.map((row) => row.total).sort((a, b) => b - a)).toEqual(
      amount === 4000 ? [-4000] : [-1000, -3000],
    );
    for (const row of correctives) {
      expect(filedInvoiceOf(venue.db, row.id)).toMatchObject({
        kind: kind === "ticket" ? "R5" : "R1",
        ...(row.total === -1000
          ? { correctionKind: "S", total: "30.00" }
          : { correctionKind: "I", total: centsToDecimal(row.total) }),
      });
      if (action === "till") {
        expect(
          await suite.db.select().from(printJobs).where(eq(printJobs.saleId, row.id)),
        ).toMatchObject([{ kind: "document", receiptCopy: false, printerId: venue.printerId }]);
      } else {
        expect(
          await suite.db
            .select()
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.saleId, row.id)),
        ).toHaveLength(1);
      }
    }
    expect((await read(id)).json.booking).toMatchObject({
      payments: [
        {
          waiting: false,
          cardReturns: [centsToDecimal(amount)],
          ...(amount === 1000 && { outcomeAmount: "30.00", outcome: { kind: action } }),
        },
      ],
    });
  },
);

function bookingDashboard(services: import("@waitron/module").BookingAdvanceServices) {
  const app = new Hono();
  BOOKINGS_ROUTES.mount(
    app,
    {
      db: venue.db,
      cfg: {},
      core: {
        ...moduleCoreServices(venue.cfg, enabledTableRemovals(ALL_MODULES), () => new Date()),
        bookingAdvances: services,
      },
    },
    () => {},
  );
  return app;
}

it.each(["till", "dashboard"])(
  "blocks Seat on the %s only during the booking refund call",
  async (source) => {
    const bookingDate = businessDayAt(await inTx(venue, readVenueClock), new Date());
    const { id, take } = await readerBooking({ bookingDate });
    expect((await take()).json.outcome).toBe("received");
    const [sale] = await suite.db.select().from(sales);
    const { pressBody, press, tenderOf } = advanceBills(() => ({
      venue,
      offerFor: venue.offerFor,
    }));
    const body = await pressBody(sale!.id, "10.00", await tenderOf(sale!.id));
    const app = bookingDashboard(
      bookingPaymentCredit(
        () => venue,
        () => venue.adminDashboard.split("=")[1]!,
      ).services(),
    );
    const seat = () =>
      source === "till"
        ? send(venue.app, venue.cookie, "POST", `/api/tables/${terrace}/seat`, { bookingId: id })
        : send(app, venue.adminDashboard, "POST", `/management-api/bookings/${id}/seat`, {});
    venue.card.scriptNextRefund({ made: "pending", answer: "made" });
    const release = venue.card.holdNextRefund();
    const paying = press(sale!.id, body);
    try {
      await vi.waitFor(() => expect(venue.card.refundCalls).toHaveLength(1));
      expect(await seat()).toMatchObject({
        status: 409,
        json: { code: "tender.refund_in_progress" },
      });
      expect((await stored(id)).status).toBe("booked");
    } finally {
      release();
      expect((await paying).status).toBe(200);
    }
    expect(await suite.db.select().from(refunds)).toMatchObject([{ state: "pending" }]);
    expect((await read(id)).json.booking).toMatchObject({
      payments: [{ pendingRefund: { amount: "10.00" } }],
    });
    expect((await seat()).status).toBe(200);
    expect((await stored(id)).status).toBe("seated");
  },
);

it.each(["till", "cancel", "no-show"])(
  "frees the table on %s while the card refund waits and files its late answer once",
  async (source) => {
    const { id, take } = await readerBooking();
    expect((await take()).json.outcome).toBe("received");
    const [sale] = await suite.db.select().from(sales);
    const saleId = sale!.id;
    const { pressBody, press, tenderOf } = advanceBills(() => ({
      venue,
      offerFor: venue.offerFor,
    }));
    venue.card.scriptNextRefund({ made: "pending", answer: "made" });
    expect(
      (await press(saleId, await pressBody(saleId, "40.00", await tenderOf(saleId)))).status,
    ).toBe(200);
    const [row] = await suite.db.select().from(refunds);
    expect(row!.state).toBe("pending");
    const app = bookingDashboard(
      bookingPaymentCredit(
        () => venue,
        () => venue.adminDashboard.split("=")[1]!,
      ).services(),
    );
    const reply =
      source === "till"
        ? await cancel(id)
        : await send(
            app,
            venue.adminDashboard,
            "POST",
            `/management-api/bookings/${id}/${source}`,
            { payments: [] },
          );
    expect(reply.status, JSON.stringify(reply.json)).toBe(source === "till" ? 204 : 200);
    expect((await stored(id)).status).toBe(source === "no-show" ? "no_show" : "cancelled");
    const corrections = () => suite.db.select().from(sales).where(eq(sales.correctsSaleId, saleId));
    const pending = (await read(id)).json.booking;
    expect(pending).toMatchObject({
      payments: [{ pendingRefund: { id: row!.id, amount: "40.00" } }],
    });
    expect(pending).not.toHaveProperty("payments.0.originalCard");
    expect(await corrections()).toEqual([]);
    vi.spyOn(venue.card, "lookupRefund").mockResolvedValue({
      kind: "match",
      providerRefundRef: row!.providerRefundRef!,
      outcome: "completed",
      providerStatus: "succeeded",
    });
    const deps = {
      ...venue,
      admission: testTradingAdmission(),
      refundProviderFor: async () => venue.card,
    };
    for (let check = 0; check < 2; check++) {
      expect((await resumeTenderRefund(deps, row!.id, "retry")).state).toBe("completed");
      await sweepInvoiceCorrections(deps, venue.clock.now().instant);
    }
    expect((await read(id)).json.booking).not.toHaveProperty("payments.0.pendingRefund");
    expect(await corrections()).toMatchObject([{ total: -4000 }]);
    expect(venue.card.refundCalls).toHaveLength(1);
  },
);

it("allows a different refund after a late refusal on a cancelled booking", async () => {
  const { id, take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [sale] = await suite.db.select().from(sales);
  const saleId = sale!.id;
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  venue.card.scriptNextRefund({ made: "pending", answer: "made" });
  expect(
    (await press(saleId, await pressBody(saleId, "40.00", await tenderOf(saleId)))).status,
  ).toBe(200);
  expect((await cancel(id)).status).toBe(204);
  const alerts = () => inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() }));
  expect(await alerts()).toEqual([]);
  const [row] = await suite.db.select().from(refunds);
  vi.spyOn(venue.card, "lookupRefund").mockResolvedValue({
    kind: "match",
    providerRefundRef: row!.providerRefundRef!,
    outcome: "failed",
    providerStatus: "failed",
  });
  const deps = {
    ...venue,
    admission: testTradingAdmission(),
    refundProviderFor: async () => venue.card,
  };
  expect((await resumeTenderRefund(deps, row!.id, "retry")).state).toBe("failed");
  expect(await alerts()).toMatchObject([
    {
      code: "bill.booking_refund_owed",
      severity: "error",
      screen: "orders",
      params: { orderId: saleId, amount: "40.00", refundFailed: true },
    },
  ]);
  const { services, shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  const [payment] = await shownFor([saleId]);
  expect(payment!.amount).toBe("40.00");
  const result = await send(
    bookingDashboard(services()),
    venue.adminDashboard,
    "POST",
    `/management-api/bookings/${id}/payments/${saleId}/give-back`,
    { amount: payment!.amount, invoiceNumber: payment!.invoiceNumber, place: "outside_waitron" },
  );
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect((await stored(id)).status).toBe("cancelled");
  expect(await alerts()).toEqual([]);
  expect(venue.card.refundCalls).toHaveLength(1);
  expect(await suite.db.select().from(advanceOutcomes)).toMatchObject([
    { amount: 4000, outcome: "given_back" },
  ]);
});

it("shows the receipt refund separately when till Cancel keeps only the balance", async () => {
  const { id, take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [sale] = await suite.db.select().from(sales);
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const saleId = sale!.id;
  const body = await pressBody(saleId, "10.00", await tenderOf(saleId));
  expect((await press(saleId, body)).status).toBe(200);
  const { shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  const { invoiceNumber } = (await shownFor([saleId]))[0]!;
  const keep = (amount: string) =>
    cancel(id, { ...approve(), deposit: "keep", payments: [{ saleId, invoiceNumber, amount }] });
  expect(await keep("40.00")).toEqual(refused(409, "booking.payments_changed"));
  expect((await keep("30.00")).status).toBe(204);
  expect((await read(id)).json.booking).toMatchObject({
    payments: [
      { cardReturns: ["10.00"], outcome: { kind: "kept" }, outcomeAmount: "30.00", waiting: false },
    ],
  });
  expect(venue.card.refundCalls).toMatchObject([{ amount: "10.00" }]);
});

async function cardCancellation() {
  const { id, take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [sale] = await suite.db.select().from(sales);
  const { tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const { shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  const body = {
    ...approve(),
    deposit: "give_back",
    place: "card",
    submissionId: randomUUID(),
    tenderId: await tenderOf(sale!.id),
    payments: await shownFor([sale!.id]),
  };
  return { id, body };
}

it("refuses a different card without cancelling or refunding the booking", async () => {
  const { id, body } = await cardCancellation();
  const before = await stored(id);
  expect(await cancel(id, { ...body, tenderId: randomUUID() })).toEqual(
    refused(409, "booking.payments_changed"),
  );
  expect(await stored(id)).toEqual(before);
  expect(await suite.db.select().from(refunds)).toEqual([]);
  expect(venue.card.refundCalls).toEqual([]);
});

it.each(["completed", "pending"])("Cancel to card survives a lost %s reply", async (state) => {
  const { id, body } = await cardCancellation();
  if (state === "pending") venue.card.scriptNextRefund({ made: "pending", answer: "made" });
  for (const replayed of [false, true]) {
    const result = await cancel(id, body);
    expect(result.json).toMatchObject({ replayed, parts: [{ state }], refusal: null });
    if (state === "pending") {
      const [refund] = await suite.db.select().from(refunds);
      expect(result.json).toMatchObject({ underWay: { legs: [{ state, id: refund!.id }] } });
    }
    expect((await stored(id)).status).toBe("cancelled");
  }
  expect(venue.card.refundCalls).toMatchObject([{ amount: "40.00" }]);
  expect(await suite.db.select().from(refunds)).toMatchObject([{ state, appliedAmount: 4000 }]);
  expect(await suite.db.select().from(advanceOutcomes)).toMatchObject(
    state === "pending" ? [] : [{ amount: 4000, outcome: "given_back" }],
  );
});

it("Cancel to card leaves a declined booking open and rejects a changed replay", async () => {
  const { id, body } = await cardCancellation();
  venue.card.scriptNextRefund({ made: "failed", answer: "made" });
  expect((await cancel(id, body)).json).toMatchObject({
    refusal: { code: "give_back.refund_failed" },
  });
  expect((await stored(id)).status).toBe("booked");
  expect((await cancel(id, { ...body, tenderId: randomUUID() })).json.code).toBe(
    "submission.id_reused",
  );
  expect(venue.card.refundCalls).toHaveLength(1);
  expect(await suite.db.select().from(advanceOutcomes)).toEqual([]);
});

it("Cancel to card sends only the remaining balance after a receipt refund", async () => {
  const { id, body } = await cardCancellation();
  const payment = body.payments[0]!;
  const { pressBody, press } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  expect(
    (await press(payment.saleId, await pressBody(payment.saleId, "10.00", body.tenderId))).status,
  ).toBe(200);
  expect(await cancel(id, body)).toEqual(refused(409, "booking.payments_changed"));
  const result = await cancel(id, { ...body, payments: [{ ...payment, amount: "30.00" }] });
  expect(result.json).toMatchObject({ parts: [{ state: "completed", amount: "30.00" }] });
  expect((await stored(id)).status).toBe("cancelled");
  expect(venue.card.refundCalls).toMatchObject([{ amount: "10.00" }, { amount: "30.00" }]);
});

it("keeps the unrefunded part of an unused card advance available", async () => {
  const { id, take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [sale] = await suite.db.select().from(sales);
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const tenderId = await tenderOf(sale!.id);
  await suite.db.update(payments).set({ cardLast4: "0042" }).where(eq(payments.saleId, sale!.id));
  const body = await pressBody(sale!.id, "10.00", tenderId);
  expect((await press(sale!.id, body)).status).toBe(200);
  expect((await read(id)).json.booking).toMatchObject({
    payments: [{ waiting: true, left: "30.00", outcome: null, cardReturns: ["10.00"] }],
  });
  expect((await read(id)).json.booking).toMatchObject({
    payments: [{ originalCard: { tenderId, last4: "0042" } }],
  });
  const rest = await pressBody(sale!.id, "30.00", tenderId);
  expect((await press(sale!.id, rest)).status).toBe(200);
  expect((await press(sale!.id, rest)).status).toBe(200);
  expect(venue.card.refundCalls).toMatchObject([{ amount: "10.00" }, { amount: "30.00" }]);
  expect((await read(id)).json.booking).not.toHaveProperty("payments.0.originalCard");
  expect((await read(id)).json.booking).toMatchObject({
    payments: [{ cardReturns: ["10.00"], outcomeAmount: "30.00", outcome: { place: "card" } }],
  });
});

it.each(["before applying", "after applying", "after closing"])(
  "original card refund %s",
  async (when) => {
    const { id, take } = await readerBooking();
    expect((await take({ ...approve(), amount: "1.00" })).json.outcome).toBe("received");
    const [capture] = await suite.db.select().from(payments);
    const saleId = capture!.saleId!;
    const { pressBody, press, tenderOf, cash } = advanceBills(() => ({
      venue,
      offerFor: venue.offerFor,
    }));
    let billId: string | undefined;
    if (when !== "before applying") {
      const { tableId, tabId } = await seatedWith(venue, TORTE);
      await suite.db
        .update(bookings)
        .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
        .where(eq(bookings.id, id));
      const taken = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${tabId}/booking-payments`,
        { submissionId: randomUUID(), advanceSaleId: saleId },
      );
      billId = tabId;
      expect(taken, JSON.stringify(taken.json)).toMatchObject({ status: 200 });
    }
    const body = await pressBody(saleId, "1.00", await tenderOf(saleId));
    if (when === "after closing") {
      expect((await cash(billId!, "17.00")).status).toBe(200);
      expect(await press(saleId, body)).toMatchObject({
        status: 409,
        json: { code: "advance.taken_off_final_invoice" },
      });
      expect(venue.card.refundCalls).toEqual([]);
      expect(await suite.db.select().from(advanceOutcomes)).toEqual([]);
      return;
    }
    const result = await press(saleId, body);
    expect(result, JSON.stringify(result.json)).toMatchObject({ status: 200 });
    expect((await press(saleId, body)).status).toBe(200);
    expect(venue.card.refundCalls).toMatchObject([
      { amount: "1.00", processorRef: capture!.paymentRef },
    ]);
    expect(await suite.db.select().from(advanceOutcomes)).toMatchObject([
      { advanceSaleId: saleId, amount: 100, outcome: "given_back" },
    ]);
    expect((await read(id)).json.booking).toMatchObject({
      payments: [
        {
          waiting: false,
          ...(when === "before applying"
            ? { outcome: { kind: "given_back", place: "card" } }
            : { usedOn: { refundedCard: "1.00" } }),
        },
      ],
    });
  },
);

it("flags a card advance confirmed after the meal was paid until it is refunded", async () => {
  const { id, take } = await readerBooking();
  const { cash, pressBody, tenderOf, press } = advanceBills(() => ({
    venue,
    offerFor: venue.offerFor,
  }));
  const alerts = () => inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() }));
  const release = venue.card.holdNextCollect();
  const taking = take();
  try {
    await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
    const { tableId, tabId } = await seatedWith(venue, TORTE);
    expect((await cash(tabId, "18.00")).status).toBe(200);
    await suite.db
      .update(bookings)
      .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
      .where(eq(bookings.id, id));
    expect(await alerts()).toEqual([]);
  } finally {
    release();
  }
  expect((await taking).json.outcome).toBe("received");
  const [capture] = await suite.db.select().from(payments);
  const saleId = capture!.saleId!;
  expect(await alerts()).toMatchObject([
    {
      code: "bill.booking_refund_owed",
      screen: "orders",
      severity: "error",
      params: { orderId: saleId, amount: "40.00" },
    },
  ]);
  const body = await pressBody(saleId, "40.00", await tenderOf(saleId));
  expect((await press(saleId, body)).status).toBe(200);
  expect(await alerts()).toEqual([]);
});

it("reserves the unanswered booking charge on the seated bill", async () => {
  const { id, take, submissionId } = await readerBooking();
  const { cash } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const { tableId, tabId, partyId } = await seatedWith(venue, TORTE);
  serveSent(venue, tabId);
  venue.card.failNextCollect();
  const release = venue.card.holdNextCollect();
  const taking = take({ ...approve(), amount: "10.00" });
  const balance = async () =>
    (await send(venue.app, venue.cookie, "GET", `/api/working-orders/${tabId}/payments`)).json;
  try {
    await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
    await suite.db
      .update(bookings)
      .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
      .where(eq(bookings.id, id));
    const [payment] = await suite.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.submissionId, submissionId));
    expect((await read(id)).json.booking).toHaveProperty("pendingReaderPayment", {
      billId: submissionId,
      createdAt: payment!.createdAt,
      submissionId,
      amount: "10.00",
    });
    expect.soft(await balance()).toMatchObject({
      total: "18.00",
      reserved: "10.00",
      outstanding: "8.00",
      payments: [{ submissionId, state: "pending" }],
    });
    venue.card.collectCalls[0]!.onReaderCheckout?.(async () => "requested");
    const stop = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/payments/${submissionId}/cancel`,
      {},
    );
    expect(stop.json.outcome).toBe("requested");
    const later = deferredCloseKit(venue, venue.zoneId);
    await expect(
      later.close(await later.requestFor(tabId, "18.00", partyId)),
    ).rejects.toMatchObject({
      code: "order.payment_in_flight",
      params: { workingOrderId: tabId },
    });
    expect(await cash(tabId, "18.00")).toMatchObject({
      status: 409,
      json: { code: "bill.allocation_changed" },
    });
  } finally {
    release();
    await taking;
  }
  expect((await taking).json.outcome).toBe("declined");
  expect(await balance()).toMatchObject({ reserved: "0.00", outstanding: "18.00", payments: [] });
  expect((await cash(tabId, "18.00")).status).toBe(200);
});

it.each(["meal", "booking"])(
  "allows replacement from the %s but refuses Count as paid on both bills",
  async (source) => {
    const id = await book();
    const order = await seedWorkingOrder(suite.db, {
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      advanceBookingId: id,
      advanceBookingDate: day,
      advancePartySize: 4,
      advanceTableId: terrace,
      invoiceDelivery: { medium: "receipt", printerId: venue.printerId },
    });

    const billPaymentId = await strandedPending(venue, order.id, 1000);
    await inTx(venue, (tx) =>
      insertAttempting(tx, {
        provider: "stripe",
        readerDispatchedAt: new Date(venue.clock.now().instant.getTime() - 61000),
        billPaymentId,
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        workingOrderId: workingOrderId(order.id),
        amount: centsToDecimal(1000),
        paymentRef: randomUUID(),
      }),
    );
    const { tableId, tabId } = await seatedWith(venue, TORTE);
    serveSent(venue, tabId);
    await suite.db
      .update(bookings)
      .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
      .where(eq(bookings.id, id));
    const { submissionId } = (await paymentRows(venue, order.id))[0]!;
    for (const billId of [tabId, order.id]) {
      const url = `/api/working-orders/${billId}/payments`;
      const { json } = await send(venue.app, venue.cookie, "GET", url);
      expect(json.payments).toMatchObject([{ submissionId }]);
      expect.soft(json.payments).toMatchObject([{ canChoose: true, replaceOnly: true }]);
      expect
        .soft(await send(venue.app, venue.cookie, "POST", `${url}/${submissionId}/count-paid`))
        .toMatchObject({ status: 200, json: { outcome: "unavailable" } });
    }
    expect(await suite.db.select().from(sales)).toEqual([]);
    const url = `/api/working-orders/${source === "meal" ? tabId : order.id}/payments`;
    expect(
      await send(venue.app, venue.cookie, "POST", `${url}/${submissionId}/replace`),
    ).toMatchObject({ status: 200, json: { outcome: "replace" } });
    expect(
      (await send(venue.app, venue.cookie, "GET", `/api/working-orders/${tabId}/payments`)).json,
    ).toMatchObject({ reserved: "0.00", outstanding: "18.00" });
    const { cash } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
    const paid = await cash(tabId, "18.00");
    expect(paid.json.invoice).toMatchObject({ total: "18.00" });
    const printed = await send(venue.app, venue.cookie, "POST", `/api/sales/${tabId}/receipt`, {});
    expect(printed.status, JSON.stringify(printed.json)).toBeLessThan(300);
    expect(
      await suite.db.select().from(printJobs).where(eq(printJobs.kind, "document")),
    ).toHaveLength(1);
  },
);

async function closeDay(billId: string) {
  const venueClock = await inTx(venue, readVenueClock);
  const dayStartedAt = new Date(
    businessDayBounds(venueClock, businessDayAt(venueClock, new Date())).endAt,
  );
  return inTx(venue, (tx) =>
    issueBillAtClose(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: clockAt(dayStartedAt.getTime() + 60000),
      },
      closeOfDayConfig(venue.cfg),
      billId,
      { dayStartedAt, venueClock },
    ),
  );
}

it.each(["declined", "received"])(
  "keeps the meal open after cash until the advance is %s",
  async (outcome) => {
    const { id, take } = await readerBooking();
    const { cash } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
    const { tableId, tabId } = await seatedWith(venue, TORTE);
    serveSent(venue, tabId);
    if (outcome === "declined") venue.card.failNextCollect();
    const release = venue.card.holdNextCollect();
    const taking = take({ ...approve(), amount: "10.00" });
    try {
      await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
      await suite.db
        .update(bookings)
        .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
        .where(eq(bookings.id, id));
      expect((await cash(tabId, "8.00")).status).toBe(200);
      await expect(closeDay(tabId)).rejects.toMatchObject({
        code: "order.payment_in_flight",
        params: { workingOrderId: tabId },
      });
      expect(await suite.db.select().from(sales)).toEqual([]);
    } finally {
      release();
      await taking;
    }
    expect((await taking).json.outcome).toBe(outcome);
    if (outcome === "declined") {
      expect((await cash(tabId, "10.00")).status).toBe(200);
    } else {
      const [advance] = await suite.db.select().from(sales);
      const applied = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${tabId}/booking-payments`,
        { submissionId: randomUUID(), advanceSaleId: advance!.id },
      );
      expect(applied.status).toBe(200);
      await closeDay(tabId);
    }
    expect(
      (await suite.db.select().from(sales).where(eq(sales.workingOrderId, tabId))).map(
        (s) => s.total,
      ),
    ).toEqual([outcome === "declined" ? 1800 : 800]);
  },
);

it("shows only the cash owed back after a split while the booking charge waits", async () => {
  const { id, take } = await readerBooking();
  const { cash } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const { tableId, tabId } = await seatedWith(venue, TORTE, TORTE);
  serveSent(venue);
  expect((await cash(tabId, "30.00")).status).toBe(200);
  const release = venue.card.holdNextCollect();
  const taking = take({ ...approve(), amount: "10.00" });
  try {
    await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
    await suite.db
      .update(bookings)
      .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
      .where(eq(bookings.id, id));
    await inTx(venue, (tx) => splitPartyBill(tx, venue.cfg, tabId, [{ lineNo: 2 }]));
    const bill = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${tabId}/payments`,
    );
    expect(bill.json).toMatchObject({
      total: "18.00",
      received: "30.00",
      reserved: "10.00",
      overpaid: "12.00",
    });
    const [cashRow] = await suite.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, tabId));
    const refund = await refundAsManager(venue, tabId, cashRow!.id, "22.00", { overpaid: true });
    expect(refund.json).toMatchObject({
      code: "bill.overpaid_changed",
      params: { overpaid: "12.00" },
    });
    const kept = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID(), overpaid: "12.00" },
    );
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  } finally {
    release();
    await taking;
  }
});

it.each([
  { remaining: 0, expected: "completed" },
  { remaining: 1, expected: "seated" },
])(
  "after a decline the booking is $expected (unused advances remaining: $remaining)",
  async ({ remaining, expected }) => {
    const { id, take } = await readerBooking();
    const advanceSaleId = await deposit(id);
    if (remaining) await deposit(id);
    const { tableId, tabId } = await seatedWith(venue, TORTE, TORTE, TORTE);
    venue.card.failNextCollect();
    const release = venue.card.holdNextCollect();
    const taking = take();
    try {
      await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(1));
      await suite.db
        .update(bookings)
        .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
        .where(eq(bookings.id, id));
      const applied = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${tabId}/booking-payments`,
        { submissionId: randomUUID(), advanceSaleId },
      );
      expect(applied.status).toBe(200);
      expect((await stored(id)).status).toBe("seated");
    } finally {
      release();
      await taking;
    }
    expect((await taking).json.outcome).toBe("declined");
    expect((await stored(id)).status).toBe(expected);
  },
);

it.each(["single", "split", "merged", "counter", "merged then joined", "split then counter"])(
  "flags an unused booking advance only after the last invoice for a %s meal",
  async (mode) => {
    const { id, take } = await readerBooking();
    expect((await take({ ...approve(), amount: "10.00" })).json.outcome).toBe("received");
    const [advance] = await suite.db.select().from(sales);
    const { tableId, tabId, partyId } = await seatedWith(venue, TORTE, TORTE);
    await suite.db
      .update(bookings)
      .set({ status: "seated", tableId, tabId, bookingDate: venueToday() })
      .where(eq(bookings.id, id));
    const alerts = () =>
      inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() }));
    let last = tabId;
    if (mode === "split then counter")
      last = (await inTx(venue, (tx) => splitPartyBill(tx, venue.cfg, tabId, [{ lineNo: 2 }])))
        .billId;
    if (mode === "counter" || mode === "split then counter") {
      await inTx(venue, async (tx) =>
        moveBill(
          tx,
          venue.cfg,
          tabId,
          { counter: { zoneId: venue.counterZone } },
          {
            operatorId: venue.operatorId,
            partyId,
            expectedPartyRevision: (await partyRevisionOfOrder(tx, tabId))!.revision,
          },
        ),
      );
    } else if (mode !== "single") {
      last = (await inTx(venue, (tx) => splitPartyBill(tx, venue.cfg, tabId, [{ lineNo: 2 }])))
        .billId;
      if (mode !== "split") {
        await inTx(venue, async (tx) =>
          mergeBills(tx, venue.cfg, last, tabId, {
            operatorId: venue.operatorId,
            expectedPartyRevision: (await partyRevisionOfOrder(tx, tabId))!.revision,
          }),
        );
      }
    }
    if (mode === "merged then joined") {
      const other = await seatedWith(venue, TORTE);
      serveSent(venue);
      await inTx(venue, async (tx) =>
        joinTables(tx, venue.cfg, other.partyId, tableId, {
          operatorId: venue.operatorId,
          otherPartyId: partyId,
          expectedPartyRevision: (await partyRevisionOfOrder(tx, other.tabId))!.revision,
          expectedOtherPartyRevision: (await partyRevisionOfOrder(tx, last))!.revision,
        }),
      );
      expect(await closeDay(other.tabId)).toMatchObject({ kind: "issued" });
    }
    serveSent(venue);
    expect(await alerts()).toEqual([]);
    if (mode === "split then counter") {
      const { cash } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
      expect((await cash(tabId, "18.00")).status).toBe(200);
      expect(await alerts()).toEqual([]);
    }
    if (mode === "split") {
      expect(await closeDay(tabId)).toMatchObject({ kind: "issued" });
      expect(await alerts()).toEqual([]);
    }
    if (mode === "counter") {
      const { cash } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
      expect((await cash(last, "36.00")).status).toBe(200);
      expect(
        await suite.db.select().from(sales).where(eq(sales.workingOrderId, last)),
      ).toHaveLength(1);
    } else expect(await closeDay(last)).toMatchObject({ kind: "issued" });
    expect(await alerts()).toMatchObject([
      { code: "bill.booking_refund_owed", params: { orderId: advance!.id, amount: "10.00" } },
    ]);
  },
);

it("keeps a simulated booking answer off a venue reader and honours it in practice", async () => {
  const { take } = await readerBooking();
  const body = { ...approve(), simulationOutcome: "declined" };
  expect((await take(body)).json.params).toMatchObject({ field: "simulationOutcome" });
  venue.app = venue.appWith({ cardProvider: new SimulatorPaymentProvider(suite.db) });
  expect((await take(body)).json.outcome).toBe("declined");
  expect(
    (await take({ ...body, submissionId: randomUUID(), simulationOutcome: "captured" })).json
      .outcome,
  ).toBe("received");
  expect(venue.card.collectCalls).toEqual([]);
});

it("refuses a full invoice without the venue address before charging the booking", async () => {
  const { take } = await readerBooking();
  await suite.db.update(taxpayer).set({ taxpayerDomicile: null });

  expect(
    await take({ ...approve(), invoice: { kind: "full", recipient: RECIPIENT } }),
  ).toMatchObject({ status: 409, json: { code: "fiscal.taxpayer_domicile_missing" } });
  expect(venue.card.collectCalls).toEqual([]);
});

it.each(["part", "all"])(
  "does not split a stored card return after %s of the invoice was credited",
  async (portion) => {
    const { take } = await readerBooking();
    expect((await take()).json.outcome).toBe("received");
    const [sale] = await suite.db.select().from(sales);
    const [payment] = await suite.db.select().from(payments);
    const ids = [sale!.id];
    const { credit, services, shownFor } = bookingPaymentCredit(
      () => venue,
      () => venue.adminDashboard.split("=")[1]!,
    );
    if (portion === "all") await credit(ids);
    else {
      const { press, pressBody, tenderOf } = advanceBills(() => ({
        venue,
        offerFor: venue.offerFor,
      }));
      const body = await pressBody(sale!.id, "10.00", await tenderOf(sale!.id), {
        cashInstead: true,
      });
      expect((await press(sale!.id, body)).status).toBe(200);
    }
    const [before] = await shownFor(ids);
    const now = new Date();
    const found = await inTx(venue, (tx) =>
      storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, payment!.id, [
        { providerRefundRef: "another", amount: centsToDecimal(4000), at: now },
      ]),
    );
    expect(found).toHaveLength(1);
    const [over] = await inTx(venue, (tx) => services().describeAdvances(tx, ids));
    expect(over!.correctionDue).toBeUndefined();
    if (before) {
      await expect(
        inTx(venue, (tx) =>
          services().giveBackBookingAdvance(tx, {
            saleId: sale!.id,
            payment: before,
            place: "already_returned",
            authz: { managementSessionId: venue.adminDashboard.split("=")[1]! },
            personId: venue.adminId,
          }),
        ),
      ).rejects.toMatchObject({ code: "booking.payments_changed" });
    }
    expect(await credit(ids)).toEqual([]);
    expect(await suite.db.select().from(sales)).toHaveLength(2);
    expect(
      await suite.db
        .select()
        .from(invoiceCorrectionRefunds)
        .where(eq(invoiceCorrectionRefunds.tenderRefundId, found[0]!)),
    ).toEqual([]);
  },
);

it("sends no second refund for a booking already returned in full by the provider", async () => {
  const { take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [capture] = await suite.db.select().from(payments);
  const saleId = capture!.saleId!;
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  Object.assign(venue.card, {
    existingRefundRefs: async () => ["outside"],
    lookupCompletedRefunds: async (processorRef: string) => ({
      kind: "known",
      processorRef,
      captured: "40.00",
      refunds: [{ providerRefundRef: "outside", amount: "40.00" }],
    }),
  });
  await press(saleId, await pressBody(saleId, "40.00", await tenderOf(saleId)));
  expect(await suite.db.select().from(refunds)).toMatchObject([
    { state: "failed", providerStatus: "completed", sentAt: null },
  ]);
  expect(venue.card.refundCalls).toEqual([]);
});

async function countedBookingRefund(
  amount = "40.00",
  beforeAnswer?: (id: string, saleId: string) => Promise<void>,
) {
  const { id, take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [sale] = await suite.db.select().from(sales);
  const saleId = sale!.id;
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const tenderId = await tenderOf(saleId);
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
  expect((await press(saleId, await pressBody(saleId, amount, tenderId))).status).toBe(200);
  await beforeAnswer?.(id, saleId);
  const [first] = await suite.db.select().from(refunds);
  await attestTenderRefund(
    { ...venue, admission: testTradingAdmission(), refundProviderFor: async () => venue.card },
    first!.id,
    "failed",
    { attestedBy: venue.adminId, note: "Not listed" },
  );
  return { id, saleId, tenderId, refundId: first!.id };
}

it("Check again on a partial refund leaves only the confirmed balance to settle", async () => {
  const { id, take } = await readerBooking();
  expect((await take()).json.outcome).toBe("received");
  const [sale] = await suite.db.select().from(sales);
  const { pressBody, press, tenderOf } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const saleId = sale!.id;
  const tenderId = await tenderOf(saleId);
  venue.card.scriptNextRefund({ made: "pending", answer: "made" });
  expect((await press(saleId, await pressBody(saleId, "10.00", tenderId))).status).toBe(200);
  expect(await cancel(id)).toEqual(refused(409, "booking.payments_changed"));
  const [row] = await suite.db.select().from(refunds);
  vi.spyOn(venue.card, "lookupRefund").mockResolvedValue({
    kind: "match",
    providerRefundRef: row!.providerRefundRef!,
    outcome: "completed",
    providerStatus: "succeeded",
  });
  for (let check = 0; check < 2; check++) {
    const reply = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/tender-refunds/${row!.id}/retry`,
      approve(),
    );
    expect(reply).toMatchObject({ status: 200, json: { state: "completed" } });
  }
  expect((await read(id)).json.booking).toMatchObject({
    payments: [{ left: "30.00", originalCard: { tenderId }, cardReturns: ["10.00"] }],
  });
  expect(await suite.db.select().from(advanceOutcomes)).toMatchObject([
    { amount: 1000, outcome: "given_back" },
  ]);
  expect(venue.card.refundCalls).toHaveLength(1);
});

it("allows Keep for the full advance only after staff mark a silent partial refund Not refunded", async () => {
  const { shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  const keep = async (id: string, saleId: string) =>
    cancel(id, { ...approve(), deposit: "keep", payments: await shownFor([saleId]) });
  const { id, saleId } = await countedBookingRefund("10.00", async (booking, sale) => {
    expect(await cancel(booking)).toEqual(refused(409, "booking.payments_changed"));
    expect(await keep(booking, sale)).toMatchObject({
      status: 409,
      json: { code: "invoice_correction.already_open" },
    });
    expect((await stored(booking)).status).toBe("booked");
  });
  const result = await keep(id, saleId);
  expect(result.status, JSON.stringify(result.json)).toBe(204);
  expect((await stored(id)).status).toBe("cancelled");
  expect(await suite.db.select().from(advanceOutcomes)).toMatchObject([
    { amount: 4000, outcome: "kept" },
  ]);
  expect(venue.card.refundCalls).toHaveLength(1);
});

it("checks for a late card return before paying outside on till Cancel", async () => {
  const { id, saleId } = await countedBookingRefund();
  const { shownFor } = bookingPaymentCredit(
    () => venue,
    () => venue.adminDashboard.split("=")[1]!,
  );
  const body = {
    deposit: "give_back",
    place: "outside_waitron",
    payments: await shownFor([saleId]),
  };
  const lookup = vi.spyOn(venue.card, "lookupRefund").mockResolvedValue({
    kind: "match",
    providerRefundRef: "late",
    outcome: "completed",
    providerStatus: "succeeded",
  });
  expect((await cancel(id, { ...body, ...approve("9999") })).status).toBe(401);
  expect(lookup).not.toHaveBeenCalled();
  const result = await cancel(id, { ...body, ...approve() });
  expect(await suite.db.select().from(refunds)).toMatchObject([
    { state: "completed", providerRefundRef: "late" },
  ]);
  expect(result).toEqual(
    refused(409, "bill.refund_confirmed", { provider: "fake", money: "40.00" }),
  );
  expect((await stored(id)).status).toBe("booked");
});

it("allows cash after a booking card refund check times out", async () => {
  const { saleId, tenderId, refundId } = await countedBookingRefund();
  const [link] = await suite.db.select().from(invoiceCorrectionRefunds);
  const invoiceCorrectionId = link!.invoiceCorrectionId;
  const post = (url: string, fields: object) =>
    send(venue.app, venue.cookie, "POST", url, {
      submissionId: randomUUID(),
      ...approve(),
      ...fields,
    });
  let release!: () => void;
  const hold = new Promise<{ kind: "unreachable" }>((resolve) => {
    release = () => resolve({ kind: "unreachable" });
  });
  const lookup = vi.spyOn(venue.card, "lookupRefund").mockReturnValue(hold);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const attempt = post(`/api/transactions/${saleId}/refunds`, {
      tenderId,
      invoiceCorrectionId,
      appliedAmount: "40.00",
      tipAmount: "0.00",
      reason: "Cancelled",
    });
    await vi.waitFor(() => expect(lookup).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await attempt).toEqual(refused(409, "bill.refund_not_sent", { provider: "fake" }));
    const cash = post(`/api/invoice-corrections/${invoiceCorrectionId}/cash`, {
      amount: "40.00",
      cashInstead: true,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const paid = await cash;
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  } finally {
    vi.useRealTimers();
    release();
    await vi.waitFor(() => expect(tenderRefundIsLive(suite.db, refundId)).toBe(false));
  }
  expect(await suite.db.select().from(refunds)).toMatchObject([
    { state: "failed" },
    { state: "completed", method: "cash", appliedAmount: 4000 },
  ]);
});
