import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { readBillEditState } from "./bill-editing.js";
import { bookingAdvances, bookings } from "@waitron/bookings";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { and, eq, inArray, sql } from "drizzle-orm";
import { billPayments, devices, drawerEntries, drawerOpens, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { computeDailyClose } from "@waitron/reporting";
import {
  decimal,
  deviceOrigin,
  workingOrderId as brandOrderId,
  deviceId as brandDeviceId,
} from "@waitron/shared";
import {
  strandedPending,
  paymentRows,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  tendersOfBill,
  type Answer,
  withoutDrawerRight,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { tillWithout } from "./testing/till-without.js";
import { insertCapturedPayment, recordRefund } from "@waitron/payments";
import { systemClock } from "./till-backend.js";
import "./errors.js";

// Bill payments design §8 tests 24–27: the cash-up counts money on the day it is reported and the device it moves on,
// driven through the till's routes on a clock set to each day. Each case uses days of its own, so a
// day's cash-up is that case's alone.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

/** Noon in Madrid (CET, UTC+1) on `day`, well past the venue's 05:00 cutover. */
function noonOn(day: string): TrustedClock {
  const base = systemClock();
  const instant = new Date(`${day}T11:00:00.000Z`);
  return { ...base, now: () => ({ ...base.now(), instant }) };
}

function post(day: string, cookie: string, path: string, body: unknown): Promise<Answer> {
  return send(venue.appAt(noonOn(day)), cookie, "POST", path, body);
}

function cashContribution(day: string, cookie: string, billId: string, amount: string) {
  return post(day, cookie, `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

function manualCard(day: string, cookie: string, billId: string, amount: string) {
  return post(day, cookie, `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "card",
    entry: "manual",
    externalRef: `OP-${randomUUID().slice(0, 8)}`,
    applied: amount,
    tip: "0.00",
  });
}

function cashRefund(
  day: string,
  cookie: string,
  billId: string,
  paymentId: string,
  amount: string,
  more: object = {},
) {
  return post(day, cookie, `/api/working-orders/${billId}/payments/${paymentId}/refunds`, {
    submissionId: randomUUID(),
    appliedAmount: amount,
    tipAmount: "0.00",
    reason: "Overcharged",
    override: { personId: venue.adminId, pin: "1234" },
    ...more,
  });
}

function paymentIdOf(paid: Answer): string {
  return (paid.json.payment as { id: string }).id;
}

function closeInput(businessDay: string) {
  return {
    cutoverChanges: [],
    nodeId: venue.cfg.nodeId,
    businessDay,
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
  };
}

function dailyClose(businessDay: string) {
  const { nodeId, ...input } = closeInput(businessDay);
  return withTransaction(venue.db, (tx) => computeDailyClose(tx, { ...input, nodeIds: [nodeId] }));
}

describe("the cash-up counts money on the day it is reported and the device it moves on (bill payments design §9a)", () => {
  it("counts both days of a fully refunded empty bill after Finish", async () => {
    const { tabId: id, partyId } = await seatedWith(venue, "Octopus");
    const payment = paymentIdOf(await cashContribution("2026-03-01", venue.cookie, id, "5.00"));
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1)).status).toBe(200);
    expect((await cashRefund("2026-03-02", venue.cookie, id, payment, "5.00")).status).toBe(200);
    expect(
      await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
        expectedPartyRevision: await partyRevisionOf(venue, id),
        expectedEdits: [await readBillEditState(venue.db, id)],
      }),
    ).toMatchObject({ status: 200 });
    for (const [day, amount] of [
      ["2026-03-01", "5.00"],
      ["2026-03-02", "-5.00"],
    ] as const) {
      expect((await dailyClose(day)).cash).toMatchObject({
        tenderTotal: amount,
        byOrigin: [{ deviceId: venue.deviceId, cashTakings: amount }],
      });
    }
  });

  it("counts a December booking charge once in January when confirmed, keeping December on the invoice", async () => {
    const [guest] = await venue.db
      .insert(bookings)
      .values({
        ...(await bookingSlot(venue.db, "2027-01-02", "21:00")),
        partySize: 2,
        contactName: "Guest",
        createdBy: venue.adminId,
      })
      .returning();
    const { id } = await seedWorkingOrder(venue.db, {
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      advanceBookingId: guest!.id,
      advanceBookingDate: guest!.bookingDate,
      advancePartySize: 2,
    });
    const billPaymentId = await strandedPending(venue, id, 1000, 0, venue);
    await withTransaction(venue.db, (tx) =>
      insertCapturedPayment(tx, {
        provider: "stripe",
        paymentRef: randomUUID(),
        origin: deviceOrigin(venue.deviceId),
        nodeId: venue.cfg.nodeId,
        workingOrderId: brandOrderId(id),
        billPaymentId,
        amount: decimal("10.00"),
        settledAt: new Date("2026-12-31T21:00:00Z"),
      }),
    );
    const { submissionId } = (await paymentRows(venue, id))[0]!;
    const answer = await post(
      "2027-01-01",
      venue.cookie,
      `/api/working-orders/${id}/payments/${submissionId}/check`,
      {},
    );
    expect(answer.json).toMatchObject({ outcome: "received" });
    const [link] = await venue.db
      .select()
      .from(bookingAdvances)
      .where(eq(bookingAdvances.bookingId, guest!.id));
    expect(filedInvoiceOf(venue.db, link!.advanceSaleId)).toMatchObject({
      issuedOn: "01-01-2027",
      operationDate: "31-12-2026",
      total: "10.00",
    });
    expect((await dailyClose("2026-12-31")).cash.byOrigin).toEqual([]);
    const report = await dailyClose("2027-01-01");
    expect(report.departmentTakings.map((row) => row.billsClosed)).toEqual([
      { count: 0, total: "0.00" },
    ]);
    expect(report.cash.byOrigin).toEqual([
      {
        source: "device",
        deviceId: venue.deviceId,
        cashTakings: "0.00",
        byMethod: [{ method: "card", amount: "10.00", tip: "0.00" }],
      },
    ]);
  });

  it("counts a smaller charge confirmed the next day on that day and leaves the difference owed", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await strandedPending(venue, billId, 3500, 200);
    await venue.db
      .update(billPayments)
      .set({
        readerChoice: "count-paid",
        readerChosenBy: venue.operatorId,
        readerChosenAt: "2026-03-22T11:00:00.000Z",
      })
      .where(eq(billPayments.id, id));
    expect((await dailyClose("2026-03-22")).cash.byOrigin).toEqual([]);
    await withTransaction(venue.db, (tx) =>
      insertCapturedPayment(tx, {
        provider: "stripe",
        paymentRef: randomUUID(),
        origin: deviceOrigin(venue.device2Id),
        nodeId: venue.cfg.nodeId,
        workingOrderId: brandOrderId(billId),
        billPaymentId: id,
        amount: decimal("30.00"),
        settledAt: new Date("2026-03-23T11:00:00.000Z"),
      }),
    );
    const { submissionId } = (await paymentRows(venue, billId))[0]!;
    const url = `/api/working-orders/${billId}/payments`;
    const app = venue.appAt(noonOn("2026-03-24"));
    expect(
      (await send(app, venue.cookie, "POST", `${url}/${submissionId}/check`)).json,
    ).toMatchObject({ outcome: "received" });
    expect((await send(app, venue.cookie, "GET", url)).json).toMatchObject({
      received: "30.00",
      outstanding: "5.00",
      reserved: "0.00",
    });
    expect((await dailyClose("2026-03-23")).cash.byOrigin).toEqual([]);
    expect((await dailyClose("2026-03-24")).cash.byOrigin).toEqual([
      {
        source: "device",
        deviceId: venue.device2Id,
        cashTakings: "0.00",
        byMethod: [{ method: "card", amount: "30.00", tip: "0.00" }],
      },
    ]);
  });

  it("counts retained net money on its received day, leaving the outside refund out of bill returns", async () => {
    const billId = await tabWith(venue, "Seafood rice", "Seafood rice");
    await withTransaction(venue.db, async (tx) => {
      const [bill] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: billId,
          submissionId: randomUUID(),
          fingerprint: "retained",
          kind: "contribution",
          method: "card",
          applied: 6000,
          tip: 0,
          state: "received",
          requestedBy: venue.adminId,
          source: "device",
          deviceId: venue.deviceId,
          receivedAt: "2026-03-20T11:00:00.000Z",
        })
        .returning();
      const key = { provider: "fake", paymentRef: randomUUID() };
      await insertCapturedPayment(tx, {
        ...key,
        origin: deviceOrigin(venue.deviceId),
        nodeId: venue.cfg.nodeId,
        workingOrderId: brandOrderId(billId),
        billPaymentId: bill!.id,
        amount: decimal("100.00"),
        externalRef: "retained-day-test",
        settledAt: new Date("2026-03-20T11:00:00.000Z"),
      });
      await recordRefund(tx, {
        ...key,
        amount: decimal("40.00"),
        providerRefundRef: "outside-return",
        at: new Date("2026-03-21T11:00:00.000Z"),
      });
    });
    expect((await dailyClose("2026-03-20")).cash.byOrigin).toContainEqual({
      source: "device",
      deviceId: venue.deviceId,
      cashTakings: "0.00",
      byMethod: [{ method: "card", amount: "60.00", tip: "0.00" }],
    });
    expect((await dailyClose("2026-03-21")).cash.byOrigin).toEqual([]);
  });

  it("counts day 1's cash on its device, and day 2's card on its device, once each (test 24)", async () => {
    const deviceA = brandDeviceId(venue.deviceId);
    const deviceB = brandDeviceId(venue.device2Id);
    const billId = await tabWith(
      venue,
      "Seafood rice",
      "Steak",
      "Red wine bottle",
      "House salad",
      TORTE,
    );

    const cash = await cashContribution("2026-03-10", venue.cookie, billId, "50.00");
    expect(cash.status).toBe(200);
    const day1 = await dailyClose("2026-03-10");
    expect(day1.cash).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: deviceA,
          byMethod: [{ method: "cash", amount: "50.00", tip: "0.00" }],
          cashTakings: "50.00",
        },
      ],
      tenderTotal: "50.00",
      tipTotal: "0.00",
    });
    expect(day1.vat.byRate).toEqual([]);
    expect(day1.counts.sales).toBe(0);

    const last = await manualCard("2026-03-11", venue.cookie2, billId, "70.00");
    expect(last.status).toBe(200);
    expect(last.json.invoice).toMatchObject({ total: "120.00" });
    // The invoice was filed on device B with a tender for each payment, so a cash-up that read them
    // would count day 1's €50.00 again, on device B.
    expect(
      (await tendersOfBill(venue, billId)).map((t) => [t.method, t.saleDeviceId]).sort(),
    ).toEqual([
      ["card", deviceB],
      ["cash", deviceB],
    ]);

    expect(
      await venue.db
        .select({
          billPaymentId: drawerEntries.billPaymentId,
          deviceId: drawerEntries.deviceId,
          kind: drawerEntries.kind,
          amount: drawerEntries.amount,
        })
        .from(drawerEntries)
        .where(inArray(drawerEntries.billPaymentId, [paymentIdOf(cash), paymentIdOf(last)]))
        .orderBy(drawerEntries.sequence),
    ).toEqual([
      { billPaymentId: paymentIdOf(cash), deviceId: deviceA, kind: "cash_payment", amount: 5000 },
      { billPaymentId: paymentIdOf(last), deviceId: deviceB, kind: "card_payment", amount: 7000 },
    ]);
    expect((await dailyClose("2026-03-10")).cash).toEqual(day1.cash);
    const day2 = await dailyClose("2026-03-11");
    expect(day2.cash).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: deviceB,
          byMethod: [{ method: "card", amount: "70.00", tip: "0.00" }],
          cashTakings: "0.00",
        },
      ],
      tenderTotal: "70.00",
      tipTotal: "0.00",
    });
    expect(day2.vat.grossTotal).toBe("120.00");
  });

  it("subtracts a refund given on another day on another device (test 25)", async () => {
    const deviceA = brandDeviceId(venue.deviceId);
    const deviceB = brandDeviceId(venue.device2Id);
    const billId = await tabWith(
      venue,
      "Seafood rice",
      "Steak",
      "Red wine bottle",
      "House salad",
      TORTE,
    );
    const paymentId = paymentIdOf(
      await cashContribution("2026-03-12", venue.cookie, billId, "50.00"),
    );
    const returned = await cashRefund("2026-03-13", venue.cookie2, billId, paymentId, "20.00");
    expect(returned.status).toBe(200);
    const refundId = (returned.json.refund as { id: string }).id;
    expect(
      await venue.db
        .select()
        .from(drawerEntries)
        .where(and(eq(drawerEntries.refundId, refundId), eq(drawerEntries.deviceId, deviceB))),
    ).toMatchObject([{ kind: "cash_refund", amount: -2000 }]);

    expect((await dailyClose("2026-03-12")).cash.byOrigin).toEqual([
      {
        source: "device",
        deviceId: deviceA,
        byMethod: [{ method: "cash", amount: "50.00", tip: "0.00" }],
        cashTakings: "50.00",
      },
    ]);
    expect((await dailyClose("2026-03-13")).cash).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: deviceB,
          byMethod: [{ method: "cash", amount: "-20.00", tip: "0.00" }],
          cashTakings: "-20.00",
        },
      ],
      tenderTotal: "-20.00",
      tipTotal: "0.00",
    });
  });

  // 50.00 paid in cash for 40.00, and 10.00 of it back. `back` names where the 10.00 comes from.
  it.each`
    day             | into                | back         | cash       | outside      | bar      | uncounted
    ${"2026-04-10"} | ${"the Bar drawer"} | ${"Bar"}     | ${"40.00"} | ${undefined} | ${4000}  | ${undefined}
    ${"2026-04-11"} | ${"a float"}        | ${"Bar"}     | ${"40.00"} | ${undefined} | ${-1000} | ${undefined}
    ${"2026-04-12"} | ${"a float"}        | ${"outside"} | ${"50.00"} | ${"-10.00"}  | ${0}     | ${undefined}
    ${"2026-04-13"} | ${"neither"}        | ${"none"}    | ${"40.00"} | ${undefined} | ${0}     | ${true}
    ${"2026-04-14"} | ${"the Bar drawer"} | ${"a phone"} | ${"40.00"} | ${undefined} | ${5000}  | ${undefined}
  `(
    "counts cash $cash once 10.00 of the 50.00 paid into $into goes back from $back",
    async ({ day, into, back, cash, outside, bar, uncounted }) => {
      const [till] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
      const printerId = till!.cashDrawerPrinterId!;
      if (into === "a float")
        expect(
          await send(venue.app, venue.cookie, "POST", "/api/waiter-float/take", {
            printerId,
            submissionId: randomUUID(),
            floatId: null,
            amount: "30.00",
          }),
        ).toMatchObject({ status: 200 });
      try {
        const { tabId: billId } = await seatedWith(venue, "Octopus", "Octopus", "Octopus");
        let paid!: Answer;
        const take = async () => {
          paid = await cashContribution(day, venue.cookie, billId, "50.00");
          expect(paid.status, JSON.stringify(paid.json)).toBe(200);
        };
        await (into === "neither" ? tillWithout(venue, "drawer", take) : take());
        const paymentId = paymentIdOf(paid);
        expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(
          200,
        );
        const read = await send(
          venue.app,
          venue.cookie,
          "GET",
          `/api/working-orders/${billId}/payments`,
        );
        const [payment] = read.json.payments as { uncountedCash?: true }[];
        expect(payment!.uncountedCash).toBe(uncounted);
        expect(read.json.refundDestinations).toMatchObject({
          overpaid: [
            { method: "cash", maximum: "10.00" },
            { method: "outside_waitron", maximum: "10.00" },
          ],
        });
        const before = await venue.db.$count(drawerOpens);
        const giveBack = async () => {
          const from = {
            Bar: { drawer: printerId },
            none: { drawer: "none" },
            outside: { outside: true },
            "a phone": {},
          }[back as string]!;
          const more = { overpaid: true, ...from };
          const refunded = await cashRefund(day, venue.cookie, billId, paymentId, "10.00", more);
          expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
        };
        await (back === "a phone"
          ? withoutDrawerRight(venue, till!.deviceProfileId!, giveBack)
          : tillWithout(venue, "drawer", giveBack));

        const [origin] = (await dailyClose(day)).cash.byOrigin;
        const takings = origin!.byMethod.map((row) => [row.method, row.amount]);
        expect(Object.fromEntries(takings)).toEqual({ cash, outside_waitron: outside });
        expect(await venue.db.$count(drawerOpens)).toBe(before + Number(back === "Bar"));
        expect(
          venue.db.get(sql`select coalesce(sum(d.amount), 0) as bar from drawer_entries d
            left join refunds r on r.id = d.refund_id left join tenders t on t.id = r.tender_id
            where ${paymentId} in (d.bill_payment_id, r.bill_payment_id, t.bill_payment_id)`),
        ).toEqual({ bar });
        if (into === "a float")
          expect(await send(venue.app, venue.cookie, "GET", "/api/waiter-float")).toMatchObject({
            json: { float: { expected: "80.00", guestCash: "50.00" } },
          });
      } finally {
        venue.db.run(sql`update waiter_floats set settled_at = '2026-04-20T11:00:00.000Z',
          settlement_drawer_id = ${printerId}, first_count = 0, expected_at_settlement = 0
          where settled_at is null`);
      }
    },
  );

  it("counts a walk-up cash sale's tender exactly once, as before (test 26)", async () => {
    const res = await venue
      .appAt(noonOn("2026-03-14"))
      .request(`/api/working-orders/${randomUUID()}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: venue.cookie },
        body: JSON.stringify({
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "6.00",
          dining: "eat_in",
          basket: {
            zoneId: venue.zoneId,
            lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "2" }],
          },
        }),
      });
    expect(res.status).toBe(200);

    expect((await dailyClose("2026-03-14")).cash).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "6.00", tip: "0.00" }],
          cashTakings: "6.00",
        },
      ],
      tenderTotal: "6.00",
      tipTotal: "0.00",
    });
  });

  it("shows zero net cash and reports card-only takings separately (test 27)", async () => {
    const billId = await tabWith(
      venue,
      "Seafood rice",
      "Steak",
      "Red wine bottle",
      "House salad",
      TORTE,
    );
    const paid = await cashContribution("2026-03-15", venue.cookieNoCard, billId, "50.00");
    const paymentId = paymentIdOf(paid);
    expect(
      (await cashRefund("2026-03-15", venue.cookieNoCard, billId, paymentId, "50.00")).status,
    ).toBe(200);
    // The control: a card taken on another device the same day.
    expect((await manualCard("2026-03-15", venue.cookie2, billId, "30.00")).status).toBe(200);
    const deviceC = brandDeviceId(
      (await paymentRows(venue, billId)).find((row) => row.id === paymentId)!.deviceId!,
    );

    const day = await dailyClose("2026-03-15");
    const deviceB = brandDeviceId(venue.device2Id);
    expect(day.cash.byOrigin.find((t) => t.deviceId === deviceB)).toEqual({
      source: "device",
      deviceId: deviceB,
      byMethod: [{ method: "card", amount: "30.00", tip: "0.00" }],
      cashTakings: "0.00",
    });
    expect(day.cash.byOrigin.find((t) => t.deviceId === deviceC)).toEqual({
      source: "device",
      deviceId: deviceC,
      byMethod: [{ method: "cash", amount: "0.00", tip: "0.00" }],
      cashTakings: "0.00",
    });
  });
});
