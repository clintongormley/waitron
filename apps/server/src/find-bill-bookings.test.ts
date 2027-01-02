import { randomUUID } from "node:crypto";
import { bookings, bookingTables } from "@waitron/bookings";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { devices, floorZones, sales, taxpayer, tenders, workingOrders } from "@waitron/db";
import { correctionReasonFor, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addDay } from "@waitron/shared";
import { createDepartment } from "@waitron/venue-service";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bookingAdvanceServices } from "./booking-advance.js";
import { withBookingPayments } from "./find-bill-bookings.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { ALL_MODULES, enabledCustomerBookings } from "./modules.js";
import { inTx, send } from "./testing/bill-venue.js";
import { ACME, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { CUSTOMER_SEARCH_VENUE, readyList } from "./testing/customer-search.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { createTable } from "./testing/live-table.js";
import { onlyCounter, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { openPartyTab } from "./testing/serve-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { receiptPrinter } from "./testing/venue-printing.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db);
  await inTx(venue, (tx) =>
    tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
  );
});

/** A printer whose drawer a device uses. */
async function cashDrawer() {
  const { id } = await receiptPrinter(venue, true);
  await inTx(venue, (tx) => tx.update(devices).set({ cashDrawerPrinterId: id }));
  return id;
}

type Row = Record<string, unknown> & { transactionId: string; payment?: Record<string, unknown> };

async function ask(params: Record<string, string>, app = venue.app) {
  const query = new URLSearchParams({ preset: "any", q: "", ...params });
  const { status, json } = await send(app, venue.cookie, "GET", `/api/transactions?${query}`);
  expect(status, JSON.stringify(json)).toBe(200);
  return (json as { rows: Row[] }).rows;
}

/** A payment for a booking of `contactName` tomorrow, not yet seated. */
async function paidAhead(
  contactName: string,
  opts: Parameters<typeof issueBookingPayment>[2] = {},
  zoneId = venue.zoneId,
) {
  const day = venueToday();
  const { bookingId, tableId } = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label: `For ${contactName}`, zoneId });
    const bookingId = await seedBooking(tx, {
      ...(await bookingSlot(tx, addDay(day, 1), "21:00")),
      partySize: 4,
      contactName,
      tableId: table.id,
      createdBy: venue.adminId,
    });
    return { bookingId, tableId: table.id };
  });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId, day },
    {
      invoice: "ticket",
      amount: "50.00",
      ...opts,
    },
  );
  return { bookingId, saleId };
}

/** Puts a booking's payment on a bill at a new table named `label`: a seated party's, or in another
 * zone an order delivered to that table. */
async function seatAt(label: string, saleId: string, zoneId = venue.zoneId) {
  const tabId = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label, zoneId });
    if (zoneId === venue.zoneId)
      return (await openPartyTab(tx, venue.cfg, { tableId: table.id })).tabId;
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, zoneId));
    const order = await seedWorkingOrder(tx, {
      zoneId,
      departmentId: zone!.departmentId,
      serviceMode: "ticket_then_pay",
      deliveryTableId: table.id,
    });
    return order.id;
  });
  await inTx(venue, (tx) =>
    bookingAdvanceServices(venue.cfg, {
      ...venue,
      admission: testTradingAdmission(),
    }).applySeatedAdvances(tx, tabId, [saleId]),
  );
  return tabId;
}

const saleRow = (rows: Row[], saleId: string) =>
  rows.find(({ transactionId }) => transactionId === `sale:${saleId}`);
const paymentOf = (rows: Row[], saleId: string) =>
  rows.find(({ payment }) => payment?.saleId === saleId)?.payment;

describe("a booking's payment in Bills", () => {
  it("says how it was taken, while the receipt keeps what was filed", async () => {
    const drawer = await cashDrawer();
    const cash = await paidAhead("Oriol", { place: drawer });
    const outside = await paidAhead("Nora");

    for (const type of ["bills", "paid", "all"]) {
      const rows = await ask({ type });
      expect(saleRow(rows, cash.saleId), type).toMatchObject({
        methods: [{ method: "cash", last4: null }],
      });
      expect(saleRow(rows, outside.saleId), type).toMatchObject({
        methods: [{ method: "outside_waitron", last4: null }],
      });
    }
    const payments = await ask({ type: "payments" });
    expect(paymentOf(payments, cash.saleId)).toMatchObject({
      method: "cash",
      amount: "50.00",
      workingOrderId: null,
    });
    expect(paymentOf(payments, outside.saleId)).toMatchObject({ method: "outside_waitron" });
    expect(await inTx(venue, (tx) => tx.select({ method: tenders.method }).from(tenders))).toEqual([
      { method: "cash" },
      { method: "other" },
    ]);
  });

  it("is under Outside Waitron only when its money stayed outside", async () => {
    const drawer = await cashDrawer();
    await paidAhead("Oriol", { place: drawer });
    const outside = await paidAhead("Nora");
    const rows = await ask({ type: "payments", status: "outside" });
    expect(rows.map(({ payment }) => payment?.saleId)).toEqual([outside.saleId]);
  });

  it("says how a full invoice's payment was taken, and names its customer first", async () => {
    const { saleId } = await paidAhead("Oriol", { invoice: "full" });
    expect(saleRow(await ask({ type: "bills" }), saleId)).toMatchObject({
      methods: [{ method: "outside_waitron", last4: null }],
      customerName: ACME.legalName,
      guestName: "Oriol",
      tableName: null,
    });
  });

  it("names the booking of a payment not yet seated, and is found by that name", async () => {
    const { saleId } = await paidAhead("Oriol");
    const other = await paidAhead("Nora");
    const app = venue.appWith({
      customerSearch: { find: (await readyList(suite.db)).hits },
    });
    for (const type of ["bills", "paid", "all"]) {
      const rows = await ask({ type });
      expect(saleRow(rows, saleId), type).toMatchObject({ tableName: "Oriol", guestName: "Oriol" });
      expect(saleRow(rows, other.saleId), type).toMatchObject({ tableName: "Nora" });
      const found = await ask({ type, q: "oriol" }, app);
      expect(
        found.map((row) => row.saleId),
        type,
      ).toEqual([saleId]);
    }
    expect(paymentOf(await ask({ type: "payments" }), saleId)).toMatchObject({
      place: "Oriol",
      orderNumber: null,
      workingOrderId: null,
    });
    const found = await ask({ type: "payments", q: "oriol" }, app);
    expect(found.map(({ payment }) => payment?.saleId)).toEqual([saleId]);
  });

  it("shows no order until its guests are seated, nor finds one by its number", async () => {
    await paidAhead("Oriol", { invoice: "full" });
    await paidAhead("Nora");
    const orders = await inTx(venue, (tx) =>
      tx.select({ number: workingOrders.orderNumber }).from(workingOrders),
    );
    expect(orders).toEqual([{ number: 1 }, { number: 2 }]);
    for (const type of ["bills", "payments", "all"]) {
      expect.soft(await ask({ type }), type).toHaveLength(2);
      // The invoices are F/1 and A/1, so only an order could be number 2.
      expect.soft(await ask({ type, q: "2" }), type).toEqual([]);
    }
  });

  it("names the table of the bill it is on once its guests are seated", async () => {
    const { saleId } = await paidAhead("Nora Vidal");
    await seatAt("Dining 3", saleId);
    expect(saleRow(await ask({ type: "bills" }), saleId)).toMatchObject({ tableName: "Dining 3" });
    expect(paymentOf(await ask({ type: "payments" }), saleId)).toMatchObject({
      place: "Dining 3",
      method: "outside_waitron",
      amount: "50.00",
      total: "50.00",
    });
  });

  it("puts the payment on the bill of a table named in full before a newer one, list or no list", async () => {
    const three = await paidAhead("Nora Vidal");
    await seatAt("Dining 3", three.saleId);
    const annex = await paidAhead("Oriol");
    await seatAt("Dining 3 annex", annex.saleId);
    const newestFirst = [annex.saleId, three.saleId];
    const paidFor = (rows: Row[]) => rows.map(({ payment }) => payment?.saleId);
    expect(paidFor(await ask({ type: "payments" }))).toEqual(newestFirst);
    const app = venue.appWith({ customerSearch: { find: (await readyList(suite.db)).hits } });
    for (const [list, from] of [
      ["ready", app],
      ["not ready", venue.app],
    ] as const) {
      const found = await ask({ type: "payments", q: "Dining 3" }, from);
      expect.soft(paidFor(found), list).toEqual([three.saleId, annex.saleId]);
      expect.soft(paymentOf(found, three.saleId), list).toMatchObject({ place: "Dining 3" });
    }
  });

  it("goes by the zone of its bill, not of the booking's table, once its guests are seated", async () => {
    const shown = await paidAhead("Oriol");
    await seatAt("Bar 1", shown.saleId, venue.counterZone);
    const hidden = await paidAhead("Nora Vidal", {}, venue.counterZone);
    await seatAt("Dining 3", hidden.saleId);
    const app = venue.appWith({ customerSearch: { find: (await readyList(suite.db)).hits } });
    await onlyCounter(venue);
    for (const from of [app, venue.app]) {
      const rows = await ask({ type: "payments" }, from);
      expect(rows).toHaveLength(1);
      expect(paymentOf(rows, shown.saleId)).toMatchObject({ place: "Bar 1" });
      expect(
        paymentOf(await ask({ type: "payments", q: "Bar 1" }, from), shown.saleId),
      ).toMatchObject({ place: "Bar 1" });
      for (const q of ["Dining 3", "Nora"])
        expect(await ask({ type: "payments", q }, from), q).toEqual([]);
    }
  });

  it("is not named on a till that may not see the zone of the booking's table", async () => {
    const hidden = await paidAhead("Oriol");
    const near = await paidAhead("Nora", {}, venue.counterZone);
    await onlyCounter(venue);
    const bills = await ask({ type: "bills" });
    expect(saleRow(bills, hidden.saleId)).toMatchObject({ tableName: null });
    expect(saleRow(bills, hidden.saleId)).not.toHaveProperty("guestName");
    expect(saleRow(bills, near.saleId)).toMatchObject({ tableName: "Nora", guestName: "Nora" });
    const paid = await ask({ type: "payments" });
    expect(paymentOf(paid, hidden.saleId)).toMatchObject({
      place: null,
      method: "outside_waitron",
    });
    expect(paymentOf(paid, near.saleId)).toMatchObject({ place: "Nora" });
  });

  describe("on a till limited to the counter's zone", () => {
    const TYPES = ["bills", "paid", "all", "payments"];
    const salesIn = (rows: Row[]) => rows.map((row) => row.payment?.saleId ?? row.saleId);
    const change = (bookingId: string, values: Partial<typeof bookings.$inferInsert>) =>
      inTx(venue, (tx) => tx.update(bookings).set(values).where(eq(bookings.id, bookingId)));
    const unassign = (bookingId: string) =>
      inTx(venue, (tx) => tx.delete(bookingTables).where(eq(bookingTables.bookingId, bookingId)));
    const counterTill = async () => {
      await onlyCounter(venue);
      return venue.appWith({ customerSearch: { find: (await readyList(suite.db)).hits } });
    };

    it("hides the payment when the second table is outside the profile", async () => {
      const { bookingId, saleId } = await paidAhead("Oriol", {}, venue.counterZone);
      await change(bookingId, { contactPhone: "+34612345678" });
      await inTx(venue, async (tx) => {
        const table = await createTable(tx, { label: "Outside", zoneId: venue.zoneId });
        await tx.insert(bookingTables).values({ bookingId, tableId: table.id, position: 1 });
      });
      const all = venue.appWith({ customerSearch: { find: (await readyList(suite.db)).hits } });
      const queries = ["Oriol", "612345678"];
      for (const q of queries)
        expect(salesIn(await ask({ type: "bills", q }, all))).toEqual([saleId]);
      const app = await counterTill();
      for (const q of queries)
        for (const type of TYPES) expect(await ask({ type, q }, app)).toEqual([]);
    });

    it("is not found by the booking's name or phone, while others still are", async () => {
      const hidden = await paidAhead("Oriol");
      await change(hidden.bookingId, { contactPhone: "+34612345678" });
      const near = await paidAhead("Nora", {}, venue.counterZone);
      const free = await paidAhead("Marta");
      await unassign(free.bookingId);
      const everyZone = venue.appWith({
        customerSearch: { find: (await readyList(suite.db)).hits },
      });
      for (const q of ["Oriol", "612345678"])
        expect(salesIn(await ask({ type: "bills", q }, everyZone))).toEqual([hidden.saleId]);
      const app = await counterTill();
      for (const type of TYPES) {
        for (const q of ["Oriol", "612345678", "612 345 678", "Oriol 50"])
          expect.soft(await ask({ type, q }, app), `${type} ${q}`).toEqual([]);
        expect.soft(salesIn(await ask({ type, q: "Nora" }, app)), type).toEqual([near.saleId]);
        expect.soft(salesIn(await ask({ type, q: "Marta" }, app)), type).toEqual([free.saleId]);
      }
    });

    it("neither names nor finds a payment of another department's booking with no table", async () => {
      const roof = await inTx(venue, (tx) =>
        createDepartment(tx, { name: "Roof", tradingName: "Roof" }),
      );
      const hidden = await paidAhead("Oriol");
      await unassign(hidden.bookingId);
      await change(hidden.bookingId, {
        departmentId: roof.id,
        contactPhone: "+34612345678",
      });
      const own = await paidAhead("Marta");
      await unassign(own.bookingId);
      const everyZone = venue.appWith({
        customerSearch: { find: (await readyList(suite.db)).hits },
      });
      const named = (rows: Row[], saleId: string) =>
        saleRow(rows, saleId)?.tableName ?? paymentOf(rows, saleId)?.place ?? null;
      for (const type of TYPES) {
        const found = await ask({ type, q: "Oriol" }, everyZone);
        expect.soft(named(found, hidden.saleId), type).toBe("Oriol");
      }
      const app = await counterTill();
      for (const type of TYPES) {
        const rows = await ask({ type }, app);
        expect.soft(salesIn(rows), type).toContain(hidden.saleId);
        expect.soft(named(rows, hidden.saleId), type).toBeNull();
        expect.soft(named(rows, own.saleId), type).toBe("Marta");
        for (const q of ["Oriol", "612345678", "Oriol 50"])
          expect.soft(await ask({ type, q }, app), `${type} ${q}`).toEqual([]);
        expect.soft(salesIn(await ask({ type, q: "Marta" }, app)), type).toEqual([own.saleId]);
        expect
          .soft(salesIn(await ask({ type, q: "50.00" }, app)).sort(), type)
          .toEqual([hidden.saleId, own.saleId].sort());
      }
    });

    it("still finds its own department's booking with no table once its zone is switched off", async () => {
      const roof = await inTx(venue, (tx) =>
        createDepartment(tx, { name: "Roof", tradingName: "Roof" }),
      );
      const other = await paidAhead("Oriol");
      await unassign(other.bookingId);
      await change(other.bookingId, { departmentId: roof.id });
      const own = await paidAhead("Marta");
      await unassign(own.bookingId);
      const app = await counterTill();
      await inTx(venue, (tx) =>
        tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, venue.counterZone)),
      );
      for (const type of TYPES) {
        expect.soft(salesIn(await ask({ type, q: "Marta" }, app)), type).toEqual([own.saleId]);
        expect.soft(await ask({ type, q: "Oriol" }, app), type).toEqual([]);
      }
    });

    it("leaves the seated party's bill to the zone of its order, which a move changes", async () => {
      const { bookingId } = await paidAhead("Oriol");
      const { id: tabId } = await inTx(venue, async (tx) => {
        const [zone] = await tx
          .select()
          .from(floorZones)
          .where(eq(floorZones.id, venue.counterZone));
        return seedWorkingOrder(tx, {
          zoneId: venue.counterZone,
          departmentId: zone!.departmentId,
          serviceMode: "ticket_then_pay",
        });
      });
      await change(bookingId, { contactPhone: "+34612345678", tabId, status: "seated" });
      const { hits } = await readyList(suite.db);
      const zones = new Set([venue.counterZone]);
      expect((await hits("612345678", "own_ids_too", false, zones))?.withoutAmount).toContain(
        tabId,
      );
    });

    it("is still found by its own amount, number and time", async () => {
      const { saleId } = await paidAhead("Oriol");
      const app = await counterTill();
      const { rows } = await inTx(venue, async (tx) =>
        tx.execute<{ number: string; at: string }>(sql`
          select sr.code || '/' || s.invoice_number as number, t.settled_at as at from sales s
          join invoice_series sr on sr.id = s.series_id join tenders t on t.sale_id = s.id
          where s.id = ${saleId}`),
      );
      const { number, at } = rows[0]!;
      const time = new Date(at).toLocaleTimeString("en-GB", {
        timeZone: "Europe/Madrid",
        hour: "2-digit",
        minute: "2-digit",
      });
      for (const type of TYPES)
        for (const q of ["50.00", "50", number, time])
          expect.soft(salesIn(await ask({ type, q }, app)), `${type} ${q}`).toEqual([saleId]);
    });
  });

  it("names the booking on a correction of its payment, and on the full invoice of its receipt", async () => {
    const corrected = await paidAhead("Oriol");
    const converted = await paidAhead("Nora");
    const correction = randomUUID();
    await inTx(venue, async (tx) => {
      const [paid] = await tx.select().from(sales).where(eq(sales.id, corrected.saleId));
      await tx.insert(sales).values({
        ...paid!,
        id: correction,
        invoiceNumber: 900_001,
        total: -1000,
        correctsSaleId: corrected.saleId,
        correctionReason: correctionReasonFor({ correctsSaleId: corrected.saleId }),
      });
    });
    const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    const { creditSaleId, invoiceSaleId } = await makeFullInvoice(
      venue.app,
      cookie,
      converted.saleId,
    );
    const rows = await ask({ type: "bills" });
    expect(saleRow(rows, correction)).toMatchObject({ guestName: "Oriol", tableName: "Oriol" });
    expect(saleRow(rows, creditSaleId)).toMatchObject({ guestName: "Nora" });
    expect(saleRow(rows, invoiceSaleId)).toMatchObject({
      guestName: "Nora",
      methods: [{ method: "outside_waitron", last4: null }],
    });
  });

  it("reads the bookings of a page once", async () => {
    await paidAhead("Oriol");
    await paidAhead("Nora");
    const find = vi.spyOn(enabledCustomerBookings(ALL_MODULES)!, "find");
    onTestFinished(() => find.mockRestore());
    expect(await ask({ type: "bills" })).toHaveLength(2);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("lists a payment without a name when no module takes bookings", async () => {
    const { saleId } = await paidAhead("Oriol");
    const [row] = await inTx(venue, async (tx) => {
      const query = parseTransactionsQuery(new URLSearchParams({ type: "bills", preset: "any" }));
      const { rows } = await readFindTransactions(tx, query);
      return withBookingPayments(tx, rows, undefined, randomUUID());
    });
    expect(row).toMatchObject({
      saleId,
      tableName: null,
      methods: [{ method: "outside_waitron" }],
    });
  });
});
