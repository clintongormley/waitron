import { eq } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { billPayments, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { computeDailyClose, computeVatSummaryForPeriod } from "@waitron/reporting";
import { decimal } from "@waitron/shared";
import { listAccountantExport } from "./accountant-export.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import { inTx, statusOf } from "./testing/bill-venue.js";
import { compWholeBill } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
afterEach(() => vi.useRealTimers());

it("counts a refund made on 31 December and found on 1 January in January alone", async () => {
  vi.setSystemTime(new Date("2026-12-31T19:00:00.000Z"));
  const advanceVenue = await provisionAdvanceVenue(suite.db);
  const { venue } = advanceVenue;
  const { seated, cash } = advanceBills(() => advanceVenue);
  const billId = await seated("Ham croquettes", "House paella", "Bread basket");
  const card = { method: "card", entry: "reader", tendered: undefined };
  expect((await cash(billId, "26.70", card)).status).toBe(200);
  expect((await cash(billId, "2.20")).status).toBe(200);
  expect(await statusOf(venue, billId)).toBe("settled");

  const days = { timeZone: "Europe/Madrid", dayCutover: "00:00", cutoverChanges: [] };
  const day = (businessDay: string) =>
    inTx(venue, (tx) => computeDailyClose(tx, { ...days, businessDay }));
  const month = (from: string, to: string) =>
    inTx(venue, async (tx) => ({
      vat: await computeVatSummaryForPeriod(tx, {
        ...days,
        fromBusinessDay: from,
        toBusinessDay: to,
      }),
      workbook: await listAccountantExport(tx, { from, to }),
    }));
  const december = async () => ({
    day: await day("2026-12-31"),
    ...(await month("2026-12-01", "2026-12-31")),
  });
  const before = await december();
  expect(before.day.cash.tenderTotal).toBe("28.90");

  const [payment] = await venue.db
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(billPayments, eq(billPayments.id, payments.billPaymentId))
    .where(eq(billPayments.workingOrderId, billId));
  const now = new Date("2027-01-01T11:00:00.000Z");
  vi.setSystemTime(now);
  await withTransaction(venue.db, (tx) =>
    storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, payment!.id, [
      {
        providerRefundRef: "app",
        amount: decimal("26.70"),
        at: new Date("2026-12-31T20:14:00.000Z"),
      },
    ]),
  );

  expect(await december()).toEqual(before);
  const newYear = await day("2027-01-01");
  expect(newYear.cash.byOrigin).toMatchObject([
    { source: "payment_check", byMethod: [{ method: "card", amount: "-26.70" }] },
  ]);
  const january = await month("2027-01-01", "2027-01-31");
  expect(january.vat.grossTotal).toBe("0.00");
  expect(january.workbook.refundsWithoutCorrective).toMatchObject([{ amount: "26.70" }]);

  const approver = { personId: venue.adminId, pin: "1234" };
  expect((await reopenInPlace(venue, billId, { approver })).status).toBe(200);
  expect((await cash(billId, "26.70")).status).toBe(200);
  expect(await december()).toEqual(before);
  expect((await day("2027-01-01")).cash).toMatchObject({ tenderTotal: "0.00", tipTotal: "0.00" });
  const again = await month("2027-01-01", "2027-01-31");
  expect(again.vat).toEqual(january.vat);
  expect(again.workbook.refundsWithoutCorrective).toEqual([]);
});

it("leaves the day of a 0.00 bill the day close closed as it was, when its extra went back", async () => {
  vi.setSystemTime(new Date("2026-12-31T19:00:00.000Z"));
  const advanceVenue = await provisionAdvanceVenue(suite.db);
  const { venue } = advanceVenue;
  const { seated, cash } = advanceBills(() => advanceVenue);
  const billId = await seated("Wine");
  const card = { method: "card", entry: "reader", tendered: undefined, reserveOnly: true };
  const paid = await cash(billId, "5.00", card);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  await compWholeBill(venue, billId, 10_000);
  expect(await statusOf(venue, billId)).toBe("open");
  const closing = new Date("2027-01-01T06:00:00.000Z");
  vi.setSystemTime(closing);
  expect(await newDayCloseJob(venue, { at: closing }).pass()).toBeNull();
  expect(await statusOf(venue, billId)).toBe("settled");

  const days = { timeZone: "Europe/Madrid", dayCutover: "00:00", cutoverChanges: [] };
  const both = () =>
    inTx(venue, async (tx) => [
      await computeDailyClose(tx, { ...days, businessDay: "2026-12-31" }),
      await computeDailyClose(tx, { ...days, businessDay: "2027-01-01" }),
    ]);
  const [before] = await both();
  expect(before!.departmentTakings).toMatchObject([{ billsClosed: { count: 1, total: "0.00" } }]);
  const [payment] = await venue.db.select({ id: payments.id }).from(payments);
  const now = new Date("2027-01-01T11:00:00.000Z");
  vi.setSystemTime(now);
  await inTx(venue, (tx) =>
    storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, payment!.id, [
      { providerRefundRef: "app", amount: decimal("5.00"), at: now },
    ]),
  );
  const [after, next] = await both();
  expect(after).toEqual(before);
  expect(next!.cash.tenderTotal).toBe("-5.00");
});
