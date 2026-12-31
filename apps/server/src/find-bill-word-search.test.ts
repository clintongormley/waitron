import {
  bookingSlot,
  seedBooking,
  type BookingSeed,
} from "@waitron/bookings/testing/booking-slot.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createDepartment } from "@waitron/venue-service";
import { bookingTables, bookings } from "@waitron/bookings";
import {
  billAdvances,
  billPayments,
  devices,
  diningTables,
  floorZones,
  refunds,
  sales,
  saleSettlements,
  tenders,
  workingOrders,
} from "@waitron/db";
import {
  correctionReasonFor,
  seedBusinessDay,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addDay } from "@waitron/shared";
import { payments } from "@waitron/payments";
import { salesFound } from "./find-bill-word-search.js";
import type { TransactionRow, TransactionsPage } from "./find-bill-types.js";
import type { Logger } from "./logger.js";
import { VENUE_SERVICE } from "./modules.js";
import { inTx, send, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import {
  CUSTOMER_SEARCH_VENUE,
  guestOf,
  moment,
  openList,
  readyList,
} from "./testing/customer-search.js";
import { createTable } from "./testing/live-table.js";
import { markDelivered } from "./testing/full-invoice-give-back.js";
import {
  collect,
  onlyCounter,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { seedReturnedCardSale } from "./testing/returned-sale.js";
import { orderZoneCondition } from "./zone-access.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db);
});
afterEach(() => vi.restoreAllMocks());

const OLD = "2026-10-15T12:00:00.000Z";
const OLD_DAY = { preset: "custom", from: "2026-10-15", to: "2026-10-15" };

let [orders, invoices] = [0, 0];
type Sale = Partial<typeof sales.$inferInsert>;

/** A settled sale; its number is far from every number typed here unless given. */
async function sale(
  values: Sale = {},
  paid: readonly number[] = [values.total ?? 1210],
  settledAt = OLD,
  tipAmount = 0,
) {
  const id = randomUUID();
  await inTx(venue, async (tx) => {
    await tx.insert(sales).values({
      id,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      seriesId: venue.seriesId,
      invoiceNumber: 900_000 + ++invoices,
      issuedAt: OLD,
      issuedOffsetMinutes: 120,
      total: 1210,
      vatBreakdown: [],
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
      fiscalBackend: "verifactu",
      fiscalState: "not_applicable",
      operatorId: venue.operatorId,
      correctionReason: correctionReasonFor(values),
      ...values,
    });
    if (values.correctsSaleId != null) return;
    for (const amount of paid)
      await tx.insert(tenders).values({ saleId: id, method: "cash", amount, settledAt, tipAmount });
    await tx.insert(saleSettlements).values({ saleId: id, settledAt });
  });
  return id;
}

/** An order with its receipt. */
async function receipt(
  order: Partial<typeof workingOrders.$inferInsert> = {},
  values: Sale = {},
  paid?: number[],
  settledAt = OLD,
) {
  const { id: orderId } = await inTx(venue, async (tx) => {
    const zoneId = order.zoneId ?? venue.counterZone;
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, zoneId));
    return seedWorkingOrder(tx, {
      zoneId,
      departmentId: zone!.departmentId,
      serviceMode: "ticket_then_pay",
      orderNumber: 500_000 + ++orders,
      ...order,
    });
  });
  return { orderId, saleId: await sale({ workingOrderId: orderId, ...values }, paid, settledAt) };
}

const guest = (orderId: string, name: string, email?: string) =>
  inTx(venue, (tx) => guestOf(tx, orderId, name, email));

const booked = (tabId: string, contactPhone: string) =>
  inTx(venue, async (tx) =>
    tx.insert(bookings).values({
      ...(await bookingSlot(tx, "2026-10-15", "21:00")),
      partySize: 4,
      contactName: "Ana Vega",
      contactPhone,
      createdBy: venue.adminId,
      status: "seated",
      tabId,
    }),
  );

async function refundOf(
  saleId: string,
  completedAt: string,
  overrides: Partial<typeof refunds.$inferInsert> = {},
) {
  return inTx(venue, async (tx) => {
    const [tender] = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
    const id = randomUUID();
    await tx.insert(refunds).values({
      id,
      saleId,
      tenderId: tender!.id,
      submissionId: randomUUID(),
      fingerprint: id,
      appliedAmount: 200,
      tipAmount: 0,
      reason: "Customer returned",
      authorizedBy: venue.supervisorId,
      requestedBy: venue.supervisorId,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      method: "cash",
      state: "completed",
      createdAt: completedAt,
      completedAt,
      ...overrides,
    });
    return id;
  });
}

type Page = TransactionsPage & { rows: TransactionRow[] };

async function ask(app: Hono, params: Record<string, string>) {
  const query = new URLSearchParams(params);
  const { status, json } = await send(app, venue.cookie, "GET", `/api/transactions?${query}`);
  expect(status, JSON.stringify(json)).toBe(200);
  return json as unknown as Page;
}

/** The till's routes with a list that is ready. */
async function tillWithList() {
  const held = await readyList(suite.db);
  const app = venue.appWith({ customerSearch: { find: held.hits } });
  return {
    held,
    search: (q: string, params: Record<string, string> = {}) =>
      ask(app, { preset: "unchosen", q, ...params }),
  };
}

/** The till's routes while its list is not ready. */
const withoutList = (q: string, params: Record<string, string> = {}) =>
  ask(venue.app, { preset: "any", q, ...params });

const idsOf = ({ rows }: Page) => rows.map(({ transactionId }) => transactionId);

describe("payment rows", () => {
  const filter = { type: "payments", preset: "any" };
  it("finds the table without the word list and keeps refunded card hits under Payments", async () => {
    const { orderId, saleId } = await receipt({ label: "Terrace 4" });
    await inTx(venue, async (tx) => {
      await tx.insert(payments).values({
        workingOrderId: orderId,
        saleId,
        source: "device",
        deviceId: venue.deviceId,
        provider: "fake",
        paymentRef: randomUUID(),
        amount: 1210,
        state: "captured",
        cardLast4: "4242",
      });
    });
    const correction = await sale({ correctsSaleId: saleId, total: -300 });
    const tab = await parked(venue, TORTE);
    await takeContribution(venue, tab, "5.00", { method: "card" });
    await inTx(venue, (tx) =>
      tx.update(payments).set({ cardLast4: "4242" }).where(eq(payments.workingOrderId, tab)),
    );
    const refund = await refundOf(saleId, OLD);
    expect
      .soft(await ask(venue.app, { ...filter, q: "Terrace 4", status: "received" }))
      .toMatchObject({ total: 1 });
    const amountOnly = await sale({ total: 424_200 });
    const related = await sale({ correctsSaleId: amountOnly, total: -500 });
    const { search } = await tillWithList();
    expect(idsOf(await search("4242", filter))).toContain("refund:" + refund);
    const mixed = idsOf(await search("4242", { type: "all", preset: "any" }));
    expect(mixed).toContain("sale:" + correction);
    expect(mixed).toContain("sale:" + related);
  });

  it("returns the date actually searched while the list loads", async () => {
    const page = await ask(venue.app, {
      type: "payments",
      status: "received",
      preset: "unchosen",
      q: "Terrace",
    });
    expect(page.dates).not.toBeNull();
  });

  it("keeps the paid bill after a failed attempt for the same amount", async () => {
    const { orderId, saleId } = await receipt();
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        ...venue.cfg.origin,
        workingOrderId: orderId,
        submissionId: randomUUID(),
        fingerprint: "failed",
        kind: "contribution",
        method: "card",
        requestedBy: venue.operatorId,
        applied: 1210,
        tip: 0,
        state: "failed",
        createdAt: OLD,
        failedAt: OLD,
      }),
    );
    const { search } = await tillWithList();
    const page = await search("12.10", { type: "all", preset: "any" });
    expect(idsOf(page)).toContain("sale:" + saleId);
    expect(page.total).toBe(2);
    const into = await parked(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ status: "abandoned", mergedIntoBillId: into })
        .where(eq(workingOrders.id, orderId)),
    );
    const merged = await search("", { ...filter, status: "failed" });
    expect(merged.rows[0]).toMatchObject({ payment: { state: "failed" } });
    expect(merged.rows[0]).not.toHaveProperty("payment.abandoned");
  });

  it("finds each original charge on a split receipt even after a refund", async () => {
    const { saleId } = await receipt({ label: "Terrace 4", orderNumber: 198 }, {}, [700, 510]);
    const refund = await refundOf(saleId, "2026-10-15T12:15:00.000Z");
    const { search } = await tillWithList();
    expect((await search("", { ...filter, status: "received" })).total).toBe(2);
    expect(await search("", filter)).toMatchObject({ total: 3 });
    expect(idsOf(await search("", filter))[0]).toBe("refund:" + refund);
    expect(idsOf(await search("2.00", filter))).toEqual(["refund:" + refund]);
    for (const amount of ["7.00", "5.10"]) {
      expect(await search(amount, filter)).toMatchObject({
        total: 1,
        rows: [
          {
            issuedAt: OLD,
            payment: {
              saleId,
              place: "Terrace 4",
              orderNumber: 198,
              amount,
              total: "12.10",
              method: "cash",
              state: "received",
            },
          },
        ],
      });
    }
    expect((await search("12.10", { ...filter, status: "outside" })).total).toBe(0);
    expect(
      (await search("", { ...filter, status: "received", staffId: venue.supervisorId })).total,
    ).toBe(0);
    expect(idsOf(await search("", { ...filter, staffId: venue.supervisorId }))).toEqual([
      "refund:" + refund,
    ]);
  });

  it("separates attempts on an open bill and includes the tip in the amount", async () => {
    const workingOrderId = await parked(venue, TORTE);
    const at = "2026-10-15T19:15:00.000Z";
    const states = ["received", "failed", "pending", "declined"] as const;
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values(
        states.map((state, i) => ({
          ...venue.cfg.origin,
          workingOrderId,
          submissionId: randomUUID(),
          fingerprint: "f",
          kind: "contribution" as const,
          method: "card" as const,
          requestedBy: venue.operatorId,
          applied: state === "failed" ? 1750 : 700 + i,
          tip: 50,
          state,
          createdAt: OLD,
          receivedAt: state === "received" || state === "declined" ? at : null,
          failedAt: state === "failed" ? at : null,
        })),
      ),
    );
    const options = await send(venue.app, venue.cookie, "GET", "/api/find-bill/options");
    expect(options.json).toMatchObject({
      transactionStaff: expect.arrayContaining([expect.objectContaining({ id: venue.operatorId })]),
    });
    const { search } = await tillWithList();
    expect((await search("14:00", { type: "all", ...OLD_DAY })).rows).toContainEqual(
      expect.objectContaining({
        payment: expect.objectContaining({ state: "failed", amount: "18.00" }),
      }),
    );
    for (const state of states)
      expect(await search("", { ...filter, status: state })).toMatchObject({
        total: 1,
        rows: [
          {
            payment: {
              workingOrderId,
              state,
              total: "18.00",
              bill: { workingOrderId, orderStatus: "open" },
            },
          },
        ],
      });
    expect(await search("7.50", filter)).toMatchObject({
      total: 1,
      rows: [
        {
          issuedAt: at,
          payment: { amount: "7.50", tip: "0.50", state: "received" },
        },
      ],
    });
    expect((await search("21:15", { ...OLD_DAY, type: "payments" })).total).toBe(2);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, workingOrderId)),
    );
    expect(await search("", { ...filter, status: "failed" })).toMatchObject({
      rows: [{ payment: { abandoned: true } }],
    });
    const previous = { ...filter, preset: "custom", from: "2026-10-14", to: "2026-10-14" };
    expect((await search("21:15", previous)).total).toBe(0);
  });

  it("keeps a card match on its own charge and counts an advance only once", async () => {
    const id = await parked(venue, TORTE);
    const advance = await takeContribution(venue, id, "4.00", { ownReceipt: true });
    const [linked] = await suite.db.select().from(billAdvances);
    await sale({ correctsSaleId: linked!.advanceSaleId, total: -100 });
    const result = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        method: "card",
        entry: "manual",
        amount: "5.00",
        applied: "5.00",
        tip: "0.00",
      },
    );
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    await inTx(venue, (tx) =>
      tx.update(payments).set({ cardLast4: "0091" }).where(eq(payments.workingOrderId, id)),
    );
    const { search } = await tillWithList();
    const places = { type: "all", preset: "any", zoneId: venue.counterZone };
    expect(idsOf(await search("", places))).toContain("sale:" + linked!.advanceSaleId);
    expect(idsOf(await search("", { ...places, zoneId: venue.zoneId }))).not.toContain(
      "sale:" + linked!.advanceSaleId,
    );
    expect((await search("", filter)).total).toBe(2);
    expect(await search("4.00", filter)).toMatchObject({
      total: 1,
      rows: [{ payment: { id: advance, total: "18.00" } }],
    });
    for (const page of [
      await search("", { ...filter, status: "outside" }),
      await search("0091", filter),
      await search("0091", { type: "all", preset: "any" }),
    ])
      expect(page).toMatchObject({
        total: 1,
        rows: [{ payment: { last4: "0091", amount: "5.00" } }],
      });
  });

  it("keeps an unfinished customer refund in its zone without a staff member", async () => {
    const { saleId } = await receipt();
    const id = await refundOf(saleId, OLD, {
      source: "customer",
      requestedBy: null,
      authorizedBy: null,
      deviceId: null,
      method: "card",
      provider: "recorded-provider",
      providerPaymentRef: saleId,
      state: "pending",
      completedAt: null,
    });
    const query = { type: "refund", preset: "any" };
    const pending = "pending:" + id;
    expect(idsOf(await ask(venue.app, query))).toEqual([pending]);
    expect(idsOf(await ask(venue.app, { ...query, zoneId: venue.zoneId }))).toEqual([]);
    expect(idsOf(await ask(venue.app, { ...query, zoneId: venue.counterZone }))).toEqual([pending]);
  });

  it("lists an unfinished refund under both Payments and Refunds", async () => {
    const { orderId, saleId } = await receipt();
    await inTx(venue, (tx) =>
      seedReturnedCardSale(tx, {
        billId: orderId,
        nodeId: venue.cfg.nodeId,
        templateSaleId: saleId,
        deviceId: venue.deviceId,
        personId: venue.supervisorId,
      }),
    );
    const [refund] = await suite.db.select().from(refunds);
    const { search } = await tillWithList();
    const pending = "pending:" + refund!.id;
    expect(idsOf(await search("", { ...filter, type: "refund" }))).toEqual([pending]);
    expect(idsOf(await search("", filter))).toContain(pending);
    expect(idsOf(await search("", { ...filter, status: "received" }))).not.toContain(pending);
  });

  it("shows matching parts in Any kind and keeps a bill that matches in its own right", async () => {
    const split = await sale({ invoiceNumber: 112233 }, [700, 510]);
    const whole = await sale({ total: 700 });
    const same = await sale({ total: 1400 }, [700, 700]);
    const independent = await sale({ total: 200000, invoiceNumber: 1187 }, [118700, 81300]);
    const { search } = await tillWithList();
    const any = { type: "all", preset: "any" };
    const page = await search("7.00", any);
    expect(page.total).toBe(4);
    expect(idsOf(page)).toContain("sale:" + whole);
    expect(page.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          payment: expect.objectContaining({ saleId: split, amount: "7.00" }),
        }),
        expect.objectContaining({
          payment: expect.objectContaining({ saleId: same, amount: "7.00" }),
        }),
      ]),
    );
    expect(new Set(idsOf(page)).size).toBe(4);
    expect(await search("1187", any)).toMatchObject({
      total: 2,
      rows: [
        { transactionId: "sale:" + independent },
        { payment: { saleId: independent, amount: "1187.00" } },
      ],
    });
    expect((await search("14:00", any)).total).toBe(10);
    expect((await search("", any)).total).toBe(4);
  });

  it("shows a tipped whole bill once by time and its payment by charged amount", async () => {
    const id = await sale({}, [1310], OLD, 100);
    const { search } = await tillWithList();
    const any = { type: "all", preset: "any" };
    expect(idsOf(await search("14:00", any))).toEqual(["sale:" + id]);
    expect(await search("13.10", any)).toMatchObject({
      total: 1,
      rows: [{ payment: { saleId: id, amount: "13.10", tip: "1.00" } }],
    });
  });

  it("hides another zone's payment on a still-open table", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    await takeContribution(venue, tabId, "4.00");
    const { search } = await tillWithList();
    expect((await search("", filter)).total).toBe(1);
    await onlyCounter(venue);
    expect((await search("", filter)).total).toBe(0);
  });

  it("applies the device zone to a split payment found by amount", async () => {
    await receipt({ zoneId: venue.zoneId }, {}, [700, 510]);
    const { search } = await tillWithList();
    const any = { type: "all", preset: "any" };
    expect(await search("7.00", any)).toMatchObject({
      total: 1,
      rows: [{ payment: { amount: "7.00" } }],
    });
    await onlyCounter(venue);
    expect((await search("7.00", any)).total).toBe(0);
  });

  it("shows a collected payment once and hides it outside the device zones", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    await collect(venue, id, "18.00");
    await receipt({ zoneId: venue.zoneId });
    const { search } = await tillWithList();
    expect((await search("", filter)).total).toBe(2);
    await onlyCounter(venue);
    expect(await search("", filter)).toMatchObject({
      total: 1,
      rows: [{ payment: { workingOrderId: id, amount: "18.00" } }],
    });
  });
});

describe("with the list ready", () => {
  it("searches venue minutes either side of a colon time, separately from money and visit matches", async () => {
    const breakfast = await sale({}, undefined, "2026-10-15T07:15:00.000Z");
    const first = await sale({}, undefined, "2026-10-15T19:05:00.000Z");
    const last = await sale({}, undefined, "2026-10-15T19:25:59.999Z");
    const other = await sale({ total: 2115 }, undefined, "2026-10-15T19:26:00.000Z");
    const refund = await refundOf(other, "2026-10-15T19:12:00.000Z");
    const previous = await sale({}, undefined, "2026-10-14T19:15:00.000Z");
    const { search } = await tillWithList();
    expect(idsOf(await search("9:15", { type: "all", ...OLD_DAY }))).toEqual([`sale:${breakfast}`]);
    const today = [`sale:${last}`, `refund:${refund}`, `sale:${first}`];
    expect(idsOf(await search("21:15", { type: "all", ...OLD_DAY }))).toEqual(today);
    expect(idsOf(await search("21:15", { type: "all" }))).toEqual([...today, `sale:${previous}`]);
    expect(idsOf(await search("21:15", { type: "paid", ...OLD_DAY }))).toEqual([
      today[0],
      today[2],
    ]);
    expect(idsOf(await search("21.15", { type: "paid" }))).toEqual([`sale:${other}`]);
  });

  it("matches an open order across midnight but honours the chosen local day without the index", async () => {
    const id = await parked(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ openedAt: "2026-10-15T21:55:00.000Z" })
        .where(eq(workingOrders.id, id)),
    );
    const query = { q: "00:05", ...OLD_DAY };
    for (const type of ["open", "all"]) {
      expect(idsOf(await ask(venue.app, { ...query, type }))).toEqual([`bill:${id}`]);
      expect(idsOf(await ask(venue.app, { ...query, type, q: "00:06" }))).toEqual([]);
      expect(
        idsOf(await ask(venue.app, { ...query, type, from: "2026-10-16", to: "2026-10-16" })),
      ).toEqual([]);
    }
  });

  it("finds an online order by its guest's name and email", async () => {
    const { orderId, saleId } = await receipt();
    await guest(orderId, "Marta Ruiz", "marta@example.org");
    await receipt();
    const { search } = await tillWithList();
    for (const q of ["ruiz mar", "marta@example.org"])
      expect(await search(q), q).toMatchObject({
        total: 1,
        dates: null,
        rows: [{ transactionId: `sale:${saleId}` }],
      });
    expect(await search("marta vega")).toMatchObject({ total: 0, rows: [] });
  });

  it("finds a table by the phone of its booking, on any date", async () => {
    const { orderId, saleId } = await receipt();
    await booked(orderId, "+34 612 345 678");
    const { search } = await tillWithList();
    for (const params of [{ preset: "unchosen" }, { preset: "any" }])
      expect(idsOf(await search("612345678", params))).toEqual([`sale:${saleId}`]);
  });

  it("finds nothing of a zone the device may not see, by name, phone, number or amount", async () => {
    const hidden = await receipt(
      { zoneId: venue.zoneId, orderNumber: 1187 },
      { total: 4321, invoiceNumber: 2299 },
    );
    const seen = await receipt({ orderNumber: 11_870 }, { total: 4321, invoiceNumber: 22_990 });
    for (const { orderId } of [hidden, seen]) {
      await guest(orderId, "Marta Ruiz");
      await booked(orderId, "+34 612 345 678");
    }
    await refundOf(hidden.saleId, "2026-10-16T12:00:00.000Z");
    const { search } = await tillWithList();
    const typed = ["marta", "612345678", "1187", "2299", "43.21", "43.21 marta"];
    // The refund is of another amount.
    for (const q of typed) expect((await search(q)).total, q).toBe(q === "43.21" ? 2 : 3);
    await onlyCounter(venue);
    for (const q of typed) {
      const page = await search(q);
      expect(idsOf(page), q).toEqual([`sale:${seen.saleId}`]);
      expect(page.total, q).toBe(1);
    }
  });

  it("reads no sale of an order the device may not see", async () => {
    const hidden = await receipt({ zoneId: venue.zoneId, orderNumber: 1187, label: "Marta" });
    const seen = await receipt({ label: "Marta 1187" });
    const { held } = await tillWithList();
    const read = async () => {
      const hits = (await held.hits("1187"))!;
      expect(hits.orderNumber).toEqual([hidden.orderId]);
      return inTx(venue, async (tx) => {
        const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
        const inZones = await orderZoneCondition(tx, device!.deviceProfileId);
        const { all, exact } = await salesFound(tx, hits, "1187", inZones);
        const { rows } = await tx.execute<{ value: string }>(sql`select value from ${all}`);
        return { all: rows.map(({ value }) => value).sort(), exact };
      });
    };
    expect(await read()).toEqual({
      all: [hidden.saleId, seen.saleId].sort(),
      exact: [hidden.saleId],
    });
    await onlyCounter(venue);
    expect(await read()).toEqual({ all: [seen.saleId], exact: [] });
  });

  it("keeps another department out of both the count and rows on a restricted till", async () => {
    const { saleId } = await receipt();
    const annex = await inTx(venue, async (tx) => {
      const department = await createDepartment(tx, { name: "Annex", tradingName: "Annex" });
      await tx
        .update(floorZones)
        .set({ departmentId: department.id })
        .where(eq(floorZones.id, venue.zoneId));
      return department.id;
    });
    await receipt({ zoneId: venue.zoneId });
    const any = { preset: "any" };
    expect(await ask(venue.app, { ...any, type: "paid", departmentId: annex })).toMatchObject({
      total: 1,
    });
    await onlyCounter(venue);
    for (const type of ["payments", "paid", "all"]) {
      const page = await ask(venue.app, { ...any, type });
      expect(page).toMatchObject({
        total: 1,
        rows: [type === "payments" ? { payment: { saleId } } : { saleId }],
      });
      expect(await ask(venue.app, { ...any, type, departmentId: annex })).toMatchObject({
        total: 0,
        rows: [],
      });
    }
  });

  it("shows a payment without a recorded zone only under Any zone", async () => {
    const { saleId } = await receipt({ zoneId: null, departmentId: null, serviceMode: null });
    await onlyCounter(venue);
    const filter = { type: "payments", preset: "any" };
    expect(await ask(venue.app, filter)).toMatchObject({
      total: 1,
      rows: [{ payment: { saleId } }],
    });
    expect(await ask(venue.app, { ...filter, zoneId: venue.counterZone })).toMatchObject({
      total: 0,
      rows: [],
    });
  });

  it("still finds, on a device limited to some zones, a sale that belongs to no order", async () => {
    const id = await sale({ invoiceNumber: 2299 });
    const { search } = await tillWithList();
    await onlyCounter(venue);
    expect(idsOf(await search("2299"))).toEqual([`sale:${id}`]);
  });

  it("finds a returned receipt of a hidden zone's bill by its own fields, never by the bill's", async () => {
    const customer = { counterpartyLegalName: "Harbour Foods", counterpartyTaxId: "B12345674" };
    const hidden = await receipt(
      { zoneId: venue.zoneId, label: "Marta", orderNumber: 1187 },
      { ...customer, total: 4321 },
    );
    await guest(hidden.orderId, "Rosa Gil");
    const returned = await inTx(venue, async (tx) => {
      const id = await seedReturnedCardSale(tx, {
        billId: hidden.orderId,
        nodeId: venue.cfg.nodeId,
        templateSaleId: hidden.saleId,
        deviceId: venue.deviceId,
        personId: venue.supervisorId,
      });
      await tx.update(payments).set({ cardLast4: "0091" }).where(eq(payments.saleId, id));
      return id;
    });
    await markDelivered(venue, returned, { medium: "email", recipient: "pepper@example.org" });
    const { search } = await tillWithList();
    const own = [
      "harbour",
      "B12345674",
      "pepper@example.org",
      "0091",
      "43.21",
      `old-${hidden.orderId}/1`,
      "foods 0091",
    ];
    const ofBill = ["marta", "rosa", "1187", "marta harbour", "rosa 0091"];
    for (const q of [...own, ...ofBill])
      expect(idsOf(await search(q)), q).toContain(`sale:${returned}`);
    await onlyCounter(venue);
    for (const q of own)
      expect(await search(q), q).toMatchObject({
        total: 1,
        rows: [{ transactionId: `sale:${returned}` }],
      });
    for (const q of ofBill) expect(await search(q), q).toMatchObject({ total: 0, rows: [] });
  });

  it("finds the same whether or not a hidden zone holds the email typed", async () => {
    await receipt({ label: "Marta Ruiz, UK, at example org" });
    const whole = await receipt();
    await guest(whole.orderId, "Ana", "marta.ruiz@example.org.es");
    const { search } = await tillWithList();
    await onlyCounter(venue);
    const typed = ["marta.ruiz@example.org", "marta.ruiz@example.org.uk"];
    const before = [];
    for (const q of typed) before.push(idsOf(await search(q)));
    const hidden = await receipt({ zoneId: venue.zoneId });
    await guest(hidden.orderId, "Bruno", "marta.ruiz@example.org.uk");
    const after = [];
    for (const q of typed) after.push(idsOf(await search(q)));
    expect(after).toEqual(before);
    expect(after).toEqual([[`sale:${whole.saleId}`], []]);
  });

  it("finds the same whether or not a hidden zone holds the phone typed in pieces", async () => {
    const seen = await receipt({ label: "Room 612 at 345" });
    const { search } = await tillWithList();
    await onlyCounter(venue);
    expect(idsOf(await search("612 345"))).toEqual([`sale:${seen.saleId}`]);
    await receipt({ zoneId: venue.zoneId, label: "Marta 612345" });
    expect(idsOf(await search("612 345"))).toEqual([`sale:${seen.saleId}`]);
  });

  it("still finds a visible bill by the guest of a hidden one merged into it or reopened as it", async () => {
    const hidden = { zoneId: venue.zoneId };
    const [into, merged] = [await receipt(), await receipt(hidden)];
    const [old, reopened] = [await receipt(hidden), await receipt()];
    await guest(merged.orderId, "Marta Ruiz");
    await guest(old.orderId, "Marta Vega");
    await inTx(venue, async (tx) => {
      const change = (id: string, values: Partial<typeof workingOrders.$inferInsert>) =>
        tx.update(workingOrders).set(values).where(eq(workingOrders.id, id));
      await change(merged.orderId, { status: "abandoned", mergedIntoBillId: into.orderId });
      await change(old.orderId, { status: "placed" });
      await change(reopened.orderId, { reopenedFrom: old.orderId });
    });
    const { search } = await tillWithList();
    await onlyCounter(venue);
    expect(idsOf(await search("ruiz"))).toEqual([`sale:${into.saleId}`]);
    expect(idsOf(await search("vega"))).toEqual([`sale:${reopened.saleId}`]);
  });

  it("1187 lists order 1187 first, though newer phones and invoices contain it", async () => {
    const at = (day: number) => `2026-10-${day}T12:00:00.000Z`;
    const order = await receipt({ orderNumber: 1187 }, { issuedAt: at(10) });
    const invoice = await receipt({}, { issuedAt: at(11), invoiceNumber: 1187 });
    const phone = await receipt({}, { issuedAt: at(13) });
    await booked(phone.orderId, "600 118 700");
    const longer = await receipt({ orderNumber: 11_875 }, { issuedAt: at(12) });
    const amount = await receipt({}, { issuedAt: at(14), total: 118_700 });
    const { search } = await tillWithList();
    const [first, second, third, fourth, last] = [order, invoice, phone, longer, amount].map(
      ({ saleId }) => `sale:${saleId}`,
    );
    expect(idsOf(await search("1187"))).toEqual([first, second, third, fourth, last]);
    expect(idsOf(await search("1187 €"))).toEqual([first, second, last, third, fourth]);
  });

  it("Dining 5 lists that table's bills before others that only hold a 5", async () => {
    const at = (day: number) => `2026-10-${day}T12:00:00.000Z`;
    const [five, six] = await inTx(venue, async (tx) => [
      (await createTable(tx, { label: "Dining 5", zoneId: venue.counterZone })).id,
      (await createTable(tx, { label: "Dining 6", zoneId: venue.counterZone })).id,
    ]);
    const older = await receipt({ deliveryTableId: five }, { issuedAt: at(10) }, [1210]);
    const newer = await receipt({ deliveryTableId: five }, { issuedAt: at(11) }, [1210]);
    const numbered = await receipt(
      { deliveryTableId: six },
      { issuedAt: at(12), invoiceNumber: 5 },
    );
    const amount = await receipt({ deliveryTableId: six }, { issuedAt: at(13), total: 500 });
    const correction = await sale({ correctsSaleId: amount.saleId, total: -100, issuedAt: at(14) });
    const open = async (deliveryTableId: string, orderNumber: number) => {
      const id = await parked(venue, "Small beer");
      await inTx(venue, (tx) =>
        tx
          .update(workingOrders)
          .set({ deliveryTableId, orderNumber })
          .where(eq(workingOrders.id, id)),
      );
      return id;
    };
    const openFive = await open(five!, 700_001);
    const openSix = await open(six!, 5);
    const { search: indexed } = await tillWithList();
    const places = (page: Page) => {
      const known = new Map([
        [`bill:${openFive}`, 5],
        [`bill:${openSix}`, 6],
        [`sale:${older.saleId}`, 5],
        [`sale:${newer.saleId}`, 5],
        [`sale:${numbered.saleId}`, 6],
        [`sale:${amount.saleId}`, 6],
        [`sale:${correction}`, 6],
      ]);
      return idsOf(page).map((id) => known.get(id));
    };
    const kinds: Record<string, string>[] = [
      { type: "all" },
      { type: "bills" },
      { type: "paid" },
      { type: "open" },
      {},
    ];
    for (const [list, search] of [
      ["ready", indexed],
      ["not ready", withoutList],
    ] as const) {
      // The till always sends a kind; without one or the list, the best word match leads.
      for (const params of kinds.filter(({ type }) => list === "ready" || type)) {
        const found = places(await search("dining 5", params));
        const which = `${list} ${JSON.stringify(params)}`;
        expect.soft(found, which).toEqual([...found].sort());
        expect.soft(found, which).toContain(5);
        expect.soft(found, which).toContain(6);
      }
      const paid = await search("dining 5", { type: "payments" });
      const paidAt = paid.rows.map(
        (row) => (row as unknown as { payment: { place: string } }).payment.place,
      );
      expect.soft(paidAt, list).toEqual([...paidAt].sort());
      expect.soft(paidAt, list).toEqual(expect.arrayContaining(["Dining 5", "Dining 6"]));
      for (const number of ["5", "A/5"])
        expect
          .soft(idsOf(await search(number, { type: "paid" }))[0], `${list} ${number}`)
          .toBe(`sale:${numbered.saleId}`);
    }
  });

  it("puts a seated party and a kept table name before a newer bill matching the number elsewhere", async () => {
    const open = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      tx.update(diningTables).set({ label: "Dining 5" }).where(eq(diningTables.id, open.tableId)),
    );
    const kept = await receipt({ deliveryTableLabel: "Dining 5" });
    const partial = await receipt(
      { deliveryTableLabel: "Dining 6", orderNumber: 5 },
      {},
      undefined,
      "2030-10-16T12:00:00.000Z",
    );
    const { search } = await tillWithList();
    for (const [list, read] of [
      ["ready", search],
      ["not ready", withoutList],
    ] as const)
      expect
        .soft(idsOf(await read("dining 5", { type: "all", preset: "any" })), list)
        .toEqual([`bill:${open.partyId}`, `sale:${kept.saleId}`, `sale:${partial.saleId}`]);
  });

  it("puts a table whose name holds a comma before a newer bill that only holds its words", async () => {
    const [five, six] = await inTx(venue, async (tx) => [
      (await createTable(tx, { label: "Dining, 5", zoneId: venue.counterZone })).id,
      (await createTable(tx, { label: "Dining, 6", zoneId: venue.counterZone })).id,
    ]);
    const seated = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(diningTables)
        .set({ label: "Dining, 7" })
        .where(eq(diningTables.id, seated.tableId)),
    );
    const at = (day: number) => `2026-10-${day}T12:00:00.000Z`;
    const placed = await receipt({ deliveryTableId: five }, {}, undefined, at(11));
    const kept = await receipt({ deliveryTableLabel: "Dining, 5" }, {}, undefined, at(10));
    const partial = await receipt(
      { deliveryTableId: six, orderNumber: 5 },
      {},
      undefined,
      "2030-10-16T12:00:00.000Z",
    );
    const partialSeven = await receipt(
      { deliveryTableId: six, orderNumber: 7 },
      {},
      undefined,
      "2030-10-17T12:00:00.000Z",
    );
    const { search } = await tillWithList();
    for (const [list, read] of [
      ["ready", search],
      ["not ready", withoutList],
    ] as const) {
      const inOrder = [placed, kept, partial].map(({ saleId }) => `sale:${saleId}`);
      const paid = idsOf(await read("Dining, 5", { type: "paid", preset: "any" }));
      expect
        .soft(
          paid.filter((id) => inOrder.includes(id)),
          list,
        )
        .toEqual(inOrder);
      const all = idsOf(await read("Dining, 7", { type: "all", preset: "any" }));
      expect.soft(all[0], list).toBe(`bill:${seated.partyId}`);
      expect.soft(all, list).toContain(`sale:${partialSeven.saleId}`);
    }
  });

  it("5 lists the payment of receipt 5 before a newer one at a table named 5, list or no list", async () => {
    const five = await inTx(venue, (tx) =>
      createTable(tx, { label: "5", zoneId: venue.counterZone }),
    );
    const at = (day: number) => `2026-10-${day}T12:00:00.000Z`;
    const numbered = await receipt({}, { invoiceNumber: 5 }, undefined, at(10));
    const seated = await receipt({ deliveryTableId: five.id }, {}, undefined, at(12));
    const other = await receipt({ label: "Party 5" }, {}, undefined, at(13));
    const { search } = await tillWithList();
    const app = (find: ReturnType<typeof openList>["hits"]) => (q: string) =>
      ask(venue.appWith({ customerSearch: { find } }), { type: "payments", preset: "any", q });
    for (const [list, read] of [
      ["ready", (q: string) => search(q, { type: "payments", preset: "any" })],
      ["loading", app(openList(suite.db).hits)],
      ["failed", app(async () => undefined)],
    ] as const) {
      const paid = async (q: string) =>
        (await read(q)).rows.map(
          (row) => (row as unknown as { payment: { saleId: string } }).payment.saleId,
        );
      expect.soft(await paid("5"), list).toEqual([numbered, seated, other].map((r) => r.saleId));
      for (const q of ["A/5", "a/5"])
        expect.soft(await paid(q), `${list} ${q}`).toEqual([numbered.saleId]);
    }
    const dated = { type: "payments", preset: "custom", from: "2026-10-10", to: "2026-10-10" };
    expect((await withoutList("A/5", dated)).total).toBe(1);
  });

  it("40 lists receipt 40 in Any kind before a newer part payment of 40.00, list or no list", async () => {
    const numbered = await receipt({}, { invoiceNumber: 40, total: 5_210 }, [4_000, 1_210]);
    await receipt({}, { total: 5_000 }, [4_000, 1_000]);
    const { search } = await tillWithList();
    const query = { type: "all", preset: "any" };
    const without = venue.appWith({ customerSearch: { find: async () => undefined } });
    for (const page of [await search("40", query), await ask(without, { ...query, q: "40" })])
      expect.soft(idsOf(page)[0]).toBe("sale:" + numbered.saleId);
  });

  it("without the list, a hidden bill's number finds no payment, though a returned receipt's own does", async () => {
    const hidden = await receipt({ zoneId: venue.zoneId, orderNumber: 1187 }, { invoiceNumber: 5 });
    await inTx(venue, (tx) =>
      seedReturnedCardSale(tx, {
        billId: hidden.orderId,
        nodeId: venue.cfg.nodeId,
        templateSaleId: hidden.saleId,
        deviceId: venue.deviceId,
        personId: venue.supervisorId,
      }),
    );
    const returned = `old-${hidden.orderId}/1`;
    const finds = async (q: string) => (await withoutList(q, { type: "payments" })).total > 0;
    for (const q of ["A/5", "1187", returned]) expect(await finds(q), q).toBe(true);
    await onlyCounter(venue);
    for (const q of ["A/5", "1187"]) expect(await finds(q), q).toBe(false);
    expect(await finds(returned)).toBe(true);
  });

  it("5 lists receipt 5 before the bills of a table named 5", async () => {
    const five = await inTx(venue, (tx) =>
      createTable(tx, { label: "5", zoneId: venue.counterZone }),
    );
    const at = (day: number) => `2026-10-${day}T12:00:00.000Z`;
    const numbered = await receipt({}, { issuedAt: at(10), invoiceNumber: 5 });
    const seated = await receipt({ deliveryTableId: five.id }, { issuedAt: at(11) });
    const other = await receipt({ label: "Party 5" }, { issuedAt: at(12) });
    const { search } = await tillWithList();
    const inOrder = [numbered, seated, other].map(({ saleId }) => `sale:${saleId}`);
    for (const params of [{ type: "paid" }, {}] as Record<string, string>[])
      expect(idsOf(await search("5", params))).toEqual(inOrder);
    expect(idsOf(await withoutList("5", { type: "paid" }))).toEqual(inOrder);
  });

  it("lists an amount written as money before what its words find, and a plain one after", async () => {
    const at = (day: number) => `2026-10-${day}T12:00:00.000Z`;
    const words = await receipt({ label: "Party 12.50" }, { issuedAt: at(12) });
    const amount = await receipt({}, { issuedAt: at(10), total: 1250 });
    const twelve = await receipt({}, { issuedAt: at(14), total: 1200 });
    const { search } = await tillWithList();
    const ids = (...found: { saleId: string }[]) => found.map(({ saleId }) => `sale:${saleId}`);
    expect(idsOf(await search("12.50"))).toEqual(ids(amount, words));
    expect(idsOf(await search("12"))).toEqual(ids(words, twelve));
  });

  it("finds totals and part payments without expanding their visits in Paid and Any kind", async () => {
    const whole = await sale({ total: 700 }, [300, 400]);
    const large = await sale({ total: 123_450 });
    const split = await sale({}, [700, 510]);
    const hidden = await receipt({ zoneId: venue.zoneId }, { total: 700 });
    const other = await sale();
    const refund = await refundOf(other, OLD);
    await onlyCounter(venue);
    const held = await readyList(suite.db);
    const find = vi.fn(held.hits);
    const app = venue.appWith({ customerSearch: { find } });
    for (const type of ["paid", "all"]) {
      const page = await ask(app, { type, preset: "unchosen", q: "7.00" });
      expect.soft(await find.mock.results.at(-1)!.value).toMatchObject({ amount: [] });
      expect(idsOf(page)).toContain("sale:" + whole);
      expect(idsOf(page)).not.toContain("sale:" + hidden.saleId);
      expect(page.rows).toContainEqual(
        expect.objectContaining(
          type === "paid"
            ? { transactionId: "sale:" + split, amountMatch: "payment" }
            : { payment: expect.objectContaining({ saleId: split, amount: "7.00" }) },
        ),
      );
      expect(idsOf(await ask(app, { type, ...OLD_DAY, q: "7.00" }))).toContain("sale:" + whole);
      expect(idsOf(await ask(app, { type, preset: "any", q: "1 234,50" }))).toEqual([
        "sale:" + large,
      ]);
      expect.soft(await find.mock.results.at(-1)!.value).toMatchObject({ amount: [] });
      expect(page.total).toBe(2);
    }
    expect(idsOf(await ask(app, { type: "all", preset: "any", q: "2.00" }))).toEqual([
      "refund:" + refund,
    ]);
  });

  it("lists by an amount only what is of that amount, or was paid by a part of it", async () => {
    const { saleId } = await receipt({ label: "Terrace" });
    const refund = await refundOf(saleId, "2026-10-17T12:00:00.000Z");
    const correction = await sale({ correctsSaleId: saleId, total: -300 });
    const named = await receipt({ label: "Party 2.00" }, { total: 5000 });
    const { search } = await tillWithList();
    const [receiptRow, refundRow, correctionRow] = [
      `sale:${saleId}`,
      `refund:${refund}`,
      `sale:${correction}`,
    ];
    for (const [q, rows] of [
      ["12.10", [receiptRow]],
      ["-3,00", [correctionRow]],
      ["2.00", [refundRow, `sale:${named.saleId}`]],
    ] as const) {
      for (const params of [{}, { preset: "any" }, OLD_DAY] as object[]) {
        const page = await search(q, params as Record<string, string>);
        const listed = params === OLD_DAY ? rows.filter((row) => row !== refundRow) : [...rows];
        expect(idsOf(page), q).toEqual(listed);
        expect(page.total, q).toBe(listed.length);
      }
    }
    expect(
      idsOf(await search("", { type: "all", preset: "any", zoneId: venue.counterZone })),
    ).toContain(correctionRow);
    expect((await search("terrace 12.10")).total).toBe(3);
  });

  it("lists by an amount a receipt paid in two parts, one of them that amount", async () => {
    const saleId = await sale({}, [700, 510]);
    const { search } = await tillWithList();
    for (const q of ["7.00", "5.10"])
      expect(await search(q), q).toMatchObject({
        total: 1,
        rows: [{ transactionId: `sale:${saleId}`, amountMatch: "payment" }],
      });
  });

  it("finds a bill by two numbers typed together, though they also read as one amount", async () => {
    const { saleId } = await receipt({ orderNumber: 1187 }, { total: 4321 });
    const one = await receipt({}, { total: 123_450 });
    const { search } = await tillWithList();
    for (const q of ["1187 43.21", "43.21 1187"])
      expect(idsOf(await search(q)), q).toEqual([`sale:${saleId}`]);
    expect(idsOf(await search("1 234,50"))).toEqual([`sale:${one.saleId}`]);
  });

  it("lists a refund of another amount after the receipt of the amount typed", async () => {
    const { saleId } = await receipt({ label: "Party 12 10" });
    const refund = await refundOf(saleId, "2026-10-17T12:00:00.000Z");
    const { search } = await tillWithList();
    expect(idsOf(await search("12.10"))).toEqual([`sale:${saleId}`, `refund:${refund}`]);
  });

  it("finds an invoice number of 16 digits typed in full", async () => {
    const id = await sale({ invoiceNumber: 1_000_000_000_000_001 });
    const longest = await sale({ invoiceNumber: Number.MAX_SAFE_INTEGER });
    const { search } = await tillWithList();
    expect(idsOf(await search("1000000000000001"))).toEqual([`sale:${id}`]);
    expect(idsOf(await search("9007199254740991"))).toEqual([`sale:${longest}`]);
    for (const q of ["9007199254740992", "9".repeat(60)])
      expect(await search(q), q).toMatchObject({ total: 0 });
  });

  it("lists the refund and the correction of the order it found", async () => {
    const { orderId, saleId } = await receipt();
    await guest(orderId, "Marta Ruiz");
    const correction = await sale({
      correctsSaleId: saleId,
      total: -100,
      issuedAt: "2026-10-16T12:00:00.000Z",
    });
    const refund = await refundOf(saleId, "2026-10-17T12:00:00.000Z");
    const { search } = await tillWithList();
    const all = [`refund:${refund}`, `sale:${correction}`, `sale:${saleId}`];
    expect(idsOf(await search("marta"))).toEqual(all);
    const day = (on: string) => ({ preset: "custom", from: on, to: on });
    expect(idsOf(await search("marta", day("2026-10-17")))).toEqual([all[0]]);
    expect(idsOf(await search("marta", day("2026-10-16")))).toEqual([all[1]]);
  });

  it("keeps the kind, the staff and a chosen date", async () => {
    const old = await receipt({ label: "Marta" });
    const others = await receipt({ label: "Marta" }, { operatorId: venue.supervisorId });
    const today = await receipt({ label: "Marta" }, { issuedAt: new Date().toISOString() });
    await receipt({ label: "Bruno" });
    const refund = await refundOf(old.saleId, "2026-10-17T12:00:00.000Z");
    const { search } = await tillWithList();
    expect((await search("marta")).total).toBe(4);
    expect(idsOf(await search("marta", { type: "refund" }))).toEqual([`refund:${refund}`]);
    expect(idsOf(await search("marta", { staffId: venue.supervisorId, type: "sale" }))).toEqual([
      `sale:${others.saleId}`,
    ]);
    expect(idsOf(await search("marta", { preset: "today" }))).toEqual([`sale:${today.saleId}`]);
    expect(idsOf(await search("marta", OLD_DAY)).sort()).toEqual(
      [`sale:${old.saleId}`, `sale:${others.saleId}`].sort(),
    );
  });

  it("with no words typed, unchosen means Today and every sale of it", async () => {
    await receipt();
    const { saleId } = await receipt({}, { issuedAt: new Date().toISOString() });
    const { search } = await tillWithList();
    const page = await search("");
    expect(page.dates).not.toBeNull();
    expect(idsOf(page)).toEqual([`sale:${saleId}`]);
  });

  it("reads Overpaid without the list", async () => {
    const { held } = await tillWithList();
    const find = vi.fn(held.hits);
    const page = await ask(venue.appWith({ customerSearch: { find } }), {
      preset: "unchosen",
      q: "marta",
      type: "overpaid",
    });
    expect(page.dates).not.toBeNull();
    expect(find).not.toHaveBeenCalled();
  });
});

describe("with more than a thousand matches", () => {
  /** `count` receipts at a table named Terrace 1187, the first the newest; the two newest are in a
   * zone the counter's device may not see. */
  async function terrace(count: number, oldestSettledAt = OLD, varied = false, isolate = false) {
    const [{ orderId, saleId }] = [await receipt({ label: "Terrace 1187", zoneId: venue.zoneId })];
    const made = await inTx(venue, async (tx) => {
      const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, orderId));
      const [template] = await tx.select().from(sales).where(eq(sales.id, saleId));
      const ids: string[] = [];
      for (let i = 0; i < count - 1; i++) {
        const [id, workingOrderId] = [randomUUID(), randomUUID()];
        await tx.insert(workingOrders).values({
          ...order!,
          id: workingOrderId,
          orderNumber: i === count - 2 ? 1187 : 600_000 + i,
          zoneId: (isolate ? i !== count - 2 : i === 0) ? venue.zoneId : venue.counterZone,
        });
        await tx.insert(sales).values({
          ...template!,
          id,
          workingOrderId,
          invoiceNumber: 950_000 + i,
          ...(varied && i === count - 2 ? { operatorId: venue.supervisorId } : {}),
          // Two at a time share their moment, so that a page must also keep to one order of ids.
          issuedAt: new Date(Date.parse(OLD) - (1 + Math.floor(i / 2)) * 60_000).toISOString(),
        });
        const settledAt = varied
          ? new Date(Date.parse(OLD) - (i + 1) * 60000).toISOString()
          : i === count - 2
            ? oldestSettledAt
            : OLD;
        const manual = varied && i === count - 2;
        const billPaymentId = isolate && i % 2 === 1 ? randomUUID() : null;
        if (billPaymentId)
          await tx.insert(billPayments).values({
            ...venue.cfg.origin,
            id: billPaymentId,
            workingOrderId,
            submissionId: randomUUID(),
            fingerprint: "paid",
            kind: "contribution",
            method: "cash",
            applied: 1210,
            tendered: 1210,
            requestedBy: venue.operatorId,
            state: "received",
            createdAt: settledAt,
            receivedAt: settledAt,
          });
        await tx.insert(tenders).values({
          saleId: id,
          billPaymentId,
          method: manual ? "card" : "cash",
          amount: 1210,
          settledAt,
        });
        if (manual)
          await tx.insert(payments).values({
            workingOrderId,
            saleId: id,
            source: "device",
            deviceId: venue.deviceId,
            provider: "manual",
            paymentRef: randomUUID(),
            amount: 1210,
            state: "captured",
            settledAt,
          });
        await tx.insert(saleSettlements).values({ saleId: id, settledAt });
        ids.push(id);
      }
      return ids;
    });
    return [saleId, ...made];
  }

  const everyPage = async (read: (page: string) => Promise<Page>, total: number) => {
    const ids: string[] = [];
    for (let page = 0; page * 50 < total; page++) ids.push(...idsOf(await read(String(page))));
    return ids;
  };

  it("finds the only permitted payment behind two thousand newer charges", async () => {
    const ids = await terrace(2001, "2026-10-14T18:00:00.000Z", false, true);
    const selected = await ask(venue.app, {
      type: "payments",
      preset: "any",
      zoneId: venue.counterZone,
    });
    expect(selected).toMatchObject({ total: 1, rows: [{ payment: { saleId: ids.at(-1) } }] });
    await onlyCounter(venue);
    const page = await ask(venue.app, {
      type: "payments",
      status: "received",
      preset: "any",
      zoneId: venue.counterZone,
    });
    expect(page).toMatchObject({ total: 1, rows: [{ payment: { saleId: ids.at(-1) } }] });
    expect(page).not.toHaveProperty("more");
  });

  it("finds payments around a venue minute across a thousand distinct times", async () => {
    const made = await terrace(1003, OLD, true);
    const { search } = await tillWithList();
    const page = await search("13:00", { type: "payments", preset: "any" });
    expect(page.total).toBe(21);
    expect(await search("21:09", { type: "payments", preset: "any" })).toMatchObject({
      total: 0,
      more: true,
    });
    const at = "2026-10-14T19:09:00.000Z";
    const orderId = await parked(venue, TORTE);
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        ...venue.cfg.origin,
        workingOrderId: orderId,
        submissionId: randomUUID(),
        fingerprint: "old",
        kind: "contribution",
        method: "card",
        requestedBy: venue.supervisorId,
        applied: 700,
        tip: 0,
        state: "failed",
        createdAt: at,
        failedAt: at,
      }),
    );
    const all = { type: "all", preset: "any" };
    expect(idsOf(await search("21:09", { ...all, staffId: venue.supervisorId }))).toContainEqual(
      expect.stringMatching(/^payment:/),
    );
    const pay = { type: "payments", preset: "any" };
    expect((await search("7.00", pay)).total).toBe(1);
    expect((await search("", { ...pay, status: "failed" })).total).toBe(1);
    expect((await search("", { ...pay, status: "outside" })).total).toBe(1);
    const anyKind = await search("21:09", all);
    expect(anyKind.more).toBe(true);
    expect(idsOf(anyKind)).not.toContainEqual(expect.stringMatching(/^payment:/));
    expect(page.rows.at(0)).toMatchObject({ payment: { saleId: made[50] } });
    expect(page.rows.at(-1)).toMatchObject({ payment: { saleId: made[70] } });
  });

  it("checks time within the newest thousand refunds after staff filtering", async () => {
    const ids = await terrace(1001, "2026-10-14T18:00:00.000Z", false, true);
    const old = "2026-10-14T19:00:00.000Z";
    const first = await refundOf(ids.at(-1)!, old);
    await inTx(venue, async (tx) => {
      const [sample] = await tx.select().from(refunds);
      for (const row of await tx.select().from(tenders)) {
        if (row.saleId === ids.at(-1)) continue;
        await tx.insert(refunds).values({
          ...sample!,
          id: randomUUID(),
          submissionId: randomUUID(),
          saleId: row.saleId,
          tenderId: row.id,
          requestedBy: venue.operatorId,
          createdAt: OLD,
          completedAt: OLD,
        });
      }
    });
    const { search } = await tillWithList();
    const params = { type: "payments", preset: "any" };
    expect(idsOf(await search("21:00", { ...params, staffId: venue.supervisorId }))).toEqual([
      "refund:" + first,
    ]);
    for (const type of ["payments", "all", "refund"])
      expect
        .soft(await search("21:00", { ...params, type }))
        .toMatchObject({ total: 0, more: true });
    expect(idsOf(await search("21:00", { ...params, zoneId: venue.counterZone }))).toContain(
      "refund:" + first,
    );
    await onlyCounter(venue);
    expect(idsOf(await search("21:00", params))).toContain("refund:" + first);
    expect(await search("", { ...params, status: "received" })).toMatchObject({
      total: 1,
      rows: [{ payment: { saleId: ids.at(-1) } }],
    });
  });
  it("limits Payments after filtering, with an exact number ahead of newer charges", async () => {
    const made = await terrace(1003, OLD, true);
    const { search } = await tillWithList();
    const filter = { type: "payments", preset: "any" };
    expect(await search("", filter)).toMatchObject({ total: 1000, more: true });
    expect(await search("12.10", filter)).toMatchObject({ total: 1000, more: true });
    expect(await search("", { ...filter, staffId: venue.supervisorId })).toMatchObject({
      total: 1,
      rows: [{ payment: { saleId: made.at(-1) } }],
    });
    expect(await search("", { ...filter, status: "received" })).toMatchObject({
      total: 1000,
      more: true,
    });
    for (const params of [filter, { ...filter, status: "received" }]) {
      expect.soft(await search("1187", params)).toMatchObject({ total: 1001, more: true });
    }
    expect((await search("1187", filter)).rows[0]).toMatchObject({
      payment: { saleId: made.at(-1) },
    });
    expect((await search("", { ...filter, status: "failed" })).total).toBe(0);
    const refund = await refundOf(made[0]!, "2026-10-16T12:00:00.000Z");
    const mixed = await search("", filter);
    expect(mixed).toMatchObject({ total: 1000, more: true });
    expect(idsOf(mixed)[0]).toBe("refund:" + refund);
  });

  it("keeps what stands at the table named ahead of a thousand newer that only hold its words", async () => {
    const made = await terrace(1_003, OLD, true);
    await inTx(venue, (tx) => tx.update(workingOrders).set({ label: "Dining 1187 annex" }));
    // Cut once more with the payments, which already fill the thousand.
    await refundOf(made[0]!, "2026-10-16T12:00:00.000Z");
    const { id } = await inTx(venue, (tx) =>
      createTable(tx, { label: "Dining 1187", zoneId: venue.counterZone }),
    );
    const old = "2026-09-10T12:00:00.000Z";
    const named = await receipt({ deliveryTableId: id }, { issuedAt: old }, undefined, old);
    const { search } = await tillWithList();
    const paidFor = ({ rows: [row] }: Page) =>
      (row as unknown as { payment?: { saleId: string } }).payment?.saleId;
    for (const [list, read] of [
      ["ready", search],
      ["not ready", withoutList],
    ] as const) {
      const params = { type: "payments", preset: "any" };
      const first = await read("Dining 1187", params);
      expect.soft(first, list).toMatchObject({ total: 1000, more: true });
      expect.soft(paidFor(first), list).toBe(named.saleId);
      const all = await everyPage((page) => read("Dining 1187", { ...params, page }), 1000);
      expect.soft(new Set(all).size, list).toBe(1000);
      expect.soft(all, list).toHaveLength(1000);
    }
    for (const params of [{ type: "all" }, { type: "bills" }, { type: "paid" }, {}] as Record<
      string,
      string
    >[]) {
      const read = (page: string) => search("Dining 1187", { preset: "any", ...params, page });
      const first = await read("0");
      const which = JSON.stringify(params);
      expect.soft(first, which).toMatchObject({ total: 1000, more: true });
      expect.soft(idsOf(first)[0], which).toBe(`sale:${named.saleId}`);
      expect.soft(new Set(await everyPage(read, 1000)).size, which).toBe(1000);
    }
  });

  it("limits Paid after zone filtering and puts an exact order before a thousand newer settlements", async () => {
    const made = await terrace(1_003, "2026-10-15T11:59:00.000Z");
    await onlyCounter(venue);
    const { search } = await tillWithList();
    for (const type of ["all", "bills"]) {
      const first = await search("", { type, preset: "any" });
      expect.soft(first, type).toMatchObject({ total: 1_000, more: true });
      const exact = await search("1187", { type, preset: "any" });
      expect(idsOf(exact)[0]).toBe(`sale:${made.at(-1)}`);
      expect(exact).toMatchObject({ total: 1_001, more: true });
    }
    const paid = { type: "paid", preset: "any" };
    for (const type of ["all", "bills", "paid"]) {
      const quiet = await search("", { type, preset: "any", staffId: venue.supervisorId });
      expect(quiet).toMatchObject({ total: 0, rows: [] });
      expect(quiet).not.toHaveProperty("more");
    }
    for (const type of ["paid", "all"])
      expect(await search("12.10", { type, preset: "any" })).toMatchObject({
        total: 1000,
        more: true,
      });
    const atTwo = await search("14:10", paid);
    expect(atTwo.total).toBe(1_000);
    expect(atTwo).not.toHaveProperty("more");
    expect(await search("13:49", paid)).toMatchObject({
      total: 1,
      rows: [{ transactionId: `sale:${made.at(-1)}` }],
    });
    const first = await search("", paid);
    expect(first).toMatchObject({ total: 1_000, more: true });
    const visible = made.slice(2, -1).sort().reverse();
    expect(idsOf(first)).toEqual(visible.slice(0, 50).map((id) => `sale:${id}`));
    const exact = await search("1187", paid);
    expect(idsOf(exact)[0]).toBe(`sale:${made.at(-1)}`);
    expect(exact).toMatchObject({ total: 1_001, more: true });
  });

  it("keeps the newest thousand the device may see, says there are more, and never loses an exact number", async () => {
    const made = await terrace(1_003);
    const oldest = `sale:${made.at(-1)}`;
    // Among the newest, though the sale it is shown under is not.
    const refund = await refundOf(made.at(-1)!, "2026-10-16T12:00:00.000Z");
    const { search } = await tillWithList();
    const first = await search("terrace");
    expect(first).toMatchObject({ total: 1_000, more: true });
    const ids = await everyPage((page) => search("terrace", { page }), 1_000);
    expect(ids).toHaveLength(1_000);
    expect(new Set(ids).size).toBe(1_000);
    expect(ids.slice(0, 2)).toEqual([`refund:${refund}`, `sale:${made[0]}`]);
    expect(ids).not.toContain(oldest);

    const exact = await search("1187");
    expect(exact).toMatchObject({ total: 1_001, more: true });
    expect(idsOf(exact).slice(0, 2)).toEqual([`refund:${refund}`, oldest]);

    for (const params of [
      { type: "sale" },
      { staffId: venue.operatorId },
      { ...OLD_DAY },
    ] as Record<string, string>[]) {
      const page = await search("terrace", params);
      expect(page.total, JSON.stringify(params)).toBe(1_003);
      expect(page, JSON.stringify(params)).not.toHaveProperty("more");
    }

    await onlyCounter(venue);
    // 1,002 are left, so the two hidden ones may not have taken a place among the thousand.
    const allowed = await search("terrace");
    expect(allowed).toMatchObject({ total: 1_000, more: true });
    expect(await everyPage((page) => search("terrace", { page }), 1_000)).not.toContain(
      `sale:${made[0]}`,
    );
  });

  it("counts no row of another amount towards the thousand", async () => {
    const made = await terrace(1_000);
    const refund = await refundOf(made.at(-1)!, "2026-10-16T12:00:00.000Z");
    const { search } = await tillWithList();
    const page = await search("12.10");
    expect(page.total).toBe(1_000);
    expect(page).not.toHaveProperty("more");
    expect(await search("2.00")).toMatchObject({
      total: 1,
      rows: [{ transactionId: `refund:${refund}` }],
    });
    expect(await search("terrace")).toMatchObject({ total: 1_000, more: true });
  });

  it("says nothing of more at a thousand exactly", async () => {
    const made = await terrace(1_002);
    await onlyCounter(venue);
    const { search } = await tillWithList();
    const page = await search("terrace");
    expect(made).toHaveLength(1_002);
    expect(page.total).toBe(1_000);
    expect(page).not.toHaveProperty("more");
  });
});

describe("without an answer from the list", () => {
  /** Today's and an old receipt, whose number holds 187 in its middle: only today's matcher finds it. */
  async function twoDays() {
    await receipt({ label: "Marta" });
    const { saleId } = await receipt(
      { label: "Marta", orderNumber: 51_187 },
      { issuedAt: new Date().toISOString() },
    );
    return `sale:${saleId}`;
  }
  async function expectTodaysPath(app: Hono, today: string) {
    for (const q of ["marta", "187"]) {
      const page = await ask(app, { preset: "unchosen", q });
      expect(idsOf(page), q).toEqual([today]);
      expect(page.dates, q).not.toBeNull();
    }
    expect((await ask(app, { preset: "any", q: "marta" })).total).toBe(2);
  }

  it("while preparing, unchosen means Today and today's matcher", async () => {
    const today = await twoDays();
    const held = openList(suite.db);
    await expectTodaysPath(venue.appWith({ customerSearch: { find: held.hits } }), today);
  });

  it("after a failure, the same, and nothing typed is logged", async () => {
    const today = await twoDays();
    const held = await readyList(suite.db);
    const log = vi.fn<Logger>();
    held.opened.at(-1)!.close();
    await expectTodaysPath(venue.appWith({ customerSearch: { find: held.hits }, log }), today);
    expect(held.failures).toHaveLength(1);
    expect(held.list.state()).toBe("failed");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/marta|187/i);
  });
});

it("an open search keeps no sale from being saved, and refuses no payment", async () => {
  const { saleId } = await receipt({ label: "Marta" });
  const billId = await placedIssuedBill(venue, TORTE);
  const { search } = await tillWithList();
  const [open, goOn] = [moment(), moment()];
  const read = VENUE_SERVICE.readProfileZones;
  const zones = vi.spyOn(VENUE_SERVICE, "readProfileZones");
  // The first read is outside the search's snapshot.
  zones.mockImplementationOnce(read);
  zones.mockImplementationOnce(async (...args) => {
    const answer = await read(...args);
    open.come();
    await goOn.reached;
    return answer;
  });
  const searching = search("marta");
  await open.reached;
  let late: NodeJS.Timeout | undefined;
  let paying: ReturnType<typeof collect>;
  try {
    const kept = new Promise<"kept waiting">((resolve) => {
      late = setTimeout(() => resolve("kept waiting"), 5_000);
    });
    const saved = placedIssuedBill(venue, TORTE);
    expect(await Promise.race([saved, kept])).not.toBe("kept waiting");
    // Paying first reads who may, in the one snapshot at a time that the search holds.
    paying = collect(venue, billId, "18.00");
  } finally {
    clearTimeout(late);
    goOn.come();
  }
  expect(await paying).toMatchObject({ status: 200 });
  expect(idsOf(await searching)).toEqual([`sale:${saleId}`]);
});

describe("the bookings still to come", () => {
  let today: string;
  let tomorrow: string;
  // Read once the venue is there, as setting it up may move the clock.
  beforeEach(() => {
    today = venueToday();
    tomorrow = addDay(today, 1);
  });
  const coming = (values: Partial<BookingSeed> = {}) =>
    inTx(venue, async (tx) => {
      return seedBooking(tx, {
        ...(await bookingSlot(
          tx,
          values.bookingDate ?? tomorrow,
          values.bookingTime ?? "21:00:00",
        )),
        partySize: 4,
        contactName: "Marta Ruiz",
        contactPhone: "612 345 678",
        notes: "Window",
        createdBy: venue.adminId,
        ...values,
      });
    });
  const table = (label: string, zoneId: string) =>
    inTx(venue, async (tx) => (await createTable(tx, { label, zoneId })).id);
  const upcoming = (page: Page) => page.upcoming?.map(({ id }) => id);

  it("stand beside the bills found, the soonest first, with no phone or note", async () => {
    const { orderId, saleId } = await receipt();
    await guest(orderId, "Marta Ruiz");
    const tableId = await table("Terrace 3", venue.zoneId);
    const later = await coming({ tableId });
    const sooner = await coming({ bookingDate: today, bookingTime: "00:01:00" });
    await coming({ bookingDate: addDay(today, -1) });
    await coming({ status: "cancelled" });
    await coming({ contactName: "Bo Li", contactPhone: null });
    const { search } = await tillWithList();
    const page = await search("marta");
    expect(idsOf(page)).toEqual([`sale:${saleId}`]);
    const facts = { bookingTime: "21:00:00", partySize: 4, contactName: "Marta Ruiz" };
    expect(page.upcoming).toEqual([
      { ...facts, id: sooner, bookingDate: today, bookingTime: "00:01:00", tables: [] },
      { ...facts, id: later, bookingDate: tomorrow, tables: [{ id: tableId, name: "Terrace 3" }] },
    ]);
    expect(upcoming(await search("612345678"))).toEqual([sooner, later]);
    expect(upcoming(await search("nobody"))).toEqual([]);
  });

  it("finds recent prepaid bookings after seating or completion, including yesterday alone", async () => {
    const yesterday = addDay(today, -1);
    const tableId = await table("Terrace 3", venue.zoneId);
    const paid = async (
      bookingDate: string,
      status: "booked" | "seated" | "completed" | "cancelled",
    ) => {
      const bookingId = await coming({ bookingDate, status, tableId });
      await issueBookingPayment(
        { venue },
        { bookingId, tableId, day: today },
        { invoice: "ticket", amount: "5.00" },
      );
      return bookingId;
    };
    const late = await paid(yesterday, "booked");
    const seated = await paid(today, "seated");
    const completed = await paid(yesterday, "completed");
    const future = await coming();
    await coming({ bookingDate: yesterday });
    await coming({ bookingDate: today, status: "completed" });
    await paid(yesterday, "cancelled");
    const beforeYesterday = await paid(addDay(today, -2), "booked");
    const { search } = await tillWithList();
    const previous = [late, completed].sort();
    expect.soft(upcoming(await search("marta", { preset: "yesterday" }))).toEqual(previous);
    expect.soft(upcoming(await search("marta", { preset: "today" }))).toEqual([seated, future]);
    const all = await search("marta", { preset: "any" });
    expect(all.upcoming?.filter((row) => row.past).map(({ id }) => id)).toEqual([
      ...previous,
      seated,
    ]);
    expect(upcoming(all)).toEqual([...previous, seated, future]);

    await seedBusinessDay(suite.db, { dayCutover: "15:00" });
    const day = addDay(today, -2);
    expect.soft(upcoming(await search("marta"))).toContain(beforeYesterday);
    expect(upcoming(await search("marta", { preset: "custom", from: day, to: day }))).toEqual([
      beforeYesterday,
    ]);
    expect(upcoming(await search("marta", { preset: "yesterday" }))).toEqual(previous);
  });

  it("are found by the number of a payment's receipt", async () => {
    const id = await coming();
    const at = { bookingId: id, tableId: await table("T 1", venue.zoneId), day: today };
    const saleId = await issueBookingPayment({ venue }, at, { invoice: "ticket", amount: "5.00" });
    const [paid] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    const { search } = await tillWithList();
    const page = await search(`A/${paid!.invoiceNumber}`);
    expect(idsOf(page)).toEqual([`sale:${saleId}`]);
    expect(page.rows[0]).toMatchObject({ tableName: "Marta Ruiz" });
    expect(upcoming(page)).toEqual([id]);
  });

  it("are left out past the first page, and once a kind, a member of staff or a past date is chosen", async () => {
    const id = await coming();
    const { search } = await tillWithList();
    const without: Record<string, string>[] = [
      { page: "1" },
      { type: "sale" },
      { staffId: venue.operatorId },
      { preset: "yesterday" },
      OLD_DAY,
    ];
    for (const params of without)
      expect(await search("marta", params), JSON.stringify(params)).not.toHaveProperty("upcoming");
    for (const preset of ["any", "today", "business-day", "last-7-days", "this-month"])
      expect(upcoming(await search("marta", { preset })), preset).toEqual([id]);
  });

  it("are listed when the venue's day ends while the search is read", async () => {
    const id = await coming();
    const { held } = await tillWithList();
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(`${today}T22:59:59.000Z`);
    const now = () => {
      vi.setSystemTime(`${today}T23:00:00.000Z`);
      return venue.clock.now();
    };
    const app = venue.appWith({
      clock: { ...venue.clock, now },
      customerSearch: { find: held.hits },
    });
    expect(upcoming(await ask(app, { preset: "today", q: "marta" }))).toEqual([id]);
  });

  it("are not listed with nothing typed, nor before the list is ready", async () => {
    await coming();
    const { search } = await tillWithList();
    expect(await search("")).not.toHaveProperty("upcoming");
    const preparing = venue.appWith({ customerSearch: { find: openList(suite.db).hits } });
    expect(await ask(preparing, { preset: "unchosen", q: "marta" })).not.toHaveProperty("upcoming");
  });

  it("hides a booking whose second table is outside the profile", async () => {
    const bookingId = await coming({ tableId: await table("Bar 1", venue.counterZone) });
    const tableId = await table("Terrace 3", venue.zoneId);
    await suite.db.insert(bookingTables).values({ bookingId, tableId, position: 1 });
    const { search } = await tillWithList();
    expect(upcoming(await search("marta", { zoneId: venue.zoneId }))).toEqual([bookingId]);
    await onlyCounter(venue);
    expect(upcoming(await search("marta"))).toEqual([]);
  });

  it("show at a table of the device's zones, or at none", async () => {
    const hidden = await coming({ tableId: await table("Terrace 3", venue.zoneId) });
    const near = await coming({ tableId: await table("Bar 1", venue.counterZone) });
    const free = await coming({ bookingTime: "22:00:00" });
    const other = await inTx(venue, (tx) =>
      createDepartment(tx, { name: "Roof", tradingName: "Roof" }),
    );
    const elsewhere = await coming({ departmentId: other.id });
    const { search } = await tillWithList();
    expect(upcoming(await search("marta"))).toEqual(expect.arrayContaining([hidden, elsewhere]));
    expect(upcoming(await search("marta", { zoneId: venue.zoneId }))).toEqual([hidden]);
    expect(upcoming(await search("marta", { departmentId: randomUUID() }))).toEqual([]);
    await onlyCounter(venue);
    expect(upcoming(await search("marta"))).toEqual([near, free]);
    expect(upcoming(await search("marta", { zoneId: venue.zoneId }))).toEqual([]);
    expect(upcoming(await search("marta", { zoneId: venue.counterZone }))).toEqual([near]);
  });
});
