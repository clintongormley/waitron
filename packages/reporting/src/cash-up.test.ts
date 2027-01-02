import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  advancePlaces,
  printers,
  billAdvances,
  billKeptTips,
  billPayments,
  CORE_MIGRATIONS,
  departments,
  invoiceSeries,
  tenders,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { decimal, seriesId as brandSeriesId, subtractDecimal } from "@waitron/shared";
import type { NodeId, SaleId, SeriesId } from "@waitron/shared";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedBillPayment,
  seedBillRefund,
  seedNodeAndSeries,
  seedOpenOrder,
  seedSale,
  seedTender,
  seedVenueDevice,
  seedVenueWithSeries,
  settleOrder,
} from "../test/fixtures.js";
import type { SeededVenue } from "../test/fixtures.js";
import { seedTenderRefund } from "../test/tender-refund-fixtures.js";
import { computeCashUp } from "./cash-up.js";
import type { CashUp, DailyCloseInput, TenderMethod } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
let venue: SeededVenue;
const DAY = "2026-08-04";
const settledNoon = new Date("2026-08-04T10:00:00Z").toISOString();

beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
});
function dayInput(overrides: Partial<DailyCloseInput>): DailyCloseInput {
  return {
    cutoverChanges: [],
    nodeIds: [venue.nodeId],
    businessDay: DAY,
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    ...overrides,
  };
}
function run(overrides: Partial<DailyCloseInput> = {}): Promise<CashUp> {
  return withTransaction(suite.db, async (tx) => {
    return (await computeCashUp(tx, dayInput(overrides))).cash;
  });
}
// Helper: a settled sale with tenders. Returns nothing; each test seeds its own.
async function saleWithTenders(
  inv: number,
  tenderRows: Array<{
    method: TenderMethod;
    amount: string;
    tipAmount?: string;
    settledAt: string;
  }>,
): Promise<void> {
  const saleId = await seedSale(suite.db, venue, {
    invoiceNumber: inv,
    issuedAt: settledNoon,
    total: "100.00",
    lines: [{ vatRate: "21.00", lineTotal: "82.64" }],
  });
  for (const t of tenderRows) await seedTender(suite.db, { saleId }, t);
}

/** A booking's payment of `amount`, its receipt the sale `saleId`, waiting on a settled bill of its own. */
async function seedBookingPayment(
  saleId: SaleId,
  method: "cash" | "outside_waitron",
  amount: string,
  tip = "0.00",
) {
  const { orderId } = await seedOpenOrder(suite.db, venue, ++bookingBills);
  const applied = subtractDecimal(decimal(amount), decimal(tip));
  const billPaymentId = await seedBillPayment(
    suite.db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { method, applied, tip, state: "received", at: settledNoon, bookingId: randomUUID() },
  );
  await settleOrder(suite.db, orderId, settledNoon);
  const tender = { method: method === "cash" ? "cash" : "other", amount } as const;
  await seedTender(suite.db, { saleId }, { ...tender, settledAt: settledNoon, billPaymentId });
  return billPaymentId;
}
let bookingBills = 100;

describe("computeCashUp", () => {
  it("reports booking cash and Outside Waitron separately from unrelated Other tenders on settlement day", async () => {
    const [bar] = await suite.db
      .insert(printers)
      .values({
        name: "Bar",
        transport: "network_tcp",
        host: "bar.test",
        hasCashDrawer: true,
      })
      .returning();
    for (const [invoiceNumber, printerId, amount] of [
      [1, bar!.id, "50.00"],
      [2, null, "20.00"],
    ] as const) {
      const advanceSaleId = await seedSale(suite.db, venue, {
        invoiceNumber,
        issuedAt: settledNoon,
        total: amount,
        lines: [{ vatRate: "0.00", lineTotal: amount }],
      });
      await seedBookingPayment(
        advanceSaleId,
        printerId === null ? "outside_waitron" : "cash",
        amount,
      );
      await suite.db.insert(advancePlaces).values({ advanceSaleId, printerId });
    }
    await saleWithTenders(3, [{ method: "other", amount: "100.00", settledAt: settledNoon }]);
    expect(await run()).toMatchObject({
      tenderTotal: "170.00",
      byOrigin: [
        {
          cashTakings: "50.00",
          byMethod: [
            { method: "cash", amount: "50.00" },
            { method: "other", amount: "100.00" },
            { method: "outside_waitron", amount: "20.00" },
          ],
        },
      ],
    });
    expect((await run({ businessDay: "2026-08-03" })).tenderTotal).toBe("0.00");
  });

  it("counts each payment for a full invoice on the day money moved", async () => {
    const [fullSeries] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId: venue.nodeId, code: "FF", purpose: "full" })
      .returning({ id: invoiceSeries.id });
    const bill = await seedOpenOrder(suite.db, venue, 1);
    const cashPayment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill.orderId, deviceId: venue.deviceId },
      { method: "cash", applied: "50.00", state: "received", at: "2026-08-04T10:00:00Z" },
    );
    const cardPayment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill.orderId, deviceId: venue.deviceId },
      { method: "card", applied: "70.00", state: "received", at: "2026-08-05T10:00:00Z" },
    );
    const invoice = await seedSale(
      suite.db,
      { ...venue, seriesId: brandSeriesId(fullSeries!.id) },
      {
        invoiceNumber: 1,
        issuedAt: "2026-08-05T10:00:00Z",
        total: "120.00",
        counterpartyTaxId: "B12345674",
        lines: [{ vatRate: "10.00", lineTotal: "109.09" }],
      },
    );
    await seedTender(
      suite.db,
      { saleId: invoice },
      {
        method: "cash",
        amount: "50.00",
        settledAt: "2026-08-04T10:00:00Z",
        billPaymentId: cashPayment,
      },
    );
    await seedTender(
      suite.db,
      { saleId: invoice },
      {
        method: "card",
        amount: "70.00",
        settledAt: "2026-08-05T10:00:00Z",
        billPaymentId: cardPayment,
      },
    );

    expect(await run({ businessDay: "2026-08-04" })).toMatchObject({
      byOrigin: [{ byMethod: [{ method: "cash", amount: "50.00" }] }],
      tenderTotal: "50.00",
    });
    expect(await run({ businessDay: "2026-08-05" })).toMatchObject({
      byOrigin: [{ byMethod: [{ method: "card", amount: "70.00" }] }],
      tenderTotal: "70.00",
    });
  });

  it("cashTakings counts only cash-method amounts, incl. cash tips", async () => {
    await saleWithTenders(1, [
      { method: "cash", amount: "50.00", tipAmount: "5.00", settledAt: settledNoon },
      { method: "card", amount: "70.00", tipAmount: "0.00", settledAt: settledNoon },
    ]);
    const cash = await run();
    expect(cash.byOrigin).toHaveLength(1);
    expect(cash.byOrigin[0]!.cashTakings).toBe("50.00");
    expect(cash.byOrigin[0]!.byMethod).toEqual([
      { method: "card", amount: "70.00", tip: "0.00" },
      { method: "cash", amount: "50.00", tip: "5.00" },
    ]);
    expect(cash).toMatchObject({ tenderTotal: "120.00", tipTotal: "5.00" });
  });

  it("breaks down by device", async () => {
    const device2 = await seedVenueDevice(suite.db);
    await saleWithTenders(1, [{ method: "cash", amount: "30.00", settledAt: settledNoon }]);
    const s2 = await seedSale(
      suite.db,
      { ...venue, deviceId: device2 },
      {
        invoiceNumber: 2,
        issuedAt: settledNoon,
        total: "40.00",
        lines: [{ vatRate: "10.00", lineTotal: "36.36" }],
      },
    );
    await seedTender(
      suite.db,
      { saleId: s2 },
      { method: "card", amount: "40.00", settledAt: settledNoon },
    );
    const cash = await run();
    expect(cash.byOrigin.map((t) => t.deviceId).sort()).toEqual([venue.deviceId, device2].sort());
    expect(cash).toMatchObject({ tenderTotal: "70.00", tipTotal: "0.00" });
  });

  it("counts cash per device: sales on two devices and a bill payment on the first", async () => {
    const deviceB = await seedVenueDevice(suite.db);
    await saleWithTenders(1, [{ method: "cash", amount: "30.00", settledAt: settledNoon }]);
    const onB = await seedSale(
      suite.db,
      { ...venue, deviceId: deviceB },
      {
        invoiceNumber: 2,
        issuedAt: settledNoon,
        total: "40.00",
        lines: [{ vatRate: "10.00", lineTotal: "36.36" }],
      },
    );
    await seedTender(
      suite.db,
      { saleId: onB },
      { method: "cash", amount: "40.00", settledAt: settledNoon },
    );
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "cash", applied: "12.00", state: "received", at: settledNoon },
    );

    const cash = await run();

    expect(cash).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "42.00", tip: "0.00" }],
          cashTakings: "42.00",
        },
        {
          source: "device",
          deviceId: deviceB,
          byMethod: [{ method: "cash", amount: "40.00", tip: "0.00" }],
          cashTakings: "40.00",
        },
      ].sort((a, b) => Number(a.deviceId > b.deviceId) - Number(a.deviceId < b.deviceId)),
      tenderTotal: "82.00",
      tipTotal: "0.00",
    });
  });

  it("gives a Demo seed sale a row of its own with no device, counted in the totals", async () => {
    await saleWithTenders(1, [{ method: "cash", amount: "30.00", settledAt: settledNoon }]);
    const sample = await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: settledNoon,
      total: "15.00",
      lines: [{ vatRate: "10.00", lineTotal: "13.64" }],
      source: "demo_seed",
    });
    await seedTender(
      suite.db,
      { saleId: sample },
      { method: "cash", amount: "15.00", settledAt: settledNoon },
    );

    const cash = await run();

    expect(cash.byOrigin).toEqual([
      {
        source: "demo_seed",
        deviceId: null,
        byMethod: [{ method: "cash", amount: "15.00", tip: "0.00" }],
        cashTakings: "15.00",
      },
      {
        source: "device",
        deviceId: venue.deviceId,
        byMethod: [{ method: "cash", amount: "30.00", tip: "0.00" }],
        cashTakings: "30.00",
      },
    ]);
    expect(cash).toMatchObject({ tenderTotal: "45.00", tipTotal: "0.00" });
  });

  it("buckets by settlement day + cutover: a 01:30-local tender belongs to the prior day", async () => {
    await saleWithTenders(1, [
      {
        method: "cash",
        amount: "10.00",
        settledAt: new Date("2026-08-03T23:30:00Z").toISOString(),
      },
    ]);
    expect((await run({ businessDay: "2026-08-04" })).byOrigin).toEqual([]);
    expect((await run({ businessDay: "2026-08-03" })).byOrigin).toHaveLength(1);
  });

  it("returns zeros for an empty day", async () => {
    expect(await run()).toEqual({ byOrigin: [], tenderTotal: "0.00", tipTotal: "0.00" });
  });

  it("reads the money columns as counts of whole cents, summed then converted once", async () => {
    // Written as INTEGERS, past `seedTender`'s conversion, so this pins what the column holds.
    // 12345 + 5 = 12350 cents is 123.50, and 250 + 0 = 250 cents is 2.50; a query that read the
    // column as euros would report "12350.00" and "250.00". Through the table definition because
    // `tenders.id` comes from a JavaScript `$defaultFn` that a raw INSERT never reaches.
    const saleId = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: settledNoon,
      total: "123.50",
      lines: [{ vatRate: "21.00", lineTotal: "102.07" }],
    });
    await suite.db.insert(tenders).values([
      { saleId, method: "cash", amount: 12345, tipAmount: 250, settledAt: settledNoon },
      { saleId, method: "cash", amount: 5, tipAmount: 0, settledAt: settledNoon },
    ]);
    const cash = await run();
    expect(cash.byOrigin[0]!.byMethod).toEqual([{ method: "cash", amount: "123.50", tip: "2.50" }]);
    expect(cash.byOrigin[0]!.cashTakings).toBe("123.50");
    expect(cash).toMatchObject({ tenderTotal: "123.50", tipTotal: "2.50" });
  });

  it("excludes another node's tenders", async () => {
    const other = await seedVenueWithSeries(suite.db);
    const s = await seedSale(suite.db, other, {
      invoiceNumber: 1,
      issuedAt: settledNoon,
      total: "10.00",
      lines: [{ vatRate: "21.00", lineTotal: "8.26" }],
    });
    await seedTender(
      suite.db,
      { saleId: s },
      { method: "cash", amount: "10.00", settledAt: settledNoon },
    );
    expect((await run()).byOrigin).toEqual([]);
  });

  it("a report for two boxes counts both boxes' sales", async () => {
    const nodeB = await seedNodeAndSeries(suite.db);
    const nodeC = await seedNodeAndSeries(suite.db, "C");
    const amounts: Array<[{ nodeId: NodeId; seriesId: SeriesId }, string]> = [
      [venue, "10.00"],
      [nodeB, "20.00"],
      [nodeC, "40.00"],
    ];
    for (const [box, amount] of amounts) {
      const saleId = await seedSale(
        suite.db,
        { ...venue, nodeId: box.nodeId, seriesId: box.seriesId },
        {
          invoiceNumber: 1,
          issuedAt: settledNoon,
          total: amount,
          lines: [{ vatRate: "21.00", lineTotal: amount }],
        },
      );
      await seedTender(suite.db, { saleId }, { method: "cash", amount, settledAt: settledNoon });
    }
    // Boxes A and B: 10.00 + 20.00; box C's 40.00 is outside the list.
    expect((await run({ nodeIds: [venue.nodeId, nodeB.nodeId] })).tenderTotal).toBe("30.00");
  });

  it("an empty box list is refused", async () => {
    await expect(run({ nodeIds: [] })).rejects.toThrow("reporting: empty box list");
  });
});

// Money taken against a bill before its invoice (bill payments design §9a): counted on the day and
// device it moved, never again when the invoice's tenders are written.
describe("computeCashUp — bill payments and their refunds", () => {
  const day1Noon = "2026-08-04T10:00:00.000Z";
  const day2Noon = "2026-08-05T10:00:00.000Z";
  let orderNo = 0;

  async function openBill(on: SeededVenue = venue): Promise<string> {
    orderNo += 1;
    return (await seedOpenOrder(suite.db, on, orderNo)).orderId;
  }

  it("counts each Keep on its own day without moving the card charge or its original tip", async () => {
    const billPaymentId = await seedBillPayment(
      suite.db,
      { workingOrderId: await openBill(), deviceId: venue.deviceId },
      { method: "card", applied: "10.00", tip: "9.00", state: "received", at: day1Noon },
    );
    const ana = await seedPerson(suite.db, { displayName: "Ana" });
    const ben = await seedPerson(suite.db, { displayName: "Ben" });
    await suite.db.insert(billKeptTips).values([
      { billPaymentId, keptBy: ana, keptAt: day1Noon, amount: 500 },
      { billPaymentId, keptBy: ben, keptAt: day2Noon, amount: 300 },
    ]);
    expect(await run()).toMatchObject({ tenderTotal: "19.00", tipTotal: "6.00" });
    expect(await run({ businessDay: "2026-08-05" })).toMatchObject({
      tenderTotal: "0.00",
      tipTotal: "3.00",
    });
  });

  it("counts a received payment on its own device and day as applied plus tip, never the change", async () => {
    const deviceB = await seedVenueDevice(suite.db);
    const bill = await openBill();
    // €60.00 handed over for €50.00 applied and a €5.00 tip: €5.00 change went back to the payer.
    await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      {
        method: "cash",
        applied: "50.00",
        tip: "5.00",
        tendered: "60.00",
        state: "received",
        at: day1Noon,
      },
    );
    await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: deviceB },
      { method: "card", applied: "30.00", state: "received", at: day1Noon },
    );

    const cash = await run();

    expect(cash).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "55.00", tip: "5.00" }],
          cashTakings: "55.00",
        },
        {
          source: "device",
          deviceId: deviceB,
          byMethod: [{ method: "card", amount: "30.00", tip: "0.00" }],
          cashTakings: "0.00",
        },
      ].sort((a, b) => Number(a.deviceId > b.deviceId) - Number(a.deviceId < b.deviceId)),
      tenderTotal: "85.00",
      tipTotal: "5.00",
    });
  });

  it("counts the invoice's tenders from bill payments on no day, and a walk-up sale's tender once", async () => {
    // Bill payments design §8 tests 24 and 26: €50.00 cash on device A on day 1 and €70.00 card on
    // device B on day 2 against one €120.00 bill; the invoice is issued on day 2 on device B, with
    // one tender per payment settled when its money moved. A walk-up cash sale on device B on day 2
    // sits beside it.
    const deviceB = await seedVenueDevice(suite.db);
    const bill = await openBill();
    const cashPayment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "cash", applied: "50.00", state: "received", at: day1Noon },
    );
    const cardPayment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: deviceB },
      { method: "card", applied: "70.00", state: "received", at: day2Noon },
    );
    const invoice = await seedSale(
      suite.db,
      { ...venue, deviceId: deviceB },
      {
        invoiceNumber: 1,
        issuedAt: day2Noon,
        total: "120.00",
        lines: [{ vatRate: "10.00", lineTotal: "109.09" }],
      },
    );
    await seedTender(
      suite.db,
      { saleId: invoice },
      { method: "cash", amount: "50.00", settledAt: day1Noon, billPaymentId: cashPayment },
    );
    await seedTender(
      suite.db,
      { saleId: invoice },
      { method: "card", amount: "70.00", settledAt: day2Noon, billPaymentId: cardPayment },
    );
    const walkUp = await seedSale(
      suite.db,
      { ...venue, deviceId: deviceB },
      {
        invoiceNumber: 2,
        issuedAt: day2Noon,
        total: "8.00",
        lines: [{ vatRate: "10.00", lineTotal: "7.27" }],
      },
    );
    await seedTender(
      suite.db,
      { saleId: walkUp },
      { method: "cash", amount: "8.00", settledAt: day2Noon },
    );

    // A double count would put day 1's €50.00 on the SALE's device, B, so the whole day is asserted.
    expect(await run({ businessDay: "2026-08-04" })).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "50.00", tip: "0.00" }],
          cashTakings: "50.00",
        },
      ],
      tenderTotal: "50.00",
      tipTotal: "0.00",
    });
    expect(await run({ businessDay: "2026-08-05" })).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: deviceB,
          byMethod: [
            { method: "card", amount: "70.00", tip: "0.00" },
            { method: "cash", amount: "8.00", tip: "0.00" },
          ],
          cashTakings: "8.00",
        },
      ],
      tenderTotal: "78.00",
      tipTotal: "0.00",
    });
  });

  it("subtracts a completed refund on its own device and day, under its payment's method", async () => {
    // Bill payments design §8 test 25, and a whole card payment given back with its tip.
    const deviceB = await seedVenueDevice(suite.db);
    const bill = await openBill();
    const cashPayment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "cash", applied: "50.00", state: "received", at: day1Noon },
    );
    const cardPayment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "card", applied: "30.00", tip: "3.00", state: "received", at: day1Noon },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId: cashPayment, deviceId: deviceB, nodeId: venue.nodeId },
      { applied: "20.00", state: "completed", at: day2Noon },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId: cardPayment, deviceId: deviceB, nodeId: venue.nodeId },
      { applied: "30.00", tip: "3.00", state: "completed", at: day2Noon },
    );

    expect(await run({ businessDay: "2026-08-04" })).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [
            { method: "card", amount: "33.00", tip: "3.00" },
            { method: "cash", amount: "50.00", tip: "0.00" },
          ],
          cashTakings: "50.00",
        },
      ],
      tenderTotal: "83.00",
      tipTotal: "3.00",
    });
    expect(await run({ businessDay: "2026-08-05" })).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: deviceB,
          byMethod: [
            { method: "card", amount: "-33.00", tip: "-3.00" },
            { method: "cash", amount: "-20.00", tip: "0.00" },
          ],
          cashTakings: "-20.00",
        },
      ],
      tenderTotal: "-53.00",
      tipTotal: "-3.00",
    });
  });

  it("keeps a device's cash line when what it took and gave back nets to zero", async () => {
    // Bill payments design §8 test 27: the line is how the close knows the drawer moved.
    const bill = await openBill();
    const payment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "cash", applied: "50.00", state: "received", at: day1Noon },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId: payment, deviceId: venue.deviceId, nodeId: venue.nodeId },
      { applied: "50.00", state: "completed", at: day1Noon },
    );

    expect(await run()).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "0.00", tip: "0.00" }],
          cashTakings: "0.00",
        },
      ],
      tenderTotal: "0.00",
      tipTotal: "0.00",
    });
  });

  it("counts no payment or refund whose money has not moved", async () => {
    const bill = await openBill();
    await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "card", applied: "10.00", state: "pending" },
    );
    await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "card", applied: "11.00", state: "failed", at: day1Noon },
    );
    // Accepted, then declined by the card network: it keeps its `received_at`, but no money came.
    await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "card", applied: "12.00", state: "declined", at: day1Noon },
    );
    const received = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "card", applied: "40.00", state: "received", at: day1Noon },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId: received, deviceId: venue.deviceId, nodeId: venue.nodeId },
      { applied: "5.00", state: "pending" },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId: received, deviceId: venue.deviceId, nodeId: venue.nodeId },
      { applied: "6.00", state: "failed", at: day1Noon },
    );

    expect((await run()).byOrigin).toEqual([
      {
        source: "device",
        deviceId: venue.deviceId,
        byMethod: [{ method: "card", amount: "40.00", tip: "0.00" }],
        cashTakings: "0.00",
      },
    ]);
  });

  it("counts a booking's payment once, on the day it came, when it moves to its guests' bill", async () => {
    const bill = await openBill();
    await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: venue.deviceId },
      { method: "cash", applied: "600.00", state: "received", at: day1Noon },
    );
    const advanceSaleId = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: settledNoon,
      total: "1000.00",
      lines: [{ vatRate: "0.00", lineTotal: "1000.00" }],
    });
    const billPaymentId = await seedBookingPayment(advanceSaleId, "cash", "1000.00");
    const before = await run();
    const nextDay = { businessDay: "2026-08-05" };
    const createdAt = "2026-08-05T10:00:00.000Z";
    await suite.db
      .insert(billAdvances)
      .values({ workingOrderId: bill, advanceSaleId, billPaymentId, createdAt });
    await suite.db
      .update(billPayments)
      .set({ workingOrderId: bill })
      .where(eq(billPayments.id, billPaymentId));

    expect(await run()).toEqual(before);
    expect(before.tenderTotal).toBe("1600.00");
    expect((await run(nextDay)).tenderTotal).toBe("0.00");
  });

  it("counts a booking's payment in its receipt's department, and a tip kept from it in no department as its guests' bill", async () => {
    const [bar] = await suite.db
      .insert(departments)
      .values({ name: "Bar", tradingName: "Bar" })
      .returning();
    const advanceSaleId = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: settledNoon,
      total: "40.00",
      lines: [{ vatRate: "0.00", lineTotal: "40.00" }],
      receipt: {
        receiptDepartmentId: bar!.id,
        receiptTradingName: "Bar",
        receiptPrintsTradingName: false,
      },
    });
    const billPaymentId = await seedBookingPayment(advanceSaleId, "cash", "40.00", "3.00");
    const { orderId: bill } = await seedOpenOrder(suite.db, venue, 1);
    const keptBy = await seedPerson(suite.db, { displayName: "Ana" });
    await suite.db
      .insert(billKeptTips)
      .values({ billPaymentId, keptBy, keptAt: day2Noon, amount: 300 });
    const takings = (businessDay: string) =>
      withTransaction(suite.db, async (tx) => {
        const { departmentTakings } = await computeCashUp(tx, dayInput({ businessDay }));
        return departmentTakings.map((row) => [row.departmentName, row.byMethod]);
      });
    const firstDay = [["Bar", [{ method: "cash", amount: "40.00", tip: "0.00" }]]];
    expect(await takings("2026-08-04")).toEqual(firstDay);

    await suite.db
      .insert(billAdvances)
      .values({ workingOrderId: bill, advanceSaleId, billPaymentId, createdAt: day2Noon });
    await suite.db
      .update(billPayments)
      .set({ workingOrderId: bill })
      .where(eq(billPayments.id, billPaymentId));
    expect(await takings("2026-08-04")).toEqual(firstDay);
    expect(await takings("2026-08-05")).toEqual([
      [null, [{ method: "cash", amount: "0.00", tip: "3.00" }]],
    ]);

    const [tender] = await suite.db
      .select()
      .from(tenders)
      .where(eq(tenders.billPaymentId, billPaymentId));
    const refunded = { applied: "0.00", tip: "1.00", keptTip: "1.00", state: "completed" } as const;
    await seedTenderRefund(
      suite.db,
      { saleId: advanceSaleId, tenderId: tender!.id, method: "cash", venue },
      { ...refunded, createdAt: day2Noon, at: day2Noon },
    );
    expect(await takings("2026-08-05")).toEqual([
      [null, [{ method: "cash", amount: "-1.00", tip: "2.00" }]],
    ]);
  });

  it("scopes a payment and its refund to a node through their bill", async () => {
    const other = await seedVenueWithSeries(suite.db);
    const bill = await openBill(other);
    const payment = await seedBillPayment(
      suite.db,
      { workingOrderId: bill, deviceId: other.deviceId },
      { method: "cash", applied: "25.00", state: "received", at: day1Noon },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId: payment, deviceId: other.deviceId, nodeId: venue.nodeId },
      { applied: "5.00", state: "completed", at: day1Noon },
    );

    expect((await run()).byOrigin).toEqual([]);
    expect((await run({ nodeIds: [other.nodeId] })).tenderTotal).toBe("20.00");
    expect((await run({ nodeIds: undefined })).byOrigin).toEqual([
      {
        source: "device",
        deviceId: other.deviceId,
        byMethod: [{ method: "cash", amount: "20.00", tip: "0.00" }],
        cashTakings: "20.00",
      },
    ]);
  });
});

describe("a card asked for one day and received the next", () => {
  const asked = "2026-08-04T20:00:00.000Z";
  const received = "2026-08-05T10:00:00.000Z";

  async function lateCard(openedAt = "2026-08-04T18:00:00.000Z") {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    await suite.db
      .update(workingOrders)
      .set({ trustedOpenedAt: openedAt })
      .where(eq(workingOrders.id, orderId));
    const id = await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "card", applied: "10.00", state: "received", at: received, askedAt: asked },
    );
    return { orderId, id };
  }
  const closedByTheBox = (workingOrderId: string, issuedAt: string) =>
    seedSale(suite.db, venue, {
      invoiceNumber: 1,
      source: "business_day_close",
      issuedAt,
      total: "40.00",
      lines: [{ vatRate: "10.00", lineTotal: "40.00" }],
      workingOrderId,
    });
  const days = async () => [
    (await run()).tenderTotal,
    (await run({ businessDay: "2026-08-05" })).tenderTotal,
  ];

  it("counts on the day it was received", async () => {
    await lateCard();
    expect(await days()).toEqual(["0.00", "10.00"]);
  });

  it("counts on the day it was asked for once the box closes its bill", async () => {
    const { orderId } = await lateCard();
    await closedByTheBox(orderId, received);
    expect(await days()).toEqual(["10.00", "0.00"]);
  });

  it("counts on the day it was received when the box had closed its bill before", async () => {
    const { orderId } = await lateCard();
    await closedByTheBox(orderId, "2026-08-05T03:01:00.000Z");
    expect(await days()).toEqual(["0.00", "10.00"]);
  });

  it("counts on the day it was received when the box closes a bill opened after it was asked for", async () => {
    const { orderId } = await lateCard("2026-08-05T09:00:00.000Z");
    await closedByTheBox(orderId, "2026-08-06T03:01:00.000Z");
    expect(await days()).toEqual(["0.00", "10.00"]);
  });

  it("counts on the day it was asked for on a copy of a copy of the bill the box closed", async () => {
    const { orderId, id } = await lateCard();
    await closedByTheBox(orderId, received);
    const change = (id: string, set: Partial<typeof workingOrders.$inferInsert>) =>
      suite.db.update(workingOrders).set(set).where(eq(workingOrders.id, id));
    let from = orderId;
    for (const number of [2, 3]) {
      const { orderId: copy } = await seedOpenOrder(suite.db, venue, number);
      await change(from, { status: "placed" });
      await change(copy, { reopenedFrom: from });
      await change(from, { status: "abandoned" });
      await suite.db
        .update(billPayments)
        .set({ workingOrderId: copy })
        .where(eq(billPayments.id, id));
      from = copy;
    }
    expect(await days()).toEqual(["10.00", "0.00"]);
  });

  it("counts on the day it was received when it has its own receipt", async () => {
    const { orderId, id } = await lateCard();
    await closedByTheBox(orderId, received);
    const advanceSaleId = await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: received,
      total: "10.00",
      lines: [{ vatRate: "10.00", lineTotal: "10.00" }],
    });
    await suite.db
      .insert(billAdvances)
      .values({ workingOrderId: orderId, advanceSaleId, billPaymentId: id });
    expect(await days()).toEqual(["0.00", "10.00"]);
  });
});
