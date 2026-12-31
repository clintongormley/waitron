import { bookings, BOOKINGS_CUSTOMERS, BOOKINGS_FLOOR_ANNOTATIONS } from "@waitron/bookings";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { bookingRoom } from "./booking-room.js";
import { createTable } from "./testing/live-table.js";
import { TORTE } from "./testing/venue-dessert.js";
import { seedFinishedDrawer } from "./testing/drawer-history-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sales, withTransaction, readVenueClock } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addDecimal, decimal, saleId as brandSaleId } from "@waitron/shared";
import {
  computeCategorySales,
  computeDailyClose,
  computeTopSellers,
  computeVatSummaryForPeriod,
} from "@waitron/reporting";
import { loginWithPin, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  readOpeningHoursModel,
  replaceMenuWeek,
  recordKitchenNotices,
} from "@waitron/venue-service";
import { settleSale } from "@waitron/core";
import { SESSION_COOKIE } from "./till-session.js";
import { send } from "./testing/bill-venue.js";
import {
  computeAdjustmentReport,
  createAdjustmentReason,
  policySnapshotOf,
  recordAdjustment,
} from "@waitron/adjustments";
import {
  billlessSale,
  contribute,
  parked,
  placedIssuedBill,
  voidInvoice,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { venueFiscalSelection } from "@waitron/provisioning";
import { ALL_MODULES } from "./modules.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { mountReportApi } from "./report-api.js";
import { listOrders } from "./orders-list.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
let app: Hono;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-02T12:00:00.000Z"));
  venue = await provisionOrderVenue(suite.db);
  app = new Hono();
  mountReportApi(app, { db: suite.db, cfg: venue.cfg, venueLocale: "es-ES" }, () => {});
  mountVenueSettingsApi(
    app,
    {
      db: suite.db,
      now: () => new Date(),
      customerBookings: BOOKINGS_CUSTOMERS,
      fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution!,
    },
    () => {},
  );
});
afterEach(() => vi.useRealTimers());
const inTx = <T>(fn: Parameters<typeof withTransaction<T>>[1]) => withTransaction(suite.db, fn);
async function managerCookie() {
  const session = await inTx((tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  return `${MANAGEMENT_COOKIE}=${session.token}`;
}
const report = async (path: string) => {
  const response = await app.request(`/management-api/reports/${path}`, {
    headers: { Cookie: await managerCookie() },
  });
  expect(response.status).toBe(200);
  return response.json() as Promise<Record<string, unknown>>;
};
// A Save takes the next changeover, so each one is pressed on Nov 3 to move Nov 4's start.
const SAVE_BEFORE_NOV_4_CHANGEOVER = new Date("2026-11-03T12:00:00.000Z");
async function schedule(cutover: string) {
  await inTx(async (tx) => {
    const model = await readOpeningHoursModel(tx, new Date());
    for (const department of model.departments) {
      const periodId = department.periods[0]?.id;
      await replaceMenuWeek(
        tx,
        department.id,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: periodId === undefined ? [] : [{ periodId, startsAt: "09:00", endsAt: "17:00" }],
        })),
        new Date(),
        1,
      );
    }
  });
  const resume = new Date();
  vi.setSystemTime(SAVE_BEFORE_NOV_4_CHANGEOVER);
  const response = await app.request("/management-api/venue-details/business-day-start", {
    method: "PUT",
    headers: { Cookie: await managerCookie(), "content-type": "application/json" },
    body: JSON.stringify({
      effectiveBusinessDay: "2026-11-04",
      dayCutover: cutover,
      expectedClockRevision: 1,
    }),
  });
  vi.setSystemTime(resume);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ changed: true });
}

async function reserve(time: string) {
  return inTx(async (tx) => {
    const { id: tableId } = await createTable(tx, { label: time, zoneId: venue.zoneId });
    const id = await seedBooking(tx, {
      ...(await bookingSlot(tx, "2026-11-04", time, bookingRoom)),
      tableId,
      contactName: "Guest",
      partySize: 2,
      createdBy: venue.adminId,
    });
    return { id, tableId };
  });
}

const diary = (day: string) =>
  suite.db
    .select({ id: bookings.id })
    .from(bookings)
    .where(eq(bookings.businessDay, day))
    .orderBy(bookings.arrivesAt);

it("keeps a 04:00 booking on the floor and moves it to the new diary day", async () => {
  const early = await reserve("04:00");
  const later = await reserve("07:00");
  expect(await diary("2026-11-03")).toEqual([{ id: early.id }]);
  await schedule("03:00");
  const floor = await inTx((tx) =>
    BOOKINGS_FLOOR_ANNOTATIONS.annotate(tx, new Date("2026-11-04T03:00:00Z"), [early.tableId]),
  );
  expect(floor.get(early.tableId)).toEqual({ reservedTime: "04:00", reservationDue: true });
  expect(await diary("2026-11-04")).toEqual([{ id: early.id }, { id: later.id }]);
});

async function frozen() {
  return inTx(async (tx) => {
    const result: Record<string, unknown> = {};
    for (const table of [
      "sales",
      "sale_lines",
      "sale_settlements",
      "sale_voids",
      "tenders",
      "bill_payments",
      "refunds",
      "invoice_series",
      "verifactu_records",
      "drawer_entries",
      "adjustments",
      "working_orders",
      "kitchen_notices",
    ]) {
      // Identifiers are fixed above; quote them through the engine's identifier builder.
      result[table] = (
        await tx.execute(sql`select * from ${sql.identifier(table)} order by rowid`)
      ).rows;
    }
    return result;
  });
}
async function derived(day: string) {
  return inTx(async (tx) => {
    const clock = await readVenueClock(tx);
    const range = {
      ...clock,
      nodeIds: [venue.cfg.nodeId],
      fromBusinessDay: day,
      toBusinessDay: day,
    };
    const close = await computeDailyClose(tx, {
      ...clock,
      nodeIds: [venue.cfg.nodeId],
      businessDay: day,
    });
    const vat = await computeVatSummaryForPeriod(tx, range);
    const top = await computeTopSellers(tx, { ...range, limit: 10 });
    const categories = await computeCategorySales(tx, { ...range, mode: "at_time_of_sale" });
    const adjustments = await computeAdjustmentReport(tx, range);
    return { close, vat, top, categories, adjustments };
  });
}

describe("dated business-day reporting through real storage", () => {
  it("preserves historical reports and complete frozen fiscal and close rows", async () => {
    await billlessSale(venue);
    await parked(venue, "Small beer");
    await inTx((tx) =>
      seedFinishedDrawer(tx, {
        nodeId: venue.cfg.nodeId,
        personId: venue.adminId,
        recordedAt: "2026-11-02T12:00:00.000Z",
      }),
    );
    vi.setSystemTime(new Date("2026-11-03T12:00:00.000Z"));
    const deferred = await placedIssuedBill(venue, "Small beer");
    const voided = await placedIssuedBill(venue, TORTE);
    await voidInvoice(venue, voided);
    const bill = await parked(venue, TORTE);
    const session = await inTx((tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.operatorId, pin: "5555" }),
    );
    venue.cookie = venue.cookie.replace(
      /waitron_till_session=[^;]+/,
      `${SESSION_COOKIE}=${session.token}`,
    );
    await contribute(venue, bill, "5.00");
    const payment = await inTx(
      async (tx) =>
        (
          await tx.execute<{ id: string }>(
            sql`select id from bill_payments where working_order_id = ${bill}`,
          )
        ).rows[0]!,
    );
    const refund = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${bill}/payments/${payment.id}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "2.00",
        tipAmount: "0.00",
        reason: "Too much",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(refund.status).toBe(200);
    await inTx(async (tx) => {
      const reason = await createAdjustmentReason(tx, {
        name: "Clock fixture",
        names: {},
        kind: "comp",
        actions: ["discount_amount"],
        maxPercentBp: null,
        maxAmount: null,

        noteRequired: false,
      });
      await recordAdjustment(tx, {
        workingOrderId: bill,
        line: null,
        quantity: null,
        reason: {
          id: reason.id,
          name: reason.name,
          policy: policySnapshotOf(reason, { maxBillComp: null }),
        },
        action: "discount_amount",
        percentBp: null,
        beforeAmount: decimal("18.00"),
        afterAmount: decimal("17.00"),
        reduction: decimal("1.00"),
        nominalValue: decimal("18.00"),
        requestedBy: venue.operatorId,
        approvedBy: null,
        note: null,
      });
    });
    vi.setSystemTime(new Date("2026-11-04T01:00:00.000Z"));
    await inTx(async (tx) => {
      const [sale] = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.workingOrderId, deferred));
      await settleSale(tx, {
        saleId: brandSaleId(sale!.id),
        tenders: [{ method: "cash", amount: "3.00", tipAmount: "0.00", settledAt: new Date() }],
      });
    });
    const mixedBefore = await derived("2026-11-03");
    expect(mixedBefore.close.vat.grossTotal).toBe("3.00");
    expect(mixedBefore.close.cash.tenderTotal).toBe("6.00");
    expect(mixedBefore.adjustments.overall).toMatchObject({ count: 1, reduction: "1.00" });
    const rows = await frozen();
    for (const table of [
      "sale_settlements",
      "sale_voids",
      "bill_payments",
      "refunds",
      "adjustments",
    ])
      expect((rows[table] as unknown[]).length).toBeGreaterThan(0);
    expect((rows.verifactu_records as unknown[]).length).toBeGreaterThan(0);
    expect(rows.drawer_entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "count", amount: 800 }),
        expect.objectContaining({ kind: "finish", amount: 800 }),
      ]),
    );
    const before = await derived("2026-11-02");
    expect(before.close.vat.grossTotal).toBe("12.10");
    expect(before.close.cash.tenderTotal).toBe("12.10");
    const httpBefore = await report("daily-close?businessDay=2026-11-02");
    await schedule("03:00");
    expect(await frozen()).toEqual(rows);
    expect(await derived("2026-11-02")).toEqual(before);
    expect(await derived("2026-11-03")).toEqual(mixedBefore);
    expect(await report("daily-close?businessDay=2026-11-02")).toEqual(httpBefore);
  });
  it.each(["03:00", "07:00"])(
    "reads close, period, overview and order filters at the %s boundary",
    async (cutover) => {
      await schedule(cutover);
      const at = cutover === "03:00" ? "2026-11-04T02:00:00.000Z" : "2026-11-04T06:00:00.000Z";
      vi.setSystemTime(new Date(new Date(at).getTime() - 1));
      const beforeSale = await billlessSale(venue);
      vi.setSystemTime(new Date(at));
      const atSale = await billlessSale(venue);
      const preceding = await report("daily-close?businessDay=2026-11-03");
      const following = await report("daily-close?businessDay=2026-11-04");
      expect(preceding.vat).toMatchObject({ grossTotal: "12.10" });
      expect(following.vat).toMatchObject({ grossTotal: "12.10" });
      const period = await report("period?from=2026-11-03&to=2026-11-04");
      expect(period.vat).toMatchObject({ grossTotal: "24.20" });
      const day3 = await derived("2026-11-03");
      const day4 = await derived("2026-11-04");
      expect(addDecimal(day3.close.vat.grossTotal, day4.close.vat.grossTotal)).toBe(
        decimal("24.20"),
      );
      const page = await inTx(async (tx) => {
        const clock = await readVenueClock(tx);
        return listOrders(tx, {
          status: "all",
          credited: false,
          scope: "all",
          limit: 50,
          dates: { ...clock, from: "2026-11-03", to: "2026-11-03" },
        });
      });
      expect(page.rows.map((row) => row.id)).toEqual([beforeSale]);
      expect(page.rows.map((row) => row.id)).not.toContain(atSale);
      const ordersResponse = await venue.orders.request(
        "/management-api/orders?status=all&from=2026-11-03&to=2026-11-03",
        { headers: { Cookie: await managerCookie() } },
      );
      expect(ordersResponse.status).toBe(200);
      const orders = (await ordersResponse.json()) as { rows: { id: string }[] };
      expect(orders.rows.map((row) => row.id)).toEqual([beforeSale]);

      const overviewResponse = await app.request("/management-api/reports/overview", {
        headers: { Cookie: await managerCookie() },
      });
      expect(overviewResponse.status).toBe(200);
      expect(await overviewResponse.json()).toMatchObject({
        businessDay: "2026-11-04",
        takings: { grossTotal: "12.10" },
      });
    },
  );
  it("shows the same finished drawer close on the newly assigned business date", async () => {
    await inTx((tx) =>
      seedFinishedDrawer(tx, {
        nodeId: venue.cfg.nodeId,
        personId: venue.adminId,
        recordedAt: "2026-11-04T03:00:00.000Z",
      }),
    );
    const path = "drawer-closes?from=2026-11-03&to=2026-11-03";
    const before = await report(path);
    expect(before).toMatchObject({
      closes: [{ first: { counted: "8.00" }, finished: { bankWithdrawal: "8.00" } }],
    });
    await schedule("03:00");
    expect((await report(path)).closes).toEqual([]);
    expect((await report("drawer-closes?from=2026-11-04&to=2026-11-04")).closes).toEqual(
      before.closes,
    );
  });
});

describe("recorded facts refuse retrospective boundary changes", () => {
  it("refuses future issuance without rewriting any sale, filing, number or close", async () => {
    const early = await reserve("04:00");
    await billlessSale({
      ...venue,
      clock: {
        ...venue.clock,
        now: () => ({ ...venue.clock.now(), instant: new Date("2026-11-04T03:00:00.000Z") }),
      },
    });
    const before = await frozen();
    vi.setSystemTime(SAVE_BEFORE_NOV_4_CHANGEOVER);
    const response = await app.request("/management-api/venue-details/business-day-start", {
      method: "PUT",
      headers: { Cookie: await managerCookie(), "content-type": "application/json" },
      body: JSON.stringify({
        effectiveBusinessDay: "2026-11-04",
        dayCutover: "03:00",
        expectedClockRevision: 1,
      }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "venue.business_day_locked", params: { reason: "future_history" } },
    });
    expect(await diary("2026-11-03")).toEqual([{ id: early.id }]);
    expect(await frozen()).toEqual(before);
  });
});

it.each(["void", "tender", "payment", "refund", "notice"])(
  "refuses an isolated future %s anchor and preserves its rows",
  async (kind) => {
    let bill: string;
    if (kind === "void" || kind === "tender") bill = await placedIssuedBill(venue, "Small beer");
    else bill = await parked(venue, TORTE);
    if (kind === "refund") await contribute(venue, bill, "5.00");
    vi.setSystemTime(new Date("2026-11-04T02:00:00.000Z"));
    if (kind === "void") await voidInvoice(venue, bill);
    else if (kind === "tender")
      await inTx(async (tx) => {
        const [sale] = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(eq(sales.workingOrderId, bill));
        await settleSale(tx, {
          saleId: brandSaleId(sale!.id),
          tenders: [{ method: "cash", amount: "3.00", tipAmount: "0.00", settledAt: new Date() }],
        });
      });
    else if (kind === "notice")
      await inTx(async (tx) => {
        const line = (
          await tx.execute<{ id: string }>(
            sql`select id from working_order_lines where working_order_id = ${bill} limit 1`,
          )
        ).rows[0]!;
        const station = (
          await tx.execute<{ id: string }>(sql`select id from kitchen_stations limit 1`)
        ).rows[0]!;
        await recordKitchenNotices(
          tx,
          bill,
          [
            {
              workingOrderLineId: line.id,
              stationId: station.id,
              quantity: decimal("1"),
              wasStarted: false,
            },
          ],
          "recalled",
        );
      });
    else {
      const session = await inTx((tx) =>
        loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.operatorId, pin: "5555" }),
      );
      venue.cookie = venue.cookie.replace(
        /waitron_till_session=[^;]+/,
        `${SESSION_COOKIE}=${session.token}`,
      );
      if (kind === "payment") await contribute(venue, bill, "5.00");
      else {
        const payment = (
          await suite.db.execute<{ id: string }>(
            sql`select id from bill_payments where working_order_id = ${bill} limit 1`,
          )
        ).rows[0]!;
        const refund = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/working-orders/${bill}/payments/${payment.id}/refunds`,
          {
            submissionId: randomUUID(),
            appliedAmount: "2.00",
            tipAmount: "0.00",
            reason: "Clock fixture",
            override: { personId: venue.adminId, pin: "1234" },
          },
        );
        expect(refund.status).toBe(200);
      }
    }
    const before = await frozen();
    vi.setSystemTime(SAVE_BEFORE_NOV_4_CHANGEOVER);
    const response = await app.request("/management-api/venue-details/business-day-start", {
      method: "PUT",
      headers: { Cookie: await managerCookie(), "content-type": "application/json" },
      body: JSON.stringify({
        effectiveBusinessDay: "2026-11-04",
        dayCutover: "03:00",
        expectedClockRevision: 1,
      }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "venue.business_day_locked", params: { reason: "future_history" } },
    });
    expect(await frozen()).toEqual(before);
  },
);
