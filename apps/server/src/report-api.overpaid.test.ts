import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeVatCorrections, computeVatReturn } from "@waitron/reporting";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountOrdersApi } from "./orders-api.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountReportApi } from "./report-api.js";
import {
  provisionBillVenue,
  seatedWith,
  send,
  takeCashContribution,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { seatedWithOneHeld } from "./testing/added-dish.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { payInCash, printBill, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { closeBillOnNextDay, clockAtIso, recordDates } from "./testing/later-sale-date-fixture.js";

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
      money: {
        admission: testTradingAdmission(),
        clock: clockAtIso("2026-11-23T12:00:00.000Z"),
        invoiceEmailAvailable: async () => false,
      },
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

describe("a 10.00 dish never sent, that the day close takes off a 40.00 bill of 31 December", () => {
  type Bill = Awaited<ReturnType<typeof printedBill>>;
  type Work = (bill: Bill) => Promise<unknown>;
  const TAKEN_OFF = { "2026-12-31": ["30.00", 1, "1.000"] };

  async function printedBill(discount?: string) {
    vi.setSystemTime(new Date("2026-12-31T20:00:00Z"));
    const venue = await provisionBillVenue(suite.db, { printReceipts: true });
    const party = await seatedWithOneHeld(venue, ["Octopus", "Croquettes"], "Croquettes");
    if (discount) await settledBillSteps(() => venue).billDiscount(party.tabId, discount);
    expect((await printBill(venue, party, party.tabId, true)).status).toBe(200);
    const close = async (day: string) =>
      expect(await newDayCloseJob(venue, { at: new Date(`${day}T04:01:00Z`) }).pass()).toBeNull();
    return { venue, billId: party.tabId, close };
  }

  const closedOn =
    (day: string, method?: "cash" | "card"): Work =>
    async ({ venue, billId, close }) => {
      if (method) await takeContribution(venue, billId, "35.00", { method });
      await close(day);
    };
  const reopenedByStaff: Work = async ({ venue, billId, close }) => {
    await payInCash(venue, billId, "40.00");
    vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
    const approver = { personId: venue.adminId, pin: "1234" };
    expect((await reopenInPlace(venue, billId, { approver })).status).toBe(200);
    await close("2027-01-02");
  };

  it.each<[string, string, Work, Record<string, unknown[]>]>([
    ["unpaid", "2027-01-01", closedOn("2027-01-01"), TAKEN_OFF],
    ["holding 35.00 in cash", "2027-01-01", closedOn("2027-01-01", "cash"), TAKEN_OFF],
    ["holding 35.00 by card", "2027-01-01", closedOn("2027-01-01", "card"), TAKEN_OFF],
    ["with the box off for two days", "2027-01-03", closedOn("2027-01-03"), TAKEN_OFF],
    [
      "reopened by staff on 1 January",
      "2027-01-02",
      reopenedByStaff,
      { "2026-12-31": ["40.00", 0, "2.000"], "2027-01-01": ["-10.00", 1, "-1.000"] },
    ],
  ])("counts on one day, and once in the week: %s", async (_, corrected, work, expected) => {
    const bill = await printedBill();
    await work(bill);

    const { venue } = bill;
    const report = await dailyReport(venue);
    const figures = async (...days: [string, string?]) => {
      const { vat, counts, topSellers } = await report(...days);
      const sold = topSellers.find(({ name }: { name: string }) => name === "Croquettes");
      return [vat.grossTotal, counts?.corrections, sold?.quantity];
    };
    for (const day of ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"])
      expect(await figures(day), day).toEqual(expected[day] ?? ["0.00", 0, undefined]);
    expect(await figures("2026-12-28", "2027-01-03")).toEqual(["30.00", undefined, "1.000"]);
    // The invoices' dates and the VAT return do not follow the day the report counts.
    const filed = venue.db.all<{ id: string }>(sql`select id from sales order by rowid`);
    expect(filed.map(({ id }) => recordDates(venue, id))).toEqual([
      { operationDate: null, issueDate: "2026-12-31" },
      { operationDate: "2026-12-31", issueDate: corrected },
    ]);
    const old = { year: 2026, period: { kind: "quarter", quarter: 4 } } as const;
    const next = { year: 2027, period: { kind: "quarter", quarter: 1 } } as const;
    const taxes = await withTransaction(venue.db, async (tx) => [
      (await computeVatReturn(tx, old)).taxTotal,
      (await computeVatReturn(tx, next)).taxTotal,
      ...(await computeVatCorrections(tx, next)).rows.map(({ tax }) => tax),
    ]);
    expect(taxes).toEqual(["3.64", "0.00", "-0.91"]);
  });
  it("still counts a dish as sold that the bill's discount, kept whole, now covers", async () => {
    const { venue, close } = await printedBill("30.00");
    await close("2027-01-01");
    const { topSellers } = await (await dailyReport(venue))("2026-12-31");
    expect(topSellers.map(({ quantity }: { quantity: string }) => quantity)).toEqual([
      "1.000",
      "1.000",
    ]);
  });
});
