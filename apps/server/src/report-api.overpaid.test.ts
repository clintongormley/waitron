import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountReportApi } from "./report-api.js";
import { provisionBillVenue, seatedWith, send, type BillVenue } from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { closeBillOnNextDay, clockAtIso } from "./testing/later-sale-date-fixture.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
afterEach(() => vi.useRealTimers());

async function takeCash(venue: BillVenue, billId: string, amount: string, ownReceipt = false) {
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ownReceipt,
    },
  );
  expect(paid.status).toBe(200);
  return (paid.json.payment as { id: string }).id;
}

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
  return async (day: string) => {
    const response = await reports.request(
      `/management-api/reports/daily-close?businessDay=${day}`,
      {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
      },
    );
    expect(response.status).toBe(200);
    return response.json();
  };
}

it("reports the sale and the extra on the opening day and the cash out on the refund day", async () => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedWith(venue, "Octopus", "Croquettes", "Croquettes");
  const paymentId = await takeCash(venue, billId, "35.00");
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).toMatchObject({
    status: 200,
  });
  expect((await closeBillOnNextDay(venue, billId)).outcome).toMatchObject({ kind: "issued" });

  const report = await dailyReport(venue);
  const opening = await report("2026-11-22");
  expect(opening).toMatchObject({
    heldToGiveBack: "5.00",
    vat: { grossTotal: "30.00" },
    cash: { tenderTotal: "35.00" },
    closureSummary: { billsClosed: { count: 0, total: "0.00" } },
  });

  const refund = (amount: string, at: string) =>
    send(
      venue.appAt(clockAtIso(at)),
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: amount,
        tipAmount: "0.00",
        reason: "Extra",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
  expect(await refund("2.00", "2026-11-23T12:00:00.000Z")).toMatchObject({ status: 200 });
  expect(await report("2026-11-22")).toEqual(opening);
  expect(await refund("3.00", "2026-11-23T13:00:00.000Z")).toMatchObject({ status: 200 });
  expect(await report("2026-11-22")).toEqual(opening);
  expect(await report("2026-11-23")).toMatchObject({
    heldToGiveBack: "0.00",
    vat: { grossTotal: "0.00" },
    cash: { tenderTotal: "-5.00" },
    closureSummary: { billsClosed: { count: 1, total: "30.00" } },
  });
});

it("leaves advances and underpaid bills out of the extra held at cutover", async () => {
  vi.setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  await takeCash(venue, billId, "4.00", true);
  await takeCash(venue, billId, "12.00");
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).toMatchObject({
    status: 200,
  });
  expect((await closeBillOnNextDay(venue, billId)).outcome).toMatchObject({ kind: "issued" });
  const unpaid = await seatedWith(venue, "Red wine bottle");
  expect((await closeBillOnNextDay(venue, unpaid.tabId)).outcome).toMatchObject({ kind: "issued" });

  const report = await dailyReport(venue);
  expect(await report("2026-11-22")).toMatchObject({ heldToGiveBack: "6.00" });
});
