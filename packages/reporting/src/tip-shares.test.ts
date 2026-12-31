import { seedRefundableSale, seedTenderRefund } from "../test/tender-refund-fixtures.js";
import { expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  advancePlaces,
  billAdvances,
  billKeptTips,
  departments,
  CORE_MIGRATIONS,
  workingOrderLines,
  workingOrders,
  withTransaction,
} from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { centsToDecimal } from "@waitron/shared";
import {
  seedBillPayment,
  seedBillRefund,
  seedOpenOrder,
  seedSale,
  seedVenueWithSeries,
} from "../test/fixtures.js";
import { computeDailyClose } from "./daily-close.js";
import { tipMovements, dailyTipShares, servedValues } from "./tip-shares.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("shares the original tip and kept excess on their cash-up days, keeping the payment reference on return", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const { orderId } = await seedOpenOrder(db, venue, 1);
  const at = "2026-08-05T02:59:00.000Z";
  const billPaymentId = await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { method: "card", applied: "10.00", tip: "9.00", state: "received", at },
  );
  const keptBy = await seedPerson(db, { displayName: "Ana" });
  await db.insert(billKeptTips).values([
    { billPaymentId, keptBy, keptAt: at, amount: 500 },
    { billPaymentId, keptBy, keptAt: "2026-08-05T03:00:00.000Z", amount: 300 },
  ]);
  const refundId = await seedBillRefund(
    db,
    { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
    { applied: "0.00", tip: "1.00", state: "completed", at: "2026-08-06T10:00:00.000Z" },
  );
  await withTransaction(db, async (tx) => {
    for (const [businessDay, amounts, expected] of [
      ["2026-08-04", [100, 500], [400, 200]],
      ["2026-08-05", [300], [200, 100]],
      ["2026-08-06", [-100], [-67, -33]],
    ] as const) {
      const input = {
        businessDay,
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        cutoverChanges: [],
        nodeIds: [venue.nodeId],
      };
      const rows = await tipMovements(tx, input);
      expect(rows.map((r) => r.tip).sort((a, b) => a - b)).toEqual(amounts);
      for (const row of rows)
        expect(row).toMatchObject({
          paymentId: billPaymentId,
          orderId,
          refundId: row.tip < 0 ? refundId : null,
        });
      const shares = dailyTipShares(
        { method: "hours", personIds: ["Ana", "Marc"] },
        new Map([
          ["Ana", 480],
          ["Marc", 240],
        ]),
        new Map(),
        rows,
      );
      expect([...shares.values()]).toEqual(expected);
      expect(centsToDecimal([...shares.values()].reduce((sum, n) => sum + n, 0))).toBe(
        (await computeDailyClose(tx, input)).cash.tipTotal,
      );
    }
  });
});

const minutes = new Map([
  ["Ana", 480],
  ["Marc", 240],
  ["Cook", 480],
  ["Sofia", 0],
  ["Owner", 480],
]);
const personIds = ["Ana", "Cook", "Marc", "Sofia"];
const credits = new Map([
  [
    "shared",
    new Map([
      ["Ana", 1000],
      ["Marc", 3000],
      ["Owner", 5000],
    ]),
  ],
  ["unlisted", new Map([["Owner", 200]])],
  ["forgot", new Map([["Sofia", 100]])],
  ["free", new Map([["Ana", 0]])],
]);
const bill = (orderId: string, tip: number, taker: string | null = null) => ({
  orderId,
  tip,
  taker,
});
it("splits own tips by listed value even without hours, using the taker for a free bill", () => {
  const own = (order: string, taker: string | null = null) =>
    dailyTipShares({ method: "own", personIds }, minutes, credits, [bill(order, 600, taker)]);
  expect([...own("shared")]).toEqual([
    ["Ana", 150],
    ["Marc", 450],
  ]);
  expect([...own("forgot")]).toEqual([["Sofia", 600]]);
  expect([...own("free", "Cook")]).toEqual([["Cook", 600]]);
  expect([...own("unlisted", "Cook")]).toEqual([
    ["Ana", 400],
    ["Marc", 200],
  ]);
  expect([...own("guest")]).toEqual([
    ["Ana", 400],
    ["Marc", 200],
  ]);
});

it("pools before rounding and excludes unlisted and zero-minute people from both shared methods", () => {
  const bills = [bill("shared", 1), bill("unlisted", 1), bill("free", 1), bill("forgot", 3)];
  expect([...dailyTipShares({ method: "hours", personIds }, minutes, credits, bills)]).toEqual([
    ["Ana", 3],
    ["Cook", 2],
    ["Marc", 1],
  ]);
  expect([...dailyTipShares({ method: "equal", personIds }, minutes, credits, bills)]).toEqual([
    ["Ana", 2],
    ["Cook", 2],
    ["Marc", 2],
  ]);
  expect([
    ...dailyTipShares({ method: "equal", personIds }, minutes, credits, [bill("guest", 600)]),
  ]).toEqual([
    ["Ana", 200],
    ["Cook", 200],
    ["Marc", 200],
  ]);
});

it("leaves money unshared without a choice, counted time or eligible servers", () => {
  const bills = [bill("guest", 200)];
  expect([...dailyTipShares(null, minutes, credits, bills)]).toEqual([[null, 200]]);
  expect([...dailyTipShares({ method: "hours", personIds }, new Map(), credits, bills)]).toEqual([
    [null, 200],
  ]);
  expect([...dailyTipShares({ method: "own", personIds }, minutes, new Map(), bills)]).toEqual([
    [null, 200],
  ]);
});

it("counts a waiter on an untipped bill once, but not a waiter from another day", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const ana = await seedPerson(db, { displayName: "Ana" });
  const marc = await seedPerson(db, { displayName: "Marc" });
  for (const [number, creditedTo, day] of [
    [1, ana, "04"],
    [2, marc, "05"],
    [3, null, "04"],
  ] as const) {
    const { orderId } = await seedOpenOrder(db, venue, number);
    await db.insert(workingOrderLines).values(
      [1, 2].map((lineNo) => ({
        workingOrderId: orderId,
        lineNo,
        creditedTo,
        name: "Soup",
        descriptions: { "es-ES": "Soup" },
        quantity: 1000,
        unitPriceGross: 500,
        lineTotal: 500,
      })),
    );
    for (const method of ["cash", "card"] as const)
      await seedBillPayment(
        db,
        { workingOrderId: orderId, deviceId: venue.deviceId },
        {
          method,
          applied: "5.00",
          tip: number === 3 ? "1.00" : "0.00",
          state: "received",
          at: `2026-08-${day}T12:00:00.000Z`,
        },
      );
  }
  await withTransaction(db, async (tx) => {
    const input = {
      businessDay: "2026-08-04",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      cutoverChanges: [],
    };
    const values = await servedValues(tx, input, null);
    expect([...values.values()].map((v) => v.get(ana)).filter(Boolean)).toEqual([1000]);
    const rows = await tipMovements(tx, input);
    expect([
      ...dailyTipShares(
        { method: "own", personIds: [ana, marc] },
        new Map([
          [ana, 60],
          [marc, 60],
        ]),
        values,
        rows,
      ),
    ]).toEqual([[ana, 200]]);
  });
});

it.each([
  { paidBy: "cash", method: "other", bookedAt: "2026-08-05T12:00:00.000Z" },
  { paidBy: "the card reader", method: "card", bookedAt: "2026-08-03T12:00:00.000Z" },
] as const)(
  "charges the returned tip of a booking paid by $paidBy to the department that served the meal",
  async ({ method, bookedAt }) => {
    const { db } = suite;
    const venue = await seedVenueWithSeries(db);
    const { orderId } = await seedOpenOrder(db, venue, 1);
    const [bar, dining] = await db
      .insert(departments)
      .values([
        { name: "Bar", tradingName: "Bar" },
        { name: "Dining", tradingName: "Dining" },
      ])
      .returning();
    const at = "2026-08-05T12:00:00.000Z";
    const chargeId =
      method === "card"
        ? await seedBillPayment(
            db,
            {
              workingOrderId: (await seedOpenOrder(db, venue, 2)).orderId,
              deviceId: venue.deviceId,
            },
            { method, applied: "10.00", tip: "0.00", state: "received", at: bookedAt },
          )
        : undefined;
    const advance = await seedRefundableSale(db, venue, {
      method,
      applied: "10.00",
      tip: "0.00",
      at: bookedAt,
      invoiceNumber: 1,
      billPaymentId: chargeId,
      receipt: {
        receiptDepartmentId: bar!.id,
        receiptTradingName: "Bar",
        receiptPrintsTradingName: true,
      },
    });
    if (method === "other")
      await db.insert(advancePlaces).values({ advanceSaleId: advance.saleId, printerId: null });
    const billPaymentId = await seedBillPayment(
      db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "booking_advance", applied: "7.00", tip: "3.00", state: "received", at },
    );
    await db
      .insert(billAdvances)
      .values({ workingOrderId: orderId, advanceSaleId: advance.saleId, billPaymentId });
    const keptBy = await seedPerson(db, { displayName: "Ana" });
    await db.insert(billKeptTips).values({ billPaymentId, keptBy, keptAt: at, amount: 300 });
    await seedSale(db, venue, {
      invoiceNumber: 2,
      workingOrderId: orderId,
      issuedAt: at,
      total: "7.00",
      lines: [{ vatRate: "0.00", lineTotal: "7.00" }],
      receipt: {
        receiptDepartmentId: dining!.id,
        receiptTradingName: "Dining",
        receiptPrintsTradingName: true,
      },
    });
    const back = "2026-08-06T12:00:00.000Z";
    await seedTenderRefund(db, advance, {
      applied: "0.00",
      tip: "3.00",
      keptTip: "3.00",
      state: "completed",
      createdAt: back,
      at: back,
    });
    const rows = await withTransaction(db, (tx) =>
      tipMovements(
        tx,
        {
          businessDay: "2026-08-05",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          cutoverChanges: [],
        },
        "2026-08-06",
      ),
    );
    expect(rows.sort((a, b) => b.tip - a.tip)).toMatchObject([
      { departmentId: dining!.id, tip: 300, paidAt: at },
      { departmentId: dining!.id, tip: -300, paidAt: at },
    ]);
  },
);

it("traces a refund after invoicing to the bill payment before cutover", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const { orderId } = await seedOpenOrder(db, venue, 1);
  const paidAt = "2026-08-05T02:59:00.000Z";
  const payment = { method: "card", applied: "10.00", tip: "2.00" } as const;
  const billPaymentId = await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { ...payment, state: "received", at: paidAt },
  );
  const sale = await seedRefundableSale(db, venue, {
    ...payment,
    invoiceNumber: 1,
    billPaymentId,
    at: "2026-08-05T03:01:00.000Z",
  });
  const at = "2026-08-06T12:00:00.000Z";
  const refundId = await seedTenderRefund(db, sale, {
    at,
    createdAt: at,
    state: "completed",
    applied: "0.00",
    tip: "2.00",
  });
  const rows = await withTransaction(db, (tx) =>
    tipMovements(tx, {
      businessDay: "2026-08-06",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      cutoverChanges: [],
    }),
  );
  expect(rows).toMatchObject([{ tip: -200, refundId, orderId, paidAt }]);
});

it("counts a late card's tip, and its return, by the day its payment counts on once the box closes the bill", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const { orderId } = await seedOpenOrder(db, venue, 1);
  const askedAt = "2026-08-04T20:00:00.000Z";
  const received = "2026-08-05T10:00:00.000Z";
  await db
    .update(workingOrders)
    .set({ trustedOpenedAt: "2026-08-04T18:00:00.000Z" })
    .where(eq(workingOrders.id, orderId));
  const billPaymentId = await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { method: "card", applied: "10.00", tip: "2.00", state: "received", at: received, askedAt },
  );
  await seedBillRefund(
    db,
    { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
    { applied: "0.00", tip: "2.00", state: "completed", at: "2026-08-06T10:00:00.000Z" },
  );
  const tips = (businessDay: string) =>
    withTransaction(db, async (tx) =>
      (
        await tipMovements(tx, {
          businessDay,
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          cutoverChanges: [],
          nodeIds: [venue.nodeId],
        })
      ).map(({ tip, movedAt, paidAt }) => ({ tip, movedAt, paidAt })),
    );
  expect(await tips("2026-08-05")).toEqual([{ tip: 200, movedAt: received, paidAt: received }]);
  await seedSale(db, venue, {
    invoiceNumber: 1,
    source: "business_day_close",
    issuedAt: received,
    total: "40.00",
    lines: [{ vatRate: "10.00", lineTotal: "40.00" }],
    workingOrderId: orderId,
  });
  expect(await tips("2026-08-04")).toEqual([{ tip: 200, movedAt: askedAt, paidAt: askedAt }]);
  expect(await tips("2026-08-05")).toEqual([]);
  expect(await tips("2026-08-06")).toEqual([
    { tip: -200, movedAt: "2026-08-06T10:00:00.000Z", paidAt: askedAt },
  ]);
});

it("traces a tip given back after the box's invoice to the day its late card counts on", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const { orderId } = await seedOpenOrder(db, venue, 1);
  const askedAt = "2026-08-04T20:00:00.000Z";
  const at = "2026-08-05T10:00:00.000Z";
  await db.update(workingOrders).set({ trustedOpenedAt: "2026-08-04T18:00:00.000Z" });
  const card = { method: "card", applied: "10.00", tip: "5.00", at } as const;
  const billPaymentId = await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { ...card, state: "received", askedAt },
  );
  const closed = { ...card, invoiceNumber: 1, billPaymentId, closedOrderId: orderId };
  const sale = await seedRefundableSale(db, venue, closed);
  const back = "2026-08-06T10:00:00.000Z";
  const refund = { applied: "0.00", tip: "5.00", state: "completed" } as const;
  await seedTenderRefund(db, sale, { ...refund, createdAt: back, at: back });
  const input = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
  const rows = await withTransaction(db, (tx) =>
    tipMovements(tx, { ...input, businessDay: "2026-08-06" }),
  );
  expect(rows).toMatchObject([{ tip: -500, movedAt: back, paidAt: askedAt }]);
});
