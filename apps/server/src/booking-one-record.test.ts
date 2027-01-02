import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  billPayments,
  drawerEntries,
  orderEvents,
  readVenueClock,
  saveDrawerCount,
  tenders,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { addDay, decimal } from "@waitron/shared";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { readOrdersSince, readPaymentsSince } from "./old-box-data-since.js";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf, type Answer } from "./testing/bill-venue.js";
import {
  ACME,
  applyBookingPayment,
  bookedParty,
  issueBookingPayment,
  venueToday,
} from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { ordersFor } from "./testing/order-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let at: AdvanceVenue;
let drawer = "";
beforeEach(async () => {
  at = await provisionAdvanceVenue(suite.db);
  drawer = (await inTx(at.venue, readRefundDrawers))[0]!.id;
});
const venue = () => at.venue;
const { settled, nextDayClose } = dayCloseReopenedSteps(() => at);

type Recorded = Parameters<typeof bookedParty>[2];
/** A party eating one €30.05 dish whose booking paid €20.00. */
const booked = (more: Recorded = {}) =>
  bookedParty(at, "Set dinner", {
    dishes: ["Seafood platter"],
    amount: "20.00",
    invoice: "ticket",
    ...more,
  });
const ok = (answer: Answer) => {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
};
const seat = async (billId: string, advanceSaleId: string) =>
  ok(await applyBookingPayment(venue(), billId, advanceSaleId));

/** The booking's payment that the tender of the receipt `saleId` names. */
const paymentOf = async (saleId: string) => {
  const [row] = await suite.db
    .select({ payment: billPayments })
    .from(tenders)
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(eq(tenders.saleId, saleId));
  return row!.payment;
};
const entriesOf = (paymentId: string) =>
  suite.db.select().from(drawerEntries).where(eq(drawerEntries.billPaymentId, paymentId));

function at10(day: string) {
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date(`${day}T10:00:00Z`));
}

describe("recording a booking's payment", () => {
  it.each([
    { place: "drawer", invoice: "ticket", method: "cash", tender: "cash", tendered: 2000 },
    {
      place: "outside_waitron",
      invoice: "full",
      method: "outside_waitron",
      tender: "other",
      tendered: null,
    },
  ] as const)("stores it once, paid by $method", async (row) => {
    const place = row.place === "drawer" ? drawer : row.place;
    const party = await booked({ place, invoice: row.invoice });
    const payment = await paymentOf(party.advanceSaleId);
    const full = row.invoice === "full";
    expect(payment).toMatchObject({
      bookingId: party.bookingId,
      method: row.method,
      state: "received",
      applied: 2000,
      tip: 0,
      tendered: row.tendered,
      ownReceipt: true,
      requestedBy: venue().adminId,
      source: "dashboard",
      deviceId: null,
      invoiceType: full ? "F1" : "F2",
      recipientLegalName: full ? ACME.legalName : null,
    });
    expect(await suite.db.select().from(tenders)).toMatchObject([
      {
        saleId: party.advanceSaleId,
        billPaymentId: payment.id,
        method: row.tender,
        amount: 2000,
        cashTendered: row.tendered,
        settledAt: payment.receivedAt,
      },
    ]);
    const own = suite.db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, payment.workingOrderId));
    expect(await own).toMatchObject([
      { status: "settled", partyId: null, settledAt: payment.receivedAt, source: "dashboard" },
    ]);
    const written = (table: string, column = "working_order_id") =>
      suite.db.get<{ n: number }>(
        sql.raw(`select count(*) as n from ${table} where ${column} = '${payment.workingOrderId}'`),
      )!.n;
    expect([written("working_order_lines"), written("sales")]).toEqual([0, 0]);
    expect(
      await suite.db.$count(orderEvents, eq(orderEvents.fromOrderId, payment.workingOrderId)),
    ).toBe(0);
  });
});

describe("seating a booking's guests", () => {
  it("moves its payment to their bill, keeping when its money arrived", async () => {
    at10("2026-12-21");
    const { billId, advanceSaleId } = await booked({ place: drawer });
    const before = await paymentOf(advanceSaleId);
    vi.setSystemTime(new Date("2026-12-22T19:00:00Z"));

    await seat(billId, advanceSaleId);

    expect(await paymentOf(advanceSaleId)).toEqual({ ...before, workingOrderId: billId });
    expect(before.receivedAt).toBe("2026-12-21T10:00:00.000Z");
    expect(await suite.db.$count(billPayments)).toBe(1);
    expect(await statusOf(venue(), before.workingOrderId)).toBe("settled");
  });
});

describe("the drawer", () => {
  const cashOn = (businessDay: string) =>
    inTx(venue(), async (tx) => {
      const clock = await readVenueClock(tx);
      const nodeIds = [venue().cfg.nodeId];
      return (await computeDailyClose(tx, { ...clock, nodeIds, businessDay })).cash;
    });

  it("counts a booking's cash once, on the day it came, and not when its guests are seated", async () => {
    at10("2026-12-21");
    const party = await booked({ place: drawer });
    const payment = await paymentOf(party.advanceSaleId);
    const entry = {
      kind: "cash_payment",
      amount: 2000,
      printerId: drawer,
      billPaymentId: payment.id,
      recordedAt: payment.receivedAt,
      personId: venue().adminId,
    };
    expect(await entriesOf(payment.id)).toMatchObject([entry]);
    expect(await cashOn("2026-12-21")).toMatchObject({ tenderTotal: "20.00" });
    at10("2026-12-22");

    await seat(party.billId, party.advanceSaleId);

    expect(await suite.db.select().from(drawerEntries)).toMatchObject([entry]);
    expect(await cashOn("2026-12-21")).toMatchObject({ tenderTotal: "20.00" });
    expect(await cashOn("2026-12-22")).toMatchObject({ tenderTotal: "0.00" });
  });

  it("gains nothing for cash of a day already counted, then or at seating", async () => {
    await inTx(venue(), (tx) =>
      saveDrawerCount(
        tx,
        {
          printerId: drawer,
          nodeId: venue().cfg.nodeId,
          personId: venue().adminId,
          deviceId: null,
          recordedAt: new Date().toISOString(),
        },
        { counted: decimal("100.00"), startSequence: 0 },
      ),
    );
    const entries = await suite.db.$count(drawerEntries);

    const late = await booked({ place: drawer, daysAgo: 1 });
    expect(await suite.db.$count(drawerEntries)).toBe(entries);
    await seat(late.billId, late.advanceSaleId);

    expect(await suite.db.$count(drawerEntries)).toBe(entries);
    expect((await paymentOf(late.advanceSaleId)).method).toBe("cash");
  });
});

describe("the bill a booking's payment waits on", () => {
  it("is in no list of orders or bills, before its guests are seated or after", async () => {
    const party = await booked({ place: drawer });
    const payment = await paymentOf(party.advanceSaleId);
    const own = payment.workingOrderId;
    const [{ number }] = (await suite.db
      .select({ number: workingOrders.orderNumber })
      .from(workingOrders)
      .where(eq(workingOrders.id, own))) as [{ number: number }];
    const login = { method: "password", personId: venue().adminId } as const;
    const { token } = await inTx(venue(), (tx) => startManagementSession(tx, login));
    const cookie = `${MANAGEMENT_COOKIE}=${token}`;
    const listed = async () => {
      const orders = ordersFor(venue());
      const found: unknown[] = [];
      for (const query of ["anyDate=true", `anyDate=true&q=${number}`])
        found.push(ok(await send(orders, cookie, "GET", `/management-api/orders?${query}`)));
      for (const type of ["open", "bills", "paid", "payments", "all"])
        for (const q of ["", String(number)])
          found.push(
            ok(
              await send(
                venue().app,
                venue().cookie,
                "GET",
                `/api/transactions?${new URLSearchParams({ preset: "any", type, q })}`,
              ),
            ),
          );
      found.push(await readOrdersSince(suite.db, { kind: "all" }));
      const text = JSON.stringify(found);
      expect(text).toContain(party.advanceSaleId);
      expect(text).toContain(party.billId);
      return (
        text.includes(own) ||
        (await readOrdersSince(suite.db, { kind: "all" })).some(
          (order) => order.orderNumber === number,
        )
      );
    };
    const sheetNumbers = async () =>
      (await readPaymentsSince(suite.db, { kind: "all" })).map((row) => row.orderNumber);

    expect(await listed()).toBe(false);
    expect(await sheetNumbers()).toEqual([null, null]);

    await seat(party.billId, party.advanceSaleId);

    expect(await listed()).toBe(false);
    const [meal] = await suite.db
      .select({ number: workingOrders.orderNumber })
      .from(workingOrders)
      .where(eq(workingOrders.id, party.billId));
    expect(await sheetNumbers()).toEqual([meal!.number, meal!.number]);
  });

  it("is left alone by the day close, its payment waiting on it still", async () => {
    const party = await booked({ place: drawer });
    const payment = await paymentOf(party.advanceSaleId);
    const own = () =>
      suite.db.select().from(workingOrders).where(eq(workingOrders.id, payment.workingOrderId));
    const before = await own();
    const job = newDayCloseJob(venue(), { at: (await nextDayClose()).at });

    await job.pass();

    expect(await own()).toEqual(before);
    expect(JSON.stringify(job.logged)).not.toContain(payment.workingOrderId);
    expect(await paymentOf(party.advanceSaleId)).toEqual(payment);
  });
});

describe("which payment gives an overpayment back first", () => {
  const offerOn = async (billId: string) => {
    const path = `/api/working-orders/${billId}/payments`;
    const balance = ok(await send(venue().app, venue().cookie, "GET", path));
    return (
      balance.refundDestinations as {
        overpaid: { method: string; paymentId?: string; shares?: unknown }[];
      }
    ).overpaid.find(({ method }) => method === "cash")!;
  };

  it.each([
    { order: "the order they paid", first: 0 },
    { order: "the opposite order", first: 1 },
  ])("is the booking that paid last, seated in $order", async ({ first }) => {
    const start = Date.now();
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(start);
    const party = await booked({ place: drawer, amount: "18.00" });
    vi.setSystemTime(start + 60_000);
    const booking = { ...party, day: venueToday() };
    const ticket = { invoice: "ticket", place: drawer } as const;
    const second = await issueBookingPayment(at, booking, { ...ticket, amount: "17.00" });
    const paid = [party.advanceSaleId, second];
    vi.setSystemTime(start + 120_000);
    await seat(party.billId, paid[first]!);
    vi.setSystemTime(start + 180_000);
    await seat(party.billId, paid[1 - first]!);

    expect(await offerOn(party.billId)).toMatchObject({
      paymentId: (await paymentOf(second)).id,
      maximum: "4.95",
    });
  });

  it("is the larger of two bookings where neither covers it", async () => {
    const party = await booked({ place: drawer, amount: "18.00" });
    const booking = { ...party, day: addDay(venueToday(), 0) };
    const ticket = { invoice: "ticket", place: drawer } as const;
    const second = await issueBookingPayment(at, booking, { ...ticket, amount: "17.00" });
    await seat(party.billId, second);
    await seat(party.billId, party.advanceSaleId);
    ok(await settled.discountDish(party.billId, "Seafood platter", "20.05"));

    expect(await offerOn(party.billId)).toMatchObject({
      maximum: "25.00",
      shares: [
        { paymentId: (await paymentOf(party.advanceSaleId)).id, amount: "18.00" },
        { paymentId: (await paymentOf(second)).id, amount: "7.00" },
      ],
    });
  });
});

describe("the slip of money given back from a booking's payment", () => {
  const slipOf = (id: string) =>
    send(venue().app, venue().cookie, "GET", `/api/tender-refunds/${id}/receipt`).then(ok);

  it.each(["drawer", "outside_waitron"])(
    "names no way it was paid, however it was: %s",
    async (place) => {
      const party = await booked({ place: place === "drawer" ? drawer : place });
      await seat(party.billId, party.advanceSaleId);
      const guests = await settled.pay(party.billId, "cash", "5.00");
      ok(await settled.discountDish(party.billId, "Seafood platter", "11.05"));
      const back = async (paymentId: string, amount: string) =>
        (
          ok(await settled.refund(party.billId, paymentId, amount, { overpaid: true })) as {
            refund: { id: string };
          }
        ).refund.id;

      const guest = await slipOf(await back(guests, "5.00"));
      const booking = await slipOf(await back((await paymentOf(party.advanceSaleId)).id, "1.00"));

      expect(guest).toMatchObject({ method: "cash" });
      expect(booking).toMatchObject({ method: null });
    },
  );
});
