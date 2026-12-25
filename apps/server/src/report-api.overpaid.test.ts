import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountOrdersApi } from "./orders-api.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountReportApi } from "./report-api.js";
import {
  provisionBillVenue,
  seatedWith,
  send,
  takeCashContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { closeBillOnNextDay, clockAtIso } from "./testing/later-sale-date-fixture.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
afterEach(() => vi.useRealTimers());

async function dailyReport(venue: BillVenue) {
  const { token } = await withTransaction(venue.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  const reports = new Hono();
  mountReportApi(
    reports,
    { db: venue.db, cfg: { nodeId: venue.cfg.nodeId }, venueLocale: "es-ES" },
    () => {},
  );
  return async (day: string, to?: string) => {
    const response = await reports.request(
      `/management-api/reports/${to ? `period?from=${day}&to=${to}` : `daily-close?businessDay=${day}`}`,
      { headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` } },
    );
    expect(response.status).toBe(200);
    return response.json();
  };
}

const settled = { count: 0, allIssued: true, rows: [], total: "0.00" };

it.each(["cash", "card"] as const)(
  "reports the sale and extra from %s on the opening day and cash out on the refund day",
  async (method) => {
    vi.setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
    const venue = await provisionBillVenue(suite.db);
    const { tabId: billId } = await seatedWith(venue, "Octopus", "Croquettes", "Croquettes");
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "35.00",
        method,
        ...(method === "cash" ? { tendered: "35.00" } : { entry: "reader" }),
        applied: "35.00",
        tip: "0.00",
      },
    );
    expect(paid.status).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).toMatchObject({
      status: 200,
    });
    expect((await closeBillOnNextDay(venue, billId)).outcome).toMatchObject({ kind: "issued" });

    const report = await dailyReport(venue);
    const opening = await report("2026-11-22");
    expect(opening).toMatchObject({
      overpaid: {
        count: 1,
        allIssued: true,
        rows: [
          {
            billId,
            day: "2026-11-22",
            billNumber: 1,
            billName: null,
            tableName: expect.any(String),
            amount: "5.00",
          },
        ],
        total: "5.00",
      },
      vat: { grossTotal: "30.00" },
      cash: { tenderTotal: "35.00" },
      closureSummary: { billsClosed: { count: 1, total: "30.00" } },
    });

    const refund = async (amount: string, at: string) => {
      const answer = await send(
        venue.appAt(clockAtIso(at)),
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
        {
          submissionId: randomUUID(),
          overpaid: true,
          appliedAmount: amount,
          tipAmount: "0.00",
          reason: "Extra",
          override: { personId: venue.adminId, pin: "1234" },
          ...(method === "card" ? { cashInstead: true } : {}),
        },
      );
      expect(answer.status).toBe(200);
    };
    await refund("2.00", "2026-11-23T12:00:00.000Z");
    expect(await report("2026-11-22")).toEqual({
      ...opening,
      overpaid: {
        ...opening.overpaid,
        rows: [{ ...opening.overpaid.rows[0], amount: "3.00" }],
        total: "3.00",
      },
    });
    await refund("3.00", "2026-11-23T13:00:00.000Z");
    expect(await report("2026-11-22")).toEqual({ ...opening, overpaid: settled });
    expect(await report("2026-11-23")).toMatchObject({
      overpaid: settled,
      vat: { grossTotal: "0.00" },
      cash: {
        tenderTotal: "-5.00",
        ...(method === "card" ? { cashGivenBackForCardPayments: "5.00" } : {}),
      },
      closureSummary: { billsClosed: { count: 0, total: "0.00" } },
    });
  },
);

it.each(["keep", "refund"])("counts the mixed payment before a later %s", async (choice) => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
  const venue = await provisionBillVenue(suite.db);
  const { tabId: id } = await seatedWith(
    venue,
    "Red wine bottle",
    "Red wine bottle",
    "Croquettes",
    "Croquettes",
  );
  await takeCashContribution(venue, id, "20.00");
  const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "40.00",
    applied: "40.00",
    tip: "0.00",
    method: "card",
    entry: "reader",
  });
  expect(paid.status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 2)).status).toBe(200);
  expect((await closeBillOnNextDay(venue, id)).outcome.kind).toBe("issued");
  const report = await dailyReport(venue);
  const opening = await report("2026-11-22");
  expect(opening).toMatchObject({
    overpaid: { count: 1, total: "10.00" },
    vat: { grossTotal: "50.00" },
    cash: {
      tenderTotal: "60.00",
      tipTotal: "0.00",
      byOrigin: [
        {
          cashTakings: "20.00",
          byMethod: expect.arrayContaining([{ method: "card", amount: "40.00", tip: "0.00" }]),
        },
      ],
    },
  });
  const paymentId = (paid.json.payment as { id: string }).id;
  expect(
    venue.db.all(
      sql`select id, held from bill_payments where working_order_id = ${id} and held > 0`,
    ),
  ).toEqual([{ id: paymentId, held: 1000 }]);
  if (choice === "refund") {
    const refunded = await send(
      venue.appAt(clockAtIso("2026-11-23T12:00:00.000Z")),
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        overpaid: true,
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Extra",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(refunded.status).toBe(200);
    expect(await report("2026-11-22")).toEqual({ ...opening, overpaid: settled });
    expect(await report("2026-11-23")).toMatchObject({
      overpaid: settled,
      cash: {
        tenderTotal: "-10.00",
        tipTotal: "0.00",
        byOrigin: [
          {
            cashTakings: "0.00",
            byMethod: expect.arrayContaining([{ method: "card", amount: "-10.00", tip: "0.00" }]),
          },
        ],
      },
    });
    return;
  }
  const kept = await send(
    venue.appAt(clockAtIso("2026-11-23T12:00:00.000Z")),
    venue.cookie,
    "POST",
    `/api/working-orders/${id}/overpaid/keep-as-tip`,
    { submissionId: randomUUID(), overpaid: "10.00" },
  );
  expect(kept.status).toBe(200);
  const keptRow = {
    ...opening.overpaid.rows[0],
    keptBy: expect.any(String),
  };
  expect(await report("2026-11-22")).toEqual({
    ...opening,
    overpaid: { ...settled, rows: [keptRow] },
  });
  expect((await report("2026-11-23")).overpaid).toEqual(settled);
  expect(await report("2026-11-23")).toMatchObject({
    cash: { tenderTotal: "0.00", tipTotal: "10.00" },
  });
  for (const [tipAmount, remaining] of [
    ["3.00", "7.00"],
    ["7.00", "0.00"],
  ] as const) {
    const refund = await send(
      venue.appAt(clockAtIso("2026-11-23T13:00:00.000Z")),
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        keptTip: true,
        appliedAmount: "0.00",
        tipAmount,
        reason: "Tip",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(refund.json).toMatchObject({ refund: { state: "completed" } });
    expect((await report("2026-11-21", "2026-11-22")).overpaid).toEqual({
      ...settled,
      rows: [{ ...keptRow, amount: remaining }],
    });
  }
});

it("leaves advances and underpaid bills out of the extra held at cutover", async () => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  await takeCashContribution(venue, billId, "4.00", true);
  await takeCashContribution(venue, billId, "12.00");
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).toMatchObject({
    status: 200,
  });
  expect((await closeBillOnNextDay(venue, billId)).outcome).toMatchObject({ kind: "issued" });
  const unpaid = await seatedWith(venue, "Red wine bottle");
  expect((await closeBillOnNextDay(venue, unpaid.tabId)).outcome).toMatchObject({ kind: "issued" });

  const report = await dailyReport(venue);
  expect(await report("2026-11-22")).toMatchObject({ overpaid: { total: "6.00" } });
  const kept = await send(
    venue.appAt(clockAtIso("2026-11-23T12:00:00.000Z")),
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/overpaid/keep-as-tip`,
    { submissionId: randomUUID(), overpaid: "6.00" },
  );
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  expect(await report("2026-11-22")).toMatchObject({
    overpaid: { ...settled, rows: [{ billId, amount: "6.00", keptBy: expect.any(String) }] },
  });
});

it("moves a Dashboard Keep from all waiting days to the day of the meal", async () => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00Z"));
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  // The extra must span payments whichever one the box applies first.
  for (let i = 0; i < 12; i++) await takeCashContribution(venue, billId, "1.00");
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).toMatchObject({
    status: 200,
  });
  expect((await closeBillOnNextDay(venue, billId)).outcome).toMatchObject({ kind: "issued" });
  const report = await dailyReport(venue);
  expect((await report("2026-11-23")).overpaid).toMatchObject({ count: 1, total: "2.00" });
  const { token } = await withTransaction(venue.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  const app = new Hono();
  mountOrdersApi(
    app,
    {
      db: venue.db,
      backend: venue.backend,
      cfg: venue.cfg,
      tradingContext: venue.cfg,
      money: { admission: testTradingAdmission(), clock: clockAtIso("2026-11-23T12:00:00.000Z") },
      invoiceEmailAvailable: async () => false,
    },
    () => {},
  );
  const kept = await send(
    app,
    `${MANAGEMENT_COOKIE}=${token}`,
    "POST",
    `/management-api/orders/${billId}/overpaid/keep-as-tip`,
    { submissionId: randomUUID(), overpaid: "2.00" },
  );
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  expect((await report("2026-11-21")).overpaid).toEqual(settled);
  expect((await report("2026-11-23")).overpaid).toEqual(settled);
  expect((await report("2026-11-22")).overpaid).toMatchObject({
    ...settled,
    rows: [{ billId, amount: "2.00", keptBy: expect.any(String) }],
  });
  const reopened = await reopenInPlace(venue, billId);
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  expect((await report("2026-11-22")).overpaid).toEqual(settled);
});

it("lists and totals all waiting bills regardless of opening day after a partial refund", async () => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00Z"));
  const venue = await provisionBillVenue(suite.db);
  const close = async (amount: string) => {
    const { tabId } = await seatedWith(venue, "Croquettes", "Red wine bottle");
    const payment = await takeCashContribution(venue, tabId, amount);
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
    expect((await closeBillOnNextDay(venue, tabId)).outcome.kind).toBe("issued");
    return { tabId, payment };
  };
  const first = await close("20.00");
  vi.setSystemTime(new Date("2026-11-23T12:00:00Z"));
  const second = await close("14.00");
  const report = await dailyReport(venue);
  for (const date of ["2026-11-24", "2026-11-23"]) {
    expect((await report(date)).overpaid).toMatchObject({
      count: 2,
      allIssued: true,
      rows: [
        { billId: first.tabId, day: "2026-11-22", amount: "10.00" },
        { billId: second.tabId, day: "2026-11-23", amount: "4.00" },
      ],
      total: "14.00",
    });
  }
  const range = () => report("2026-11-22", "2026-11-23");
  expect(await range()).toMatchObject({ overpaid: { count: 2, total: "14.00" } });
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${first.tabId}/payments/${first.payment}/refunds`,
    {
      submissionId: randomUUID(),
      overpaid: true,
      appliedAmount: "2.00",
      tipAmount: "0.00",
      reason: "Extra",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(answer.status).toBe(200);
  expect(await range()).toMatchObject({
    overpaid: {
      count: 2,
      rows: [
        { billId: first.tabId, day: "2026-11-22", amount: "8.00" },
        { billId: second.tabId, day: "2026-11-23", amount: "4.00" },
      ],
      total: "12.00",
    },
  });
});

it("reports a bill left open and overpaid on its opening day, from the next business day", async () => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00Z"));
  const venue = await provisionBillVenue(suite.db);
  const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  await takeCashContribution(venue, tabId, "30.00");
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
  vi.setSystemTime(new Date("2026-11-23T12:00:00Z"));
  const report = await dailyReport(venue);
  const rows = [{ day: "2026-11-22", amount: "10.00" }];
  const overpaid = { count: 1, allIssued: false, open: true, rows, total: "10.00" };
  expect(await report("2026-11-22")).toMatchObject({ overpaid });
  expect(await report("2026-11-22", "2026-11-23")).toMatchObject({ overpaid });
});
