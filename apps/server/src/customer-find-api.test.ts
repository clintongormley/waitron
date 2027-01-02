import {
  bookingSlot,
  seedBooking,
  type BookingSeed,
} from "@waitron/bookings/testing/booking-slot.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOOKINGS_CUSTOMERS,
  BOOKINGS_FLOOR_ANNOTATIONS,
  bookings,
  bookingTables,
} from "@waitron/bookings";
import { payments } from "@waitron/payments";
import { orderEvents, taxpayer, workingOrders } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { addDay, searchQuestion } from "@waitron/shared";
import { bookingAdvanceServices } from "./booking-advance.js";
import { mountCustomerFindApi } from "./customer-find-api.js";
import { chosenCustomer } from "./customer-find-api-names.js";
import type { FoundPage } from "./customer-find-api-rows.js";
import type { Logger } from "./logger.js";
import { ACME, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import {
  changeGuest,
  CUSTOMER_SEARCH_VENUE,
  guestOf,
  moment,
  openList,
  readyList,
  running,
} from "./testing/customer-search.js";
import { markDelivered } from "./testing/full-invoice-give-back.js";
import {
  parked,
  contribute,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { REISSUE_CUSTOMER, seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
});
afterEach(() => vi.restoreAllMocks());

const PATH = "/management-api/customers/find";
const PHONE = "612 345 678";
type Held = ReturnType<typeof openList>;

function appOn(held: Held, log: Logger = () => {}) {
  const app = new Hono();
  mountCustomerFindApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: venue.cfg.nodeId },
      customerSearch: { ...held.list, find: held.hits },
      customerBookings: BOOKINGS_CUSTOMERS,
      bookingAdvances: bookingAdvanceServices(venue.cfg, {
        admission: testTradingAdmission(),
        backend: venue.backend,
        clock: venue.clock,
      }),
    },
    log,
  );
  return app;
}

/** Finds as the administrator, who may see everything, unless another session is given. */
async function finder() {
  const app = appOn(await readyList(suite.db));
  return async (text: string, cookie = venue.adminDashboard, pages = 1) => {
    const { status, json } = await send(app, cookie, "POST", PATH, { text, pages });
    expect(status, JSON.stringify(json)).toBe(200);
    expect(json.state).toBe("ready");
    return json as unknown as FoundPage;
  };
}
const idsOf = ({ rows }: FoundPage) => rows.map(({ id }) => id);

const book = (values: Partial<BookingSeed> = {}) =>
  inTx(venue, async (tx) => {
    return seedBooking(tx, {
      ...(await bookingSlot(
        tx,
        values.bookingDate ?? addDay(venueToday(), 1),
        values.bookingTime ?? "21:00:00",
      )),
      partySize: 4,
      contactName: "Marcy Reed",
      contactPhone: PHONE,
      createdBy: venue.adminId,
      ...values,
    });
  });

/** A finished order of long ago, or as `values` say. */
const oldOrder = (values: Partial<typeof workingOrders.$inferInsert> = {}) =>
  inTx(venue, async (tx) => {
    const openedAt = values.openedAt ?? "2026-10-15T12:00:00.000Z";
    const settled = { status: "settled" as const, settledAt: openedAt };
    const { id } = await seedWorkingOrder(tx, { ...settled, openedAt, ...values });
    const dish = { lineId: randomUUID(), fromOrderId: id, detail: { voidedQuantity: 1 } };
    await tx.insert(orderEvents).values({ kind: "dish.cancelled", ...dish });
    return id;
  });

/** Seats a party for the booking by the module's own seat. */
async function seatedOn(bookingId: string) {
  const party = await seatedWith(venue, TORTE);
  await inTx(venue, async (tx) => {
    await tx.insert(bookingTables).values({ bookingId, tableId: party.tableId, position: 0 });
    await BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
      tx,
      new Date(),
      party.tableId,
      bookingId,
      async () => party,
    );
  });
  return party;
}

const numberOrder = (id: string, orderNumber: number) =>
  inTx(venue, async (tx) => {
    await tx.update(workingOrders).set({ orderNumber }).where(eq(workingOrders.id, id));
  });

const deposit = (bookingId: string, tableId: string, invoice: "ticket" | "full" = "ticket") =>
  issueBookingPayment(
    { venue },
    { bookingId, tableId, day: venueToday() },
    { invoice, amount: "5.00" },
  );

describe("one row for each visit", () => {
  it("does not find a visit by a contribution on an open bill or by a failed card", async () => {
    const workingOrderId = await parked(venue, TORTE);
    await contribute(venue, workingOrderId, "7.43");
    await inTx(venue, async (tx) => {
      await guestOf(tx, workingOrderId, "Taylor");
      await tx.insert(payments).values({
        ...venue.cfg.origin,
        workingOrderId,
        provider: "fake",
        paymentRef: randomUUID(),
        amount: 710,
        state: "failed",
        cardLast4: "7743",
      });
    });
    const find = await finder();
    expect(idsOf(await find("Taylor"))).toContain(workingOrderId);
    for (const text of ["7.43", "7743"]) expect(idsOf(await find(text))).toEqual([]);
  });

  it("one order is one row, whatever invoices it has, and a customer with a tax number shows it", async () => {
    const find = await finder();
    const other = await inTx(venue, async (tx) => (await seedWorkingOrder(tx)).id);
    const { fullInvoice } = await seedReissuedReceipt(venue, other, { refundBeer: true });
    expect(idsOf(await find("acme"))).toEqual([other]);
    const answer = await find(REISSUE_CUSTOMER.taxId);
    expect(answer.more).toBe(false);
    expect(answer.rows).toMatchObject([
      {
        id: other,
        part: "past",
        customer: { name: "Acme SL", detail: REISSUE_CUSTOMER.taxId },
        order: { total: "6.00", credited: "in_part" },
        booking: null,
      },
    ]);
    expect((await find(fullInvoice.number)).rows).toMatchObject([
      { id: other, part: "exact", customer: { detail: fullInvoice.number } },
    ]);
  });

  it("a booking to come is a row with its payments, found by a payment's own number too", async () => {
    const find = await finder();
    const { tableId } = await seatedWith(venue, TORTE);
    const id = await book({ tableId, notes: "Window" });
    const saleId = await deposit(id, tableId);
    const { rows } = await find("marcy 612345678");
    expect(rows).toMatchObject([
      {
        id,
        part: "coming",
        coming: true,
        customer: { name: "Marcy Reed", detail: PHONE },
        order: null,
        booking: {
          bookingTime: "21:00:00",
          partySize: 4,
          status: "booked",
          notes: "Window",
          payments: [{ saleId, total: "5.00", waiting: true }],
        },
      },
    ]);
    const { invoiceNumber } = rows[0]!.booking!.payments[0]!;
    expect((await find(invoiceNumber)).rows).toMatchObject([
      { id, part: "exact", coming: true, customer: { detail: invoiceNumber } },
    ]);
  });

  it("a seated booking joins its order, with its payment, and brings no row of its own", async () => {
    const find = await finder();
    const id = await book({ bookingDate: venueToday() });
    const { tabId, tableId } = await seatedOn(id);
    const saleId = await deposit(id, tableId);
    const { rows } = await find("612345678");
    expect(rows).toMatchObject([
      {
        id: tabId,
        part: "past",
        customer: { name: "Marcy Reed", detail: PHONE },
        order: { status: "open", online: false },
        booking: { id, status: "seated", payments: [{ saleId }] },
      },
    ]);
    const { invoiceNumber } = rows[0]!.booking!.payments[0]!;
    expect((await find(invoiceNumber)).rows).toMatchObject([
      { id: tabId, part: "exact", customer: { detail: invoiceNumber } },
    ]);
  });

  it("names the guest who was typed when an order has two, and says which detail matched", async () => {
    const find = await finder();
    const id = await book({ bookingDate: venueToday(), contactPhone: null });
    const { tabId } = await seatedOn(id);
    await inTx(venue, (tx) => guestOf(tx, tabId, "Bo Li", "bo.li@example.org"));
    const customer = async (text: string) => (await find(text)).rows[0]!.customer;
    expect(await customer("reed")).toEqual({ name: "Marcy Reed", detail: null });
    const bo = { name: "Bo Li", detail: "bo.li@example.org" };
    for (const text of ["li bo", "bo.li@example.org"]) expect(await customer(text)).toEqual(bo);
    await numberOrder(tabId, 1187);
    for (const text of ["1187", "118"]) expect((await customer(text)).detail).toBe("1187");
  });

  it("finds a booking by its own email, and every guest at a domain only by the domain", async () => {
    const find = await finder();
    const id = await book({ email: "m.reed@example.org" });
    const other = { contactName: "Bo Li", contactPhone: "655 010 204", email: "bo.li@example.org" };
    const bo = await book(other);
    await book({ ...other, contactName: "Eva", email: null });
    expect(idsOf(await find("example.org")).sort()).toEqual([id, bo].sort());
    for (const text of ["m.reed@example.org", "M.Reed@Example.org", "m.reed"])
      expect((await find(text)).rows, text).toMatchObject([
        { id, customer: { name: "Marcy Reed", detail: PHONE } },
      ]);
  });

  it("answers with no more of a guest's request than the page shows", async () => {
    const find = await finder();
    await book({
      source: "online",
      status: "requested",
      createdBy: null,
      email: "m.reed@example.org",
      language: "ca-ES",
      allergens: ["nuts"],
    });
    const [row] = (await find("m.reed")).rows;
    expect(Object.keys(row!.booking!).sort()).toEqual([
      "bookingDate",
      "bookingTime",
      "contactName",
      "contactPhone",
      "id",
      "notes",
      "partySize",
      "payments",
      "status",
      "tabId",
      "tables",
    ]);
  });

  it.each([
    ["118", "S/118"],
    ["1187", "1187"],
    ["11", "1187"],
  ])(
    "with %s typed, a number that is all of it comes before one that starts with it",
    (typed, shown) => {
      const question = searchQuestion(typed, "34");
      expect(chosenCustomer([], ["1187", "S/118"], question, "34").customer.name).toBe(shown);
    },
  );

  it.each([
    ["rose 12", "Rose Fox", "633 333 333"],
    ["633333333 F/1234", "Rose Fox", "633 333 333"],
    ["633 333 333 F/1234", "Rose Fox", "633 333 333"],
    ["F/1234", "Acme SL", "F/1234"],
    ["12", "Acme SL", "F/1234"],
    ["acme F/1234", "Acme SL", "F/1234"],
    ["terrace 1234", "Acme SL", "F/1234"],
    ["612 345 678 F/1234", "Marcy", "612 345 678"],
    ["612345678 F/1234", "Marcy", "612 345 678"],
    ["rose 77", "Rose Fox", "77"],
  ])("for %s, one person's name and their own detail or invoice", (typed, name, detail) => {
    const rose = { name: "Rose Fox", detail: "633 333 333" };
    const marcy = { name: "Marcy", detail: "612 345 678" };
    // Its tax number holds "12" and "345" as well.
    const acme = { name: "Acme SL", detail: REISSUE_CUSTOMER.taxId, invoice: "F/1234" };
    for (const known of [
      [rose, acme, marcy],
      [acme, marcy, rose],
    ]) {
      const found = chosenCustomer(known, ["77", "F/1234"], searchQuestion(typed, "34"), "34");
      expect(found.customer).toEqual({ name, detail });
      expect(found.person?.name).toBe(name);
    }
  });

  it("a table's number that starts an invoice's does not give the row to its customer", () => {
    const rose = { name: "Rose Fox", detail: "633 333 333" };
    const known = [rose, { name: "Acme SL", detail: null, invoice: "F/1234" }];
    const question = searchQuestion("terrace 12", "34");
    expect(chosenCustomer(known, ["F/1234"], question, "34").customer).toEqual(rose);
  });

  it("shows the phone that was typed, not a number that one of its pieces starts", () => {
    const marcy = { name: "Marcy", detail: "612 34 56 78" };
    const question = searchQuestion("612 34 56 78", "34");
    expect(chosenCustomer([marcy], ["3412"], question, "34").customer).toEqual(marcy);
  });

  it("shows where a receipt was emailed only to whoever may export invoices", async () => {
    const find = await finder();
    const reissued = await inTx(venue, async (tx) => (await seedWorkingOrder(tx)).id);
    const { fullInvoice } = await seedReissuedReceipt(venue, reissued);
    await markDelivered(venue, fullInvoice.saleId, { medium: "email", recipient: "ap@acme.test" });
    const customers = async (cookie: string) =>
      (await find("ap@acme.test", cookie)).rows.map(({ customer }) => customer);
    expect(await customers(venue.adminDashboard)).toEqual([{ name: "ap@acme.test", detail: null }]);
    expect(await customers(venue.supervisorDashboard)).toEqual([
      { name: "Acme SL", detail: REISSUE_CUSTOMER.taxId },
    ]);
  });

  it("shows an address alone, and a full invoice's number under the name on that invoice", async () => {
    const find = await finder();
    const id = await inTx(venue, async (tx) => (await seedWorkingOrder(tx)).id);
    await inTx(venue, (tx) => guestOf(tx, id, "Bo Li"));
    const { receipt, fullInvoice } = await seedReissuedReceipt(venue, id);
    const [ap, zoe] = ["ap@acme.test", "zoe@example.org"];
    await markDelivered(venue, fullInvoice.saleId, { medium: "email", recipient: ap });
    await markDelivered(venue, receipt.saleId, { medium: "email", recipient: zoe });
    const acme = { name: "Acme SL", detail: REISSUE_CUSTOMER.taxId };
    for (const [text, customer, person] of [
      [zoe, { name: zoe, detail: null }, { name: null, detail: zoe }],
      [ap, { name: ap, detail: null }, { name: null, detail: ap }],
      [fullInvoice.number, { name: "Acme SL", detail: fullInvoice.number }, acme],
    ] as const)
      expect((await find(text)).rows, text).toMatchObject([{ id, customer, person }]);
  });
});

describe("the order of the rows", () => {
  it("coming up soonest first, past latest first, the exact number before both", async () => {
    const find = await finder();
    const today = venueToday();
    const contactName = "Marcy 1187";
    const booked = (days: number, values = {}) =>
      book({ bookingDate: addDay(today, days), contactName, ...values });
    const later = await booked(9);
    const soon = await booked(1);
    const earlierToday = await booked(0, { bookingTime: "00:00:00" });
    const missed = await booked(-2);
    const cancelled = await booked(3, { status: "cancelled" });
    const old = await oldOrder();
    const number = await oldOrder({ orderNumber: 1187, openedAt: "2025-01-01T12:00:00.000Z" });
    const online = await oldOrder({ openedAt: new Date().toISOString() });
    const collected = await oldOrder({ openedAt: "2026-09-01T12:00:00.000Z" });
    const calledOff = await oldOrder();
    await inTx(venue, async (tx) => {
      for (const id of [old, online, collected, calledOff]) await guestOf(tx, id, contactName);
    });
    const wantedAt = (days: number) => `${addDay(today, days)}T19:00:00.000Z`;
    await changeGuest(suite.db, online, { wantedAt: wantedAt(5) });
    await changeGuest(suite.db, old, { wantedAt: wantedAt(-30) });
    await changeGuest(suite.db, collected, { wantedAt: wantedAt(-1) });
    const cancelledAt = new Date().toISOString();
    await changeGuest(suite.db, calledOff, { wantedAt: wantedAt(4), cancelledAt });
    const { rows } = await find("1187");
    expect(rows.map(({ part, id }) => [part, id])).toEqual([
      ["exact", number],
      ["coming", earlierToday],
      ["coming", soon],
      ["coming", online],
      ["coming", later],
      ["past", calledOff],
      ["past", cancelled],
      ["past", collected],
      ["past", missed],
      ["past", old],
    ]);
    expect(rows.map(({ coming }) => coming)).toEqual(rows.map(({ part }) => part === "coming"));
    expect(rows[3]).toMatchObject({ at: wantedAt(5), order: { online: true } });
  });

  it("a guest's request to come stands among the bookings, with its status", async () => {
    const find = await finder();
    const { tableId } = await seatedWith(venue, TORTE);
    const on = (days: number, values = {}) =>
      book({ bookingDate: addDay(venueToday(), days), ...values });
    const later = await on(3);
    const request = { status: "requested", source: "online", createdBy: null };
    const past = await on(-1, request);
    const asked = await on(2, { ...request, tableId });
    const sooner = await on(1);
    const { rows } = await find("marcy");
    expect(rows.map(({ part, id, booking }) => [part, id, booking!.status])).toEqual([
      ["coming", sooner, "booked"],
      ["coming", asked, "requested"],
      ["coming", later, "booked"],
      ["past", past, "requested"],
    ]);
  });

  it.each([
    ["the hour after the change", "2027-03-28", "03:15:00", "2027-03-28T01:15:00.000Z"],
    ["before it", "2027-03-28", "01:30:00", "2027-03-28T00:30:00.000Z"],
    ["a minute it skips", "2027-03-28", "02:30:00", "2027-03-28T01:30:00.000Z"],
    ["a minute it repeats", "2026-10-25", "02:30:00", "2026-10-25T00:30:00.000Z"],
  ])("places a booking on the day the clocks change: %s", async (_what, day, time, at) => {
    const find = await finder();
    await book({ bookingDate: day, bookingTime: time });
    expect((await find("marcy")).rows).toMatchObject([{ at }]);
  });

  it("answers every row from the first to the last page asked, and whether there are more", async () => {
    const find = await finder();
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) ids.push(await book({ bookingDate: addDay(venueToday(), i) }));
    const first = await find("marcy");
    expect([idsOf(first), first.more]).toEqual([ids.slice(0, 50), true]);
    const both = await find("marcy", undefined, 2);
    expect([idsOf(both), both.more]).toEqual([ids, false]);
    expect(await find("marcy", venue.supervisorDashboard)).toMatchObject({ rows: [], more: false });
  });

  it("answers no more than a hundred pages, and offers none after them", async () => {
    const find = await finder();
    const row = {
      ...(await bookingSlot(venue.db, addDay(venueToday(), 1), "21:00:00")),
      partySize: 4,
      contactName: "Marcy Reed",
      createdBy: venue.adminId,
    };
    await inTx(venue, async (tx) => {
      for (let i = 0; i < 6; i++) await tx.insert(bookings).values(Array(850).fill(row));
    });
    const last = await find("marcy", undefined, 100);
    expect([new Set(idsOf(last)).size, last.more]).toEqual([5_000, false]);
  });
});

describe("who may see what", () => {
  it("without reports, only today's and unfinished orders, and no invoice without an order", async () => {
    const find = await finder();
    const finished = await oldOrder();
    const today = await oldOrder({ openedAt: new Date().toISOString() });
    const open = await oldOrder({ status: "open", settledAt: null });
    await inTx(venue, async (tx) => {
      for (const id of [finished, today, open]) await guestOf(tx, id, "Bo Li");
    });
    const found = async (cookie: string) => idsOf(await find("bo li", cookie)).sort();
    expect(await found(venue.supervisorDashboard)).toEqual([finished, today, open].sort());
    expect(await found(venue.staffDashboard)).toEqual([today, open].sort());
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    const { tableId } = await seatedWith(venue, TORTE);
    const saleId = await deposit(await book({ tableId }), tableId, "full");
    const { rows } = await find(ACME.taxId, venue.supervisorDashboard);
    expect(rows).toMatchObject([{ id: saleId, customer: { name: ACME.legalName } }]);
    expect(await find(ACME.taxId, venue.staffDashboard)).toMatchObject({ rows: [], more: false });
    await suite.db.run(sql`update roles set permissions = '["booking.manage"]'
      where id = (select role_id from person_roles where person_id = ${venue.operatorId})`);
    expect((await find("marcy", venue.staffDashboard)).rows).toHaveLength(1);
    const company = JSON.stringify(await find(ACME.taxId, venue.staffDashboard));
    for (const its of [ACME.legalName, ACME.taxId]) expect(company).not.toContain(its);
  });

  // A booking's notes are never searched. "s" starts a word of the seated table's name, which the order holds itself. `seatedOn` leaves the party unnamed: real
  // seating copies the booking's name onto it, and by that name the order is found.
  it.each([
    ["phone", ["612345678", PHONE, "345678", `s ${PHONE}`]],
    ["name", ["marcy reed", "reed", "vale"]],
    ["email", ["m.reed@example.org", "m.reed", "example.org"]],
  ])(
    "without the bookings permission, a booking's own %s finds nothing, its order included, and the answer shows no trace",
    async (_what, typed) => {
      const find = await finder();
      const id = await book({ bookingDate: venueToday(), email: "m.reed@example.org" });
      const { tableId } = await seatedOn(id);
      await deposit(id, tableId);
      await book({ contactName: "Amy Vale", email: "amy@example.org" });
      const nothing = { ...(await find("nobody")), rows: [], more: false };
      for (const text of typed) {
        expect((await find(text)).rows.length, text).toBeGreaterThan(0);
        for (const cookie of [venue.supervisorDashboard, venue.staffDashboard])
          expect(await find(text, cookie), text).toEqual(nothing);
      }
    },
  );

  it("without the bookings permission, an order found by its number does not say who booked it", async () => {
    const find = await finder();
    const { tabId } = await seatedOn(await book({ bookingDate: venueToday() }));
    await numberOrder(tabId, 1187);
    const answer = await find("1187", venue.supervisorDashboard);
    expect(answer.rows).toMatchObject([
      {
        id: tabId,
        at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
        customer: { name: "1187", detail: null },
        booking: null,
      },
    ]);
    const visible = answer.rows.map((row) => ({ ...row, id: undefined, at: undefined }));
    expect(JSON.stringify({ ...answer, rows: visible })).not.toMatch(/marcy|612 ?345/i);
  });

  it("refuses an unknown session, and says nothing typed in the log or the refusal", async () => {
    const log = vi.fn<Logger>();
    const held = await readyList(suite.db);
    const app = appOn(held, log);
    const unknown = `${MANAGEMENT_COOKIE}=${randomUUID()}`;
    const ask = (body: object, cookie = venue.adminDashboard) =>
      send(app, cookie, "POST", PATH, body);
    const refusals = [
      await ask({ text: "marcy" }, ""),
      await ask({ text: "marcy" }, unknown),
      ...(await Promise.all(["marcy", 0, 1.5, 101].map((pages) => ask({ text: "marcy", pages })))),
      await ask({ text: ["marcy"] }),
      await ask({ text: "marcy ".repeat(100) }),
      await ask({ text: " " }),
    ];
    expect(refusals.map(({ status, json }) => [status, json.params])).toMatchObject([
      [401, {}],
      [401, {}],
      ...Array.from({ length: 4 }, () => [400, { field: "pages" }]),
      ...Array.from({ length: 3 }, () => [400, { field: "text" }]),
    ]);
    held.opened.at(-1)!.close();
    const failed = await ask({ text: "marcy" });
    expect(failed).toEqual({ status: 200, json: { state: "failed" } });
    expect(JSON.stringify([refusals, log.mock.calls])).not.toMatch(/marcy/i);
  });
});

it("a search the list is not ready for does not keep the session alive", async () => {
  const held = openList(suite.db);
  const app = appOn(held);
  const lastSeen = async () =>
    (await suite.db.execute(sql`select last_seen_at from dashboard_sessions order by id`)).rows;
  const earlier = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await suite.db.execute(sql`update dashboard_sessions set last_seen_at = ${earlier}`);
  const before = await lastSeen();
  const ask = () => send(app, venue.adminDashboard, "POST", PATH, { text: "marcy" });
  expect((await ask()).json).toEqual({ state: "preparing" });
  expect(await lastSeen()).toEqual(before);
  await held.list.refresh(running());
  expect((await ask()).json).toMatchObject({ state: "ready" });
  expect(await lastSeen()).not.toEqual(before);
});

it("a sale is saved while a search is open", async () => {
  const find = await finder();
  const id = await book();
  const [open, goOn] = [moment(), moment()];
  const read = BOOKINGS_CUSTOMERS.withPayments;
  vi.spyOn(BOOKINGS_CUSTOMERS, "withPayments").mockImplementationOnce(async (...args) => {
    open.come();
    await goOn.reached;
    return read(...args);
  });
  const searching = find("marcy");
  await open.reached;
  let late: NodeJS.Timeout | undefined;
  try {
    const kept = new Promise<"kept waiting">((resolve) => {
      late = setTimeout(() => resolve("kept waiting"), 5_000);
    });
    const saved = placedIssuedBill(venue, TORTE);
    expect(await Promise.race([saved, kept])).not.toBe("kept waiting");
  } finally {
    clearTimeout(late);
    goOn.come();
  }
  expect(idsOf(await searching)).toEqual([id]);
});
