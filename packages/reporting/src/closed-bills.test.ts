import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  billPayments,
  billReopenings,
  CORE_MIGRATIONS,
  sales,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedBillPayment,
  seedBillRefund,
  seedNodeAndSeries,
  seedOpenOrder,
  seedSale,
  seedVenueWithSeries,
  settleOrder,
} from "../test/fixtures.js";
import type { SeededVenue } from "../test/fixtures.js";
import { addDecimal, decimal } from "@waitron/shared";
import { computeDepartmentClosedBills } from "./closed-bills.js";
import type { DailyCloseInput } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
let venue: SeededVenue;
const DAY = "2026-08-04";
const NEXT_DAY = "2026-08-05";
const noon = "2026-08-04T10:00:00.000Z";
const evening = "2026-08-04T20:00:00.000Z";
const nextNoon = "2026-08-05T10:00:00.000Z";

beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
});

async function run(overrides: Partial<DailyCloseInput> = {}) {
  const input: DailyCloseInput = {
    cutoverChanges: [],
    nodeIds: [venue.nodeId],
    businessDay: DAY,
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    ...overrides,
  };
  return withTransaction(suite.db, async (tx) => {
    const rows = await computeDepartmentClosedBills(tx, input);
    return rows.reduce(
      (sum, row) => ({
        count: sum.count + row.billsClosed.count,
        total: addDecimal(sum.total, row.billsClosed.total),
      }),
      { count: 0, total: decimal("0.00") },
    );
  });
}

async function bill(
  seed: Pick<SeededVenue, "deviceId" | "nodeId" | "seriesId">,
  orderNumber: number,
  opts: { total: string; issuedAt: string; settledAt?: string },
): Promise<string> {
  const { orderId } = await seedOpenOrder(suite.db, seed, orderNumber);
  await seedSale(suite.db, seed, {
    invoiceNumber: orderNumber,
    issuedAt: opts.issuedAt,
    total: opts.total,
    lines: [{ vatRate: "10.00", lineTotal: opts.total }],
    workingOrderId: orderId,
  });
  if (opts.settledAt !== undefined) await settleOrder(suite.db, orderId, opts.settledAt);
  return orderId;
}

async function zeroReceiptWithEarlierRefund(applied: string, issuedAt: string) {
  const { orderId } = await seedOpenOrder(suite.db, venue, 1);
  await suite.db
    .update(workingOrders)
    .set({ openedAt: noon, trustedOpenedAt: noon })
    .where(eq(workingOrders.id, orderId));
  const billPaymentId = await seedBillPayment(
    suite.db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { method: "cash", applied, state: "received", at: noon },
  );
  const ref = { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId };
  await seedBillRefund(suite.db, ref, { applied: "5.00", state: "completed", at: evening });
  await seedSale(suite.db, venue, {
    invoiceNumber: 1,
    source: "business_day_close",
    issuedAt,
    total: "0.00",
    lines: [{ vatRate: "10.00", lineTotal: "0.00" }],
    workingOrderId: orderId,
  });
  return { orderId, ref };
}

describe("department closed bills", () => {
  it("counts settled bills at their invoice totals, leaving out open bills and unsettled invoices", async () => {
    await bill(venue, 1, { total: "220.00", issuedAt: noon, settledAt: noon });
    await bill(venue, 2, { total: "100.00", issuedAt: noon, settledAt: noon });
    const { orderId: openOrder } = await seedOpenOrder(suite.db, venue, 3);
    await seedBillPayment(
      suite.db,
      { workingOrderId: openOrder, deviceId: venue.deviceId },
      { method: "cash", applied: "10.00", state: "received", at: noon },
    );
    await bill(venue, 4, { total: "50.00", issuedAt: noon });

    expect(await run()).toEqual({ count: 2, total: "320.00" });
  });

  it("counts a bill on the business day it was settled, not the day it was invoiced", async () => {
    await bill(venue, 1, { total: "100.00", issuedAt: evening, settledAt: nextNoon });

    expect(await run()).toEqual({ count: 0, total: "0.00" });
    expect(await run({ businessDay: NEXT_DAY })).toEqual({ count: 1, total: "100.00" });
  });

  it("keeps a bill reopened the next day on the day it was first settled", async () => {
    const orderId = await bill(venue, 1, { total: "100.00", issuedAt: noon, settledAt: noon });
    await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "cash", applied: "100.00", state: "received", at: noon },
    );
    const [payment] = await suite.db.select().from(billPayments);
    const [sale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, orderId));
    await suite.db.insert(billReopenings).values({
      workingOrderId: orderId,
      reopenedBy: payment!.requestedBy!,
      reopenedAt: nextNoon,
      reopenedVersionId: sale!.id,
      statusBefore: "settled",
      settledAtBefore: noon,
    });
    await suite.db
      .update(workingOrders)
      .set({ status: "open", settledAt: null })
      .where(eq(workingOrders.id, orderId));

    expect(await run()).toEqual({ count: 1, total: "100.00" });
    expect(await run({ businessDay: NEXT_DAY })).toEqual({ count: 0, total: "0.00" });
  });

  it("counts a zero-total bill settled by the automatic close on its opening day", async () => {
    const { orderId } = await zeroReceiptWithEarlierRefund("5.00", nextNoon);
    await settleOrder(suite.db, orderId, nextNoon);

    expect(await run()).toEqual({ count: 1, total: "0.00" });
    expect(await run({ businessDay: NEXT_DAY })).toEqual({ count: 0, total: "0.00" });
  });

  it("counts a zero day-close receipt when the remaining extra is refunded after issue", async () => {
    const { orderId, ref } = await zeroReceiptWithEarlierRefund(
      "15.00",
      "2026-08-05T04:00:00.000Z",
    );

    expect(await run()).toEqual({ count: 0, total: "0.00" });
    expect(await run({ businessDay: NEXT_DAY })).toEqual({ count: 0, total: "0.00" });

    await seedBillRefund(suite.db, ref, { applied: "10.00", state: "completed", at: nextNoon });
    await settleOrder(suite.db, orderId, nextNoon);
    expect(await run()).toEqual({ count: 0, total: "0.00" });
    expect(await run({ businessDay: NEXT_DAY })).toEqual({ count: 1, total: "0.00" });
  });

  it("counts a nonzero automatic close bill when staff settle it later", async () => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    await suite.db
      .update(workingOrders)
      .set({ openedAt: evening, trustedOpenedAt: evening })
      .where(eq(workingOrders.id, orderId));
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      source: "business_day_close",
      issuedAt: nextNoon,
      total: "100.00",
      lines: [{ vatRate: "10.00", lineTotal: "100.00" }],
      workingOrderId: orderId,
    });
    await settleOrder(suite.db, orderId, nextNoon);

    expect(await run()).toEqual({ count: 0, total: "0.00" });
    expect(await run({ businessDay: NEXT_DAY })).toEqual({ count: 1, total: "100.00" });
  });

  it("leaves out a bill settled on another box unless the read is venue-wide", async () => {
    await bill(venue, 1, { total: "100.00", issuedAt: noon, settledAt: noon });
    const second = await seedNodeAndSeries(suite.db);
    await bill({ ...venue, ...second }, 2, { total: "40.00", issuedAt: noon, settledAt: noon });

    expect(await run()).toEqual({ count: 1, total: "100.00" });
    expect(await run({ nodeIds: undefined })).toEqual({ count: 2, total: "140.00" });
  });
});
