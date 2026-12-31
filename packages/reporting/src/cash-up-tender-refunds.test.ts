import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  billKeptTips,
  billPayments,
  billReopenings,
  CORE_MIGRATIONS,
  tipUsedPrint,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedBillPayment,
  seedBillRefund,
  seedNodeAndSeries,
  seedOpenOrder,
  seedSale,
  settleOrder,
  seedVenueWithSeries,
  seedVenueDevice,
} from "../test/fixtures.js";
import type { SeededVenue } from "../test/fixtures.js";
import { seedRefundableSale, seedTenderRefund } from "../test/tender-refund-fixtures.js";
import { computeCashUp } from "./cash-up.js";
import type { DailyCloseInput } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
const DAY1 = "2026-08-04T10:00:00.000Z";
const DAY2 = "2026-08-05T10:00:00.000Z";
let venue: SeededVenue;
beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
});

function run(input: Partial<DailyCloseInput> = {}) {
  return withTransaction(
    suite.db,
    async (tx) =>
      (
        await computeCashUp(tx, {
          nodeIds: [venue.nodeId],
          businessDay: "2026-08-05",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          cutoverChanges: [],
          ...input,
        })
      ).cash,
  );
}

async function target(method: "cash" | "card" = "cash", invoiceNumber = 1) {
  return seedRefundableSale(suite.db, venue, {
    method,
    applied: "100.00",
    tip: "7.25",
    at: DAY1,
    invoiceNumber,
  });
}

describe("computeCashUp — settled-tender refunds", () => {
  it.each([
    ["cash", "cash"],
    ["card", "card"],
    ["card", "cash"],
    ["mixed", "card"],
    ["cash", "keep"],
    ["card", "keep"],
    ["mixed", "keep"],
  ] as const)(
    "counts held money once on receipt (%s) and records tomorrow’s choice (%s)",
    async (paid, payout) => {
      const { orderId } = await seedOpenOrder(suite.db, venue, 1);
      const ref = { workingOrderId: orderId, deviceId: venue.deviceId };
      const mixed = paid === "mixed";
      if (mixed)
        await seedBillPayment(suite.db, ref, {
          method: "cash",
          applied: "20.00",
          state: "received",
          at: DAY1,
        });
      const billPaymentId = await seedBillPayment(suite.db, ref, {
        method: paid === "cash" ? "cash" : "card",
        applied: mixed ? "40.00" : "60.00",
        state: "received",
        at: DAY1,
      });
      await suite.db
        .update(billPayments)
        .set({ applied: mixed ? 3000 : 5000, held: 1000 })
        .where(eq(billPayments.id, billPaymentId));
      await settleOrder(suite.db, orderId, DAY1);
      const yesterday = await run({ businessDay: "2026-08-04" });
      expect(yesterday).toMatchObject({
        tenderTotal: "60.00",
        tipTotal: "0.00",
        byOrigin: [{ cashTakings: mixed ? "20.00" : paid === "cash" ? "60.00" : "0.00" }],
      });
      if (mixed)
        expect(yesterday.byOrigin[0]!.byMethod).toContainEqual({
          method: "card",
          amount: "40.00",
          tip: "0.00",
        });
      if (payout === "keep") {
        const [payment] = await suite.db
          .update(billPayments)
          .set({ held: 0, tip: 1000 })
          .where(eq(billPayments.id, billPaymentId))
          .returning();
        await suite.db.insert(billKeptTips).values({
          billPaymentId,
          amount: 1000,
          keptAt: DAY2,
          keptBy: payment!.requestedBy!,
        });
        expect(await run()).toMatchObject({
          tenderTotal: "0.00",
          tipTotal: "10.00",
          byOrigin: [{ cashTakings: "0.00" }],
        });
      } else {
        await seedBillRefund(
          suite.db,
          { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
          { applied: "10.00", payout, state: "completed", at: DAY2 },
        );
        expect(await run()).toMatchObject({
          tenderTotal: "-10.00",
          tipTotal: "0.00",
          byOrigin: [
            {
              cashTakings: payout === "cash" ? "-10.00" : "0.00",
              byMethod: [{ method: payout, amount: "-10.00" }],
            },
          ],
        });
      }
      expect(await run({ businessDay: "2026-08-04" })).toEqual(yesterday);
    },
  );

  it("counts money given back outside Waitron on a line of its own, never as cash", async () => {
    const paid = await target("cash");
    for (const [payout, applied] of [
      ["cash", "3.00"],
      ["outside_waitron", "5.00"],
    ] as const)
      await seedTenderRefund(suite.db, paid, {
        applied,
        tip: "0.00",
        payout,
        state: "completed",
        createdAt: DAY2,
        at: DAY2,
      });
    expect(await run()).toMatchObject({
      tenderTotal: "-8.00",
      byOrigin: [
        {
          cashTakings: "-3.00",
          byMethod: [
            { method: "cash", amount: "-3.00", tip: "0.00" },
            { method: "outside_waitron", amount: "-5.00", tip: "0.00" },
          ],
        },
      ],
    });
  });

  it.each(["cash", "card"] as const)(
    "subtracts a %s return and its tip on completion day and the returning device",
    async (method) => {
      const paid = await target(method);
      const deviceId = await seedVenueDevice(suite.db);
      await seedTenderRefund(suite.db, paid, {
        applied: "100.00",
        tip: "7.25",
        state: "completed",
        createdAt: DAY1,
        at: DAY2,
        origin: { ...venue, deviceId },
      });
      expect(await run({ businessDay: "2026-08-04" })).toEqual({
        byOrigin: [
          {
            source: "device",
            deviceId: venue.deviceId,
            byMethod: [{ method, amount: "107.25", tip: "7.25" }],
            cashTakings: method === "cash" ? "107.25" : "0.00",
          },
        ],
        tenderTotal: "107.25",
        tipTotal: "7.25",
      });
      expect(await run()).toEqual({
        byOrigin: [
          {
            source: "device",
            deviceId,
            byMethod: [{ method, amount: "-107.25", tip: "-7.25" }],
            cashTakings: method === "cash" ? "-107.25" : "0.00",
          },
        ],
        tenderTotal: "-107.25",
        tipTotal: "-7.25",
      });
    },
  );

  it("counts a €45 cash payout once and identifies the €15 taken from card money", async () => {
    for (const [method, applied, invoice] of [
      ["cash", "30.00", 1],
      ["card", "15.00", 2],
    ] as const) {
      await seedTenderRefund(suite.db, await target(method, invoice), {
        applied,
        tip: "0.00",
        state: "completed",
        createdAt: DAY2,
        at: DAY2,
        payout: "cash",
      });
    }
    expect(await run()).toMatchObject({
      tenderTotal: "-45.00",
      cashGivenBackForCardPayments: "15.00",
      byOrigin: [{ cashTakings: "-45.00", byMethod: [{ method: "cash", amount: "-45.00" }] }],
    });
  });

  it("counts cash returned against a paid receipt's card on the refund day", async () => {
    const other = { ...venue, ...(await seedNodeAndSeries(suite.db)) };
    await seedTenderRefund(suite.db, await target("card"), {
      applied: "20.00",
      tip: "2.00",
      state: "completed",
      createdAt: DAY1,
      at: DAY2,
      payout: "cash",
      origin: other,
    });
    expect(await run({ businessDay: "2026-08-04", nodeIds: undefined })).not.toHaveProperty(
      "cashGivenBackForCardPayments",
    );
    expect(await run()).not.toHaveProperty("cashGivenBackForCardPayments");
    const refundBox = await run({ nodeIds: [other.nodeId] });
    expect(refundBox).toMatchObject({
      cashGivenBackForCardPayments: "22.00",
      byOrigin: [
        { cashTakings: "-22.00", byMethod: [{ method: "cash", amount: "-22.00", tip: "-2.00" }] },
      ],
    });
    expect(await run({ nodeIds: undefined })).toEqual(refundBox);
  });

  it("does not count pending or failed attempts beside a completed partial return", async () => {
    const paid = await target();
    for (const [state, applied, at] of [
      ["completed", "12.34", DAY2],
      ["failed", "23.45", DAY2],
      ["pending", "34.56", null],
    ] as const) {
      await seedTenderRefund(suite.db, paid, {
        applied,
        tip: "0.00",
        state,
        createdAt: DAY1,
        at,
      });
    }
    expect(await run()).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "-12.34", tip: "0.00" }],
          cashTakings: "-12.34",
        },
      ],
      tenderTotal: "-12.34",
      tipTotal: "0.00",
    });
  });

  it("uses the refund's recorded node even when the original sale belongs to another node", async () => {
    const paid = await target();
    const other = { ...venue, ...(await seedNodeAndSeries(suite.db)) };
    await seedTenderRefund(suite.db, paid, {
      applied: "20.00",
      tip: "0.00",
      state: "completed",
      createdAt: DAY1,
      at: DAY2,
      origin: other,
    });
    expect(await run()).toEqual({ byOrigin: [], tenderTotal: "0.00", tipTotal: "0.00" });
    expect(await run({ nodeIds: [other.nodeId] })).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "cash", amount: "-20.00", tip: "0.00" }],
          cashTakings: "-20.00",
        },
      ],
      tenderTotal: "-20.00",
      tipTotal: "0.00",
    });
    expect(await run({ nodeIds: undefined })).toEqual(await run({ nodeIds: [other.nodeId] }));
  });

  it("groups the refund's job source separately from its sale's device", async () => {
    await seedTenderRefund(suite.db, await target(), {
      applied: "3.45",
      tip: "0.00",
      state: "completed",
      createdAt: DAY1,
      at: DAY2,
      source: "demo_seed",
    });
    expect(await run()).toEqual({
      byOrigin: [
        {
          source: "demo_seed",
          deviceId: null,
          byMethod: [{ method: "cash", amount: "-3.45", tip: "0.00" }],
          cashTakings: "-3.45",
        },
      ],
      tenderTotal: "-3.45",
      tipTotal: "0.00",
    });
  });

  it("nets multiple partial returns and mixed methods without losing a zero cash line", async () => {
    const cash = await seedRefundableSale(suite.db, venue, {
      method: "cash",
      applied: "100.00",
      tip: "0.00",
      at: DAY2,
      invoiceNumber: 1,
    });
    const card = await target("card", 2);
    for (const applied of ["30.00", "70.00"]) {
      await seedTenderRefund(suite.db, cash, {
        applied,
        tip: "0.00",
        state: "completed",
        createdAt: DAY2,
        at: DAY2,
      });
    }
    await seedTenderRefund(suite.db, card, {
      applied: "4.00",
      tip: "0.00",
      state: "completed",
      createdAt: DAY1,
      at: DAY2,
    });
    expect(await run()).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [
            { method: "card", amount: "-4.00", tip: "0.00" },
            { method: "cash", amount: "0.00", tip: "0.00" },
          ],
          cashTakings: "0.00",
        },
      ],
      tenderTotal: "-4.00",
      tipTotal: "0.00",
    });
  });

  it("counts a bill-derived return once beside its earlier pre-invoice return", async () => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    const billPaymentId = await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "card", applied: "100.00", tip: "7.25", state: "received", at: DAY1 },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
      { applied: "20.00", tip: "0.00", state: "completed", at: DAY1 },
    );
    const paid = await seedRefundableSale(suite.db, venue, {
      method: "card",
      applied: "80.00",
      tip: "7.25",
      at: DAY1,
      invoiceNumber: 1,
      billPaymentId,
    });
    await seedTenderRefund(suite.db, paid, {
      applied: "80.00",
      tip: "7.25",
      state: "completed",
      createdAt: DAY1,
      at: DAY2,
    });
    expect((await run({ businessDay: "2026-08-04" })).tenderTotal).toBe("87.25");
    expect((await run()).tenderTotal).toBe("-87.25");
    expect((await run()).tipTotal).toBe("-7.25");
  });

  it("debits the drawer for a card payment returned in cash on the refund day", async () => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    const billPaymentId = await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "card", applied: "100.00", tip: "7.25", state: "received", at: DAY1 },
    );
    await seedBillRefund(
      suite.db,
      { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
      { payout: "cash", applied: "20.00", tip: "2.00", state: "completed", at: DAY2 },
    );
    expect(await run({ businessDay: "2026-08-04" })).toMatchObject({
      tenderTotal: "107.25",
      byOrigin: [{ byMethod: [{ method: "card", amount: "107.25", tip: "7.25" }] }],
    });
    expect(await run()).toMatchObject({
      tenderTotal: "-22.00",
      tipTotal: "-2.00",
      cashGivenBackForCardPayments: "22.00",
      byOrigin: [{ cashTakings: "-22.00", byMethod: [{ method: "cash", amount: "-22.00" }] }],
    });
  });

  it.each([
    [
      "summer cutover",
      "2026-08-05T02:59:59.999Z",
      "2026-08-05T03:00:00.000Z",
      "2026-08-04",
      "2026-08-05",
      "05:00",
    ],
    [
      "midnight",
      "2026-08-04T21:59:59.999Z",
      "2026-08-04T22:00:00.000Z",
      "2026-08-04",
      "2026-08-05",
      "00:00",
    ],
    [
      "spring-forward",
      "2026-03-29T02:59:59.999Z",
      "2026-03-29T03:00:00.000Z",
      "2026-03-28",
      "2026-03-29",
      "05:00",
    ],
    [
      "fall-back",
      "2026-10-25T03:59:59.999Z",
      "2026-10-25T04:00:00.000Z",
      "2026-10-24",
      "2026-10-25",
      "05:00",
    ],
  ])(
    "uses completedAt at the %s boundary with an exclusive end",
    async (_name, before, at, previous, next, dayCutover) => {
      const paid = await seedRefundableSale(suite.db, venue, {
        method: "cash",
        applied: "100.00",
        tip: "0.00",
        at: "2026-01-01T12:00:00.000Z",
        invoiceNumber: 1,
      });
      await seedTenderRefund(suite.db, paid, {
        applied: "1.23",
        tip: "0.00",
        state: "completed",
        createdAt: "2026-01-02T12:00:00.000Z",
        at: before,
      });
      await seedTenderRefund(suite.db, paid, {
        applied: "4.56",
        tip: "0.00",
        state: "completed",
        createdAt: "2026-01-02T12:00:00.000Z",
        at,
      });
      expect((await run({ businessDay: previous, dayCutover })).tenderTotal).toBe("-1.23");
      expect((await run({ businessDay: next, dayCutover })).tenderTotal).toBe("-4.56");
    },
  );
});

it.each(["cash", "card"] as const)(
  "dates a tip kept after closing again to Keep without moving %s takings",
  async (method) => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    const billPaymentId = await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method, applied: "30.00", state: "received", at: DAY1 },
    );
    const saleId = await seedSale(suite.db, venue, {
      workingOrderId: orderId,
      invoiceNumber: 1,
      issuedAt: DAY1,
      total: "30.00",
      lines: [{ vatRate: "0.00", lineTotal: "30.00" }],
    });
    await settleOrder(suite.db, orderId, DAY1);
    const [payment] = await suite.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.id, billPaymentId));
    const person = payment!.requestedBy!;
    await suite.db.insert(billReopenings).values({
      workingOrderId: orderId,
      reopenedBy: person,
      reopenedAt: DAY2,
      reopenedVersionId: saleId,
      statusBefore: "settled",
      settledAtBefore: DAY1,
    });
    await suite.db
      .update(billReopenings)
      .set({ closedAt: DAY2, closedBy: person, closedHow: "unchanged" })
      .where(eq(billReopenings.workingOrderId, orderId));
    await suite.db
      .update(billPayments)
      .set({ applied: 2050, tip: 950 })
      .where(eq(billPayments.id, billPaymentId));
    await suite.db
      .insert(billKeptTips)
      .values({ billPaymentId, keptAt: DAY2, keptBy: person, amount: 950 });
    expect(await run({ businessDay: "2026-08-04" })).toMatchObject({
      tenderTotal: "30.00",
      tipTotal: "0.00",
      byOrigin: [
        {
          cashTakings: method === "cash" ? "30.00" : "0.00",
          byMethod: [{ method, amount: "30.00", tip: "0.00" }],
        },
      ],
    });
    expect(await run()).toMatchObject({
      tenderTotal: "0.00",
      tipTotal: "9.50",
      byOrigin: [{ cashTakings: "0.00", byMethod: [{ method, amount: "0.00", tip: "9.50" }] }],
    });
  },
);

describe("computeCashUp — a tip used to pay the bill", () => {
  const fingerprint = tipUsedPrint();

  it.each(["bill", "receipt"])("shows no cash for a tip refunded on the %s", async (on) => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    const ref = { workingOrderId: orderId, deviceId: venue.deviceId };
    const paid = { method: "card", applied: "26.90", tip: "2.00", at: DAY1 } as const;
    const billPaymentId = await seedBillPayment(suite.db, ref, { ...paid, state: "received" });
    const back = { applied: "0.00", tip: "2.00", payout: "cash", state: "completed" } as const;
    if (on === "bill")
      await seedBillRefund(
        suite.db,
        { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
        { ...back, at: DAY2, fingerprint },
      );
    else {
      const sale = { ...paid, invoiceNumber: 1, billPaymentId };
      const receipt = await seedRefundableSale(suite.db, venue, sale);
      const when = { createdAt: DAY2, at: DAY2 };
      await seedTenderRefund(suite.db, receipt, { ...back, ...when, fingerprint });
    }
    const used = { method: "cash", applied: "2.00", state: "received", at: DAY2 } as const;
    await seedBillPayment(suite.db, ref, { ...used, fingerprint });
    expect(await run()).toEqual({
      byOrigin: [
        {
          source: "device",
          deviceId: venue.deviceId,
          byMethod: [{ method: "card", amount: "0.00", tip: "-2.00" }],
          cashTakings: "0.00",
        },
      ],
      tenderTotal: "0.00",
      tipTotal: "-2.00",
    });
  });

  it("takes mixed tip sources oldest first when keeping and paying out the rest", async () => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    const ref = { workingOrderId: orderId, deviceId: venue.deviceId };
    const back = { deviceId: venue.deviceId, nodeId: venue.nodeId };
    for (const method of ["card", "cash"] as const) {
      const billPaymentId = await seedBillPayment(suite.db, ref, {
        method,
        applied: "5.00",
        tip: "1.00",
        state: "received",
        at: DAY1,
      });
      await seedBillRefund(
        suite.db,
        { ...back, billPaymentId },
        { applied: "0.00", tip: "1.00", payout: "cash", state: "completed", at: DAY1, fingerprint },
      );
    }
    const billPaymentId = await seedBillPayment(suite.db, ref, {
      method: "cash",
      applied: "1.50",
      tip: "0.50",
      state: "received",
      at: DAY1,
      fingerprint,
    });
    const [payment] = await suite.db.select().from(billPayments);
    await suite.db
      .insert(billKeptTips)
      .values({ billPaymentId, keptBy: payment!.requestedBy!, keptAt: DAY2, amount: 50 });
    await seedBillRefund(
      suite.db,
      { ...back, billPaymentId },
      { applied: "1.50", state: "completed", at: new Date(Date.parse(DAY2) + 1000).toISOString() },
    );
    const report = await run();
    expect(report).toMatchObject({
      tenderTotal: "-1.50",
      tipTotal: "0.50",
      cashGivenBackForCardPayments: "0.50",
    });
    expect(report.byOrigin[0]!.byMethod).toEqual(
      expect.arrayContaining([
        { method: "cash", amount: "-1.50", tip: "0.00" },
        { method: "card", amount: "0.00", tip: "0.50" },
      ]),
    );
  });

  it("counts a tip kept afterwards on its payment, and real cash given back from it", async () => {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    const billPaymentId = await seedBillPayment(
      suite.db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "cash", applied: "1.50", tip: "0.50", state: "received", at: DAY1, fingerprint },
    );
    const [payment] = await suite.db.select().from(billPayments);
    await suite.db
      .insert(billKeptTips)
      .values({ billPaymentId, keptBy: payment!.requestedBy!, keptAt: DAY2, amount: 50 });
    await seedBillRefund(
      suite.db,
      { billPaymentId, deviceId: venue.deviceId, nodeId: venue.nodeId },
      { applied: "1.50", state: "completed", at: DAY2 },
    );
    expect((await run({ businessDay: "2026-08-04" })).byOrigin).toEqual([]);
    expect(await run()).toMatchObject({
      byOrigin: [{ byMethod: [{ method: "cash", amount: "-1.50", tip: "0.50" }] }],
      tipTotal: "0.50",
    });
  });
});
