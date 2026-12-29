import { describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { decimal, deviceOrigin } from "@waitron/shared";
import {
  PAYMENTS_MIGRATIONS,
  CheckoutAmountMismatch,
  captureAttempting,
  insertAttempting,
  insertCapturedPayment,
  insertInitiated,
  insertFailedPayment,
  recordRefund,
  reconciliationRuns,
} from "@waitron/payments";
import { seedWorkingOrder, seedBillPayment, freshNif } from "@waitron/payments/test/seed.js";
import { captureAlerts, heldAlerts } from "@waitron/payments/test/capture-alerts.js";
import { SumUpReconciler } from "./reconciler.js";
import { FakeSumUp } from "./testing/fake-sumup.js";
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });
const period = { from: new Date("2026-07-01T00:00:00Z"), to: new Date("2026-07-02T00:00:00Z") };
const now = new Date("2026-07-25T00:00:00Z");

async function failedPayment(paymentRef: string, at = "2026-07-01T12:00:00.000Z") {
  const seeded = await seedWorkingOrder(suite.db, freshNif());
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at));
  try {
    await withTransaction(suite.db, (tx) =>
      insertFailedPayment(tx, {
        provider: "sumup",
        paymentRef,
        amount: decimal("10.00"),
        origin: deviceOrigin(seeded.deviceId),
        nodeId: seeded.nodeId,
        workingOrderId: seeded.workingOrderId,
      }),
    );
  } finally {
    vi.useRealTimers();
  }
  return seeded;
}

describe("SumUp audit", () => {
  it("persists the failed-payment hint without changing the payment and resolves credentials anew each sweep", async () => {
    const seeded = await failedPayment("lost");
    const client = new FakeSumUp();
    vi.spyOn(client, "findTransaction").mockResolvedValue({
      id: "charge",
      status: "SUCCESSFUL",
      amount: decimal("10.00"),
      currency: "EUR",
      timestamp: "2026-07-01T12:00:00Z",
      foreignTransactionId: "lost",
    });
    const resolveClient = vi
      .fn()
      .mockResolvedValueOnce(client)
      .mockResolvedValueOnce(new FakeSumUp());
    const reconciler = new SumUpReconciler({
      db: suite.db,
      resolveClient,
      incidents: captureAlerts.raise,
      heldAlerts,
    });
    const before = await suite.db.execute(sql`select * from payments`);
    const result = await reconciler.reconcile(period, now);
    expect(result.missingLocal).toEqual([
      {
        paymentRef: null,
        references: ["charge"],
        localState: null,
        localAmount: null,
        settledAmount: "10.00",
        workingOrderId: seeded.workingOrderId,
      },
    ]);
    expect(result.incidentsRaised).toBe(1);
    expect(result.unlinkedCharges).toBe(0);
    expect(result.remediated).toBe(0);
    expect(await suite.db.execute(sql`select * from payments`)).toEqual(before);
    expect(
      (await suite.db.execute<{ code: string }>(sql`select code from incidents`)).rows,
    ).toEqual([{ code: "payment.reconcile_missing_local" }]);
    expect((await reconciler.reconcile(period, now)).missingLocal).toEqual([]);
    expect(resolveClient).toHaveBeenCalledTimes(2);
  });

  it.each([
    { status: null, timestamp: "2026-07-01T12:00:00Z", unsettled: ["capture"] },
    { status: "CANCELLED", timestamp: "2026-07-01T12:00:00Z", unsettled: ["capture"] },
    { status: "PENDING", timestamp: "2026-07-01T12:00:00Z", unsettled: ["capture"] },
    { status: "FAILED", timestamp: "2026-07-01T12:00:00Z", unsettled: ["capture"] },
    { status: "SUCCESSFUL", timestamp: "2026-06-30T12:00:00Z", unsettled: [] },
    { status: "REFUNDED", timestamp: "2026-06-30T12:00:00Z", unsettled: [] },
  ])(
    "audits $status capture on the normal next-day run, including cross-day recovery",
    async ({ status, timestamp, unsettled }) => {
      const seeded = await seedWorkingOrder(suite.db, freshNif());
      await withTransaction(suite.db, (tx) =>
        insertCapturedPayment(tx, {
          provider: "sumup",
          paymentRef: "capture",
          externalRef: "charge",
          amount: decimal("10.00"),
          origin: deviceOrigin(seeded.deviceId),
          nodeId: seeded.nodeId,
          workingOrderId: seeded.workingOrderId,
          settledAt: new Date("2026-07-01T12:00:00Z"),
        }),
      );
      const client = new FakeSumUp();
      const lookup = vi.spyOn(client, "findTransaction").mockResolvedValue(
        status === null
          ? null
          : {
              id: "charge",
              amount: decimal("10.00"),
              status,
              currency: "EUR",
              timestamp,
            },
      );
      const result = await new SumUpReconciler({
        db: suite.db,
        resolveClient: async () => client,
        incidents: captureAlerts.raise,
        heldAlerts,
      }).reconcile(period, new Date("2026-07-02T00:05:00Z"));
      expect(result.unsettled.map((row) => row.paymentRef)).toEqual(unsettled);
      expect(result.missingLocal).toEqual([]);
      expect(result.chargeAudit?.matches).toEqual(
        status === "SUCCESSFUL" || status === "REFUNDED"
          ? [{ paymentRef: "capture", providerRefunded: status === "REFUNDED" }]
          : [],
      );
      expect(lookup.mock.calls).toEqual([[{ id: "charge" }]]);
    },
  );

  it("checks a bill and a booking awaiting its receipt without treating the booking as abandoned", async () => {
    const { deviceId, nodeId, workingOrderId } = await seedWorkingOrder(suite.db, freshNif());
    const common = {
      provider: "sumup",
      origin: deviceOrigin(deviceId),
      nodeId,
      amount: decimal("10.00"),
      settledAt: new Date("2026-07-01T12:00:00Z"),
    };
    await withTransaction(suite.db, async (tx) => {
      await insertCapturedPayment(tx, {
        ...common,
        workingOrderId,
        paymentRef: "bill",
        externalRef: "bill-charge",
      });
      const attempt = { ...common, paymentRef: "booking" };
      await insertAttempting(tx, {
        ...attempt,
        bookingId: crypto.randomUUID(),
        submissionId: crypto.randomUUID(),
        bookingDocument: {
          bookingDate: "2026-07-03",
          partySize: 2,
          tableId: null,
          invoice: { kind: "ticket" },
          delivery: { medium: "email", recipient: "ana@example.com" },
        },
      });
      await captureAttempting(tx, { ...attempt, externalRef: "booking-charge" });
    });
    const client = new FakeSumUp();
    vi.spyOn(client, "findTransaction").mockImplementation(async (query) =>
      "id" in query && query.id === "booking-charge"
        ? {
            id: "booking-charge",
            amount: common.amount,
            status: "SUCCESSFUL",
            currency: "EUR",
            timestamp: common.settledAt.toISOString(),
          }
        : null,
    );
    const result = await new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    }).reconcile(period, now);
    expect(result.checked).toBe(2);
    expect(result.unsettled.map((row) => row.paymentRef)).toEqual(["bill"]);
    expect(result.chargeAudit?.matches).toContainEqual({
      paymentRef: "booking",
      providerRefunded: false,
    });
    expect(result.orphan).toEqual([]);
  });

  it("counts an outside charge only in its own day", async () => {
    const client = new FakeSumUp();
    vi.spyOn(client, "historyPage").mockResolvedValue({
      items: [
        {
          transaction_id: "app",
          type: "PAYMENT",
          status: "SUCCESSFUL",
          amount: 10,
          currency: "EUR",
          timestamp: "2026-07-02T12:00:00Z",
        },
      ],
      links: [],
    });
    const audit = new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    });
    expect((await audit.reconcile(period, now)).unlinkedCharges).toBe(0);
    expect(
      (await audit.reconcile({ from: period.to, to: new Date("2026-07-03T00:00:00Z") }, now))
        .unlinkedCharges,
    ).toBe(1);
  });

  it("asks for a resweep while recovery owns a pending candidate", async () => {
    await failedPayment("pending");
    await suite.db.execute(sql`update payments set state = 'attempting'`);
    const client = new FakeSumUp();
    const lookup = vi.spyOn(client, "findTransaction");
    const result = await new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    }).reconcile(period, now);
    expect(result.resweepAfter).toEqual(new Date("2026-07-26T00:00:00Z"));
    expect(result.incidentsRaised).toBe(0);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("backup-machine comparison", () => {
  it("reports an unrefunded Prepare charge even when a backup charge has the same amount and time", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const timestamp = "2026-07-01T12:00:00Z";
    await withTransaction(suite.db, (tx) =>
      insertCapturedPayment(tx, {
        provider: "manual",
        paymentRef: "backup",
        externalProvider: "connected_account",
        externalRef: "operation-9",
        externalMachine: "Backup Solo",
        amount: decimal("1.00"),
        origin: deviceOrigin(seeded.deviceId),
        nodeId: seeded.nodeId,
        workingOrderId: seeded.workingOrderId,
        settledAt: new Date(timestamp),
      }),
    );
    const client = new FakeSumUp();
    const charge = { type: "PAYMENT", status: "SUCCESSFUL", amount: 1, currency: "EUR", timestamp };
    const readerCheck = {
      ...charge,
      transaction_id: "reader-check",
      product_summary: "Waitron card reader check",
    };
    vi.spyOn(client, "historyPage").mockResolvedValue({
      items: [readerCheck, { ...charge, transaction_id: "backup-charge" }],
    });
    const result = await new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    }).reconcile(period, now);
    expect(result.backupMatches).toEqual([]);
    expect(result.backupUnmatched).toMatchObject([
      { kind: "charge", references: ["reader-check"], reason: "ambiguous" },
      { kind: "charge", references: ["backup-charge"], reason: "ambiguous" },
      { kind: "recorded", paymentRef: "backup", reason: "ambiguous" },
    ]);
  });

  it.each([
    { competing: "none", matched: 1, unmatched: 0 },
    { competing: "manual", matched: 0, unmatched: 1 },
    { competing: "charge", matched: 0, unmatched: 2 },
    { competing: "adjacent-day charge", matched: 0, unmatched: 1 },
    { competing: "wrong amount", matched: 0, unmatched: 1 },
    { competing: "ten minutes", matched: 1, unmatched: 0 },
    { competing: "thirty minutes", matched: 1, unmatched: 0 },
    { competing: "late", matched: 0, unmatched: 1 },
    { competing: "late adjacent-day charge", matched: 0, unmatched: 1 },
    { competing: "other provider", matched: 0, unmatched: 1 },
    { competing: "next-day only", matched: 0, unmatched: 0 },
    { competing: "next-day competitor", matched: 0, unmatched: 0 },
  ])(
    "keeps $competing candidates separate without changing money",
    async ({ competing, matched, unmatched }) => {
      const seeded = await seedWorkingOrder(suite.db, freshNif());
      const manualAt =
        competing === "late adjacent-day charge"
          ? "2026-07-02T00:15:00.000Z"
          : competing === "next-day competitor"
            ? "2026-07-01T23:55:00.000Z"
            : "2026-07-01T23:58:00.000Z";
      const manual = async (ref: string, at = manualAt) =>
        withTransaction(suite.db, (tx) =>
          insertCapturedPayment(tx, {
            provider: "manual",
            paymentRef: ref,
            amount: decimal("10.25"),
            origin: deviceOrigin(seeded.deviceId),
            nodeId: seeded.nodeId,
            workingOrderId: seeded.workingOrderId,
            settledAt: new Date(at),
            externalRef: "operation-7",
            externalMachine: "Backup Solo",
            externalProvider: competing === "other provider" ? "other" : "connected_account",
          }),
        );
      await manual("backup");
      if (competing === "manual") await manual("second-entry");
      if (competing === "next-day competitor")
        await manual("next-entry", "2026-07-02T00:45:00.000Z");
      const item = (id: string, timestamp: string, amount = 10.25) => ({
        transaction_id: id,
        type: "PAYMENT",
        status: "SUCCESSFUL",
        amount,
        currency: "EUR",
        timestamp,
      });
      const timestamps: Record<string, string> = {
        "ten minutes": "2026-07-01T23:48:00.000Z",
        "thirty minutes": "2026-07-01T23:28:00.000Z",
        late: "2026-07-01T23:27:59.999Z",
        "late adjacent-day charge": "2026-07-01T23:50:00.000Z",
        "next-day only": "2026-07-02T00:02:00.000Z",
        "next-day competitor": "2026-07-02T00:20:00.000Z",
      };
      const chargeAt = timestamps[competing] ?? "2026-07-01T23:57:00.000Z";
      const client = new FakeSumUp();
      const history = vi.spyOn(client, "historyPage").mockResolvedValue({
        items: [
          item("backup-charge", chargeAt, competing === "wrong amount" ? 10 : 10.25),
          ...(competing === "charge" ? [item("second-charge", "2026-07-01T23:59:00Z")] : []),
          ...(competing === "adjacent-day charge"
            ? [item("tomorrow-charge", "2026-07-02T00:01:00Z")]
            : []),
          ...(competing === "late adjacent-day charge"
            ? [item("tomorrow-charge", "2026-07-02T00:44:00Z")]
            : []),
        ],
      });
      const before = await suite.db.execute(sql`select * from payments`);
      const result = await new SumUpReconciler({
        db: suite.db,
        resolveClient: async () => client,
        incidents: captureAlerts.raise,
        heldAlerts,
      }).reconcile(period, now);
      expect(result.backupMatches).toHaveLength(matched);
      expect(result.backupUnmatched?.filter((row) => row.kind === "charge")).toHaveLength(
        unmatched,
      );
      expect(result.backupUnmatched?.filter((row) => row.kind === "recorded")).toHaveLength(
        competing === "other provider" ||
          competing === "next-day only" ||
          competing === "late adjacent-day charge" ||
          matched
          ? 0
          : competing === "manual"
            ? 2
            : 1,
      );
      if (["manual", "charge", "adjacent-day charge", "next-day competitor"].includes(competing))
        expect(
          result.backupUnmatched.filter((row) => row.kind === "recorded").map((row) => row.reason),
        ).toEqual(competing === "manual" ? ["ambiguous", "ambiguous"] : ["ambiguous"]);
      expect(result.unlinkedCharges).toBe(unmatched);
      expect(result.missingLocal).toHaveLength(unmatched);
      if (matched)
        expect(result.backupMatches).toEqual([
          {
            references: ["backup-charge"],
            amount: "10.25",
            settledAt: chargeAt,
            paymentRef: "backup",
            workingOrderId: seeded.workingOrderId,
            externalMachine: "Backup Solo",
            externalRef: "operation-7",
          },
        ]);
      if (unmatched)
        expect(result.backupUnmatched[0]).toMatchObject({
          references: ["backup-charge"],
          reason:
            competing === "manual" || competing.includes("charge") ? "ambiguous" : "unmatched",
        });
      expect(await suite.db.execute(sql`select * from payments`)).toEqual(before);
      expect(result.remediated).toBe(0);
      if (competing === "none") {
        const query = new URLSearchParams(history.mock.calls[0]![0]);
        expect(query.get("oldest_time")).toBe("2026-06-30T23:00:00.000Z");
        expect(query.get("newest_time")).toBe("2026-07-02T01:00:00.000Z");
      }
    },
  );

  it.each([false, true])("excludes integrated charges (next day: %s)", async (nextDay) => {
    const manualAt = nextDay ? "2026-07-01T23:55:00.000Z" : "2026-07-01T12:00:00.000Z";
    const chargeAt = nextDay ? "2026-07-02T00:20:00.000Z" : manualAt;
    const seeded = await failedPayment("lost", chargeAt);
    await withTransaction(suite.db, async (tx) => {
      await insertCapturedPayment(tx, {
        provider: "manual",
        paymentRef: "backup",
        externalProvider: "connected_account",
        amount: decimal("10.00"),
        origin: deviceOrigin(seeded.deviceId),
        nodeId: seeded.nodeId,
        workingOrderId: seeded.workingOrderId,
        settledAt: new Date(manualAt),
      });
      await insertCapturedPayment(tx, {
        provider: "sumup",
        paymentRef: "integrated",
        externalRef: "known",
        amount: decimal("10.00"),
        origin: deviceOrigin(seeded.deviceId),
        nodeId: seeded.nodeId,
        workingOrderId: seeded.workingOrderId,
        settledAt: new Date("2026-06-30T12:00:00Z"),
      });
    });
    const client = new FakeSumUp();
    vi.spyOn(client, "historyPage").mockResolvedValue({
      items: ["known", "hinted"].map((id) => ({
        transaction_id: id,
        type: "PAYMENT",
        status: "SUCCESSFUL",
        amount: 10,
        currency: "EUR",
        timestamp: chargeAt,
      })),
    });
    vi.spyOn(client, "findTransaction").mockResolvedValue({
      id: "hinted",
      status: "SUCCESSFUL",
      amount: decimal("10.00"),
      currency: "EUR",
      timestamp: chargeAt,
      foreignTransactionId: "lost",
    });
    const result = await new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    }).reconcile(period, now);
    expect(result.backupMatches).toEqual([]);
    expect(result.backupUnmatched.filter((row) => row.kind === "charge")).toEqual([]);
    expect(result.backupUnmatched).toMatchObject([
      { kind: "recorded", paymentRef: "backup", reason: "unmatched" },
    ]);
    expect(result.unlinkedCharges).toBe(0);
    expect(result.missingLocal.map((row) => row.references)).toEqual(nextDay ? [] : [["hinted"]]);
    expect(result.chargeAudit?.missingLocal.map((row) => row.references)).toEqual(
      nextDay ? [] : [["hinted"]],
    );
  });
});

it("keeps an original failed attempt's recovered charge even when SumUp dates it outside the audit day", async () => {
  const seeded = await failedPayment("lost-date");
  const client = new FakeSumUp();
  vi.spyOn(client, "findTransaction").mockResolvedValue({
    id: "earlier",
    status: "SUCCESSFUL",
    amount: decimal("10.00"),
    currency: "EUR",
    timestamp: "2026-06-30T12:00:00Z",
    foreignTransactionId: "lost-date",
  });
  const result = await new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
  }).reconcile(period, now);
  expect(result.missingLocal).toEqual([
    {
      paymentRef: null,
      references: ["earlier"],
      localState: null,
      localAmount: null,
      settledAmount: "10.00",
      workingOrderId: seeded.workingOrderId,
    },
  ]);
  expect(result.chargeAudit?.missingLocal).toEqual([
    {
      references: ["earlier"],
      amount: "10.00",
      settledAt: "2026-06-30T12:00:00.000Z",
      hintedPaymentRef: "lost-date",
    },
  ]);
  expect(result.backupMatches).toEqual([]);
  expect(result.backupUnmatched).toEqual([]);
});

it("counts an unreadable item only in its original UTC audit day", async () => {
  const client = new FakeSumUp();
  const timestamp = "2026-06-30T23:55:00.000Z";
  vi.spyOn(client, "historyPage").mockImplementation(async (query) => {
    const bounds = new URLSearchParams(query);
    return {
      items:
        timestamp >= bounds.get("oldest_time")! && timestamp < bounds.get("newest_time")!
          ? [
              {
                transaction_id: "payout",
                type: "PAYOUT",
                status: "SUCCESSFUL",
                amount: 10,
                currency: "EUR",
                timestamp,
              },
            ]
          : [],
    };
  });
  const audit = new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
  });
  expect(
    (await audit.reconcile({ from: new Date("2026-06-30T00:00:00Z"), to: period.from }, now))
      .unlinkedCharges,
  ).toBe(1);
  expect((await audit.reconcile(period, now)).unlinkedCharges).toBe(0);
});

it("lists a recorded backup payment even when SumUp reports no charge", async () => {
  const seeded = await seedWorkingOrder(suite.db, freshNif());
  await withTransaction(suite.db, (tx) =>
    insertCapturedPayment(tx, {
      provider: "manual",
      paymentRef: "not-charged",
      externalProvider: "connected_account",
      externalRef: "operation-9",
      externalMachine: "Backup Solo",
      amount: decimal("42.00"),
      origin: deviceOrigin(seeded.deviceId),
      nodeId: seeded.nodeId,
      workingOrderId: seeded.workingOrderId,
      settledAt: new Date("2026-07-01T12:00:00Z"),
    }),
  );
  const result = await new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => new FakeSumUp(),
    incidents: captureAlerts.raise,
    heldAlerts,
  }).reconcile(period, now);
  expect(result.backupUnmatched).toEqual([
    {
      kind: "recorded",
      references: [],
      amount: "42.00",
      settledAt: "2026-07-01T12:00:00.000Z",
      reason: "unmatched",
      paymentRef: "not-charged",
      workingOrderId: seeded.workingOrderId,
      externalMachine: "Backup Solo",
      externalRef: "operation-9",
    },
  ]);
  expect(result.unlinkedCharges).toBe(0);
});

it("keeps refund evidence in the audit and never sends or changes financial rows", async () => {
  const seeded = await seedWorkingOrder(suite.db, freshNif());
  await withTransaction(suite.db, async (tx) => {
    await insertCapturedPayment(tx, {
      provider: "sumup",
      paymentRef: "returned",
      externalRef: "old-charge",
      amount: decimal("10.00"),
      origin: deviceOrigin(seeded.deviceId),
      nodeId: seeded.nodeId,
      workingOrderId: seeded.workingOrderId,
      settledAt: new Date("2026-06-01T12:00:00Z"),
    });
    await recordRefund(tx, {
      provider: "sumup",
      paymentRef: "returned",
      amount: decimal("2.35"),
      providerRefundRef: "refund-1",
      at: new Date("2026-07-01T13:00:00.000Z"),
    });
  });
  const client = new FakeSumUp();
  const send = vi.spyOn(client, "sendRefund").mockResolvedValue({ httpStatus: 201 });
  const refund = vi.spyOn(client, "refund").mockResolvedValue({ status: "accepted" });
  vi.spyOn(client, "findTransaction").mockResolvedValue({
    id: "old-charge",
    status: "SUCCESSFUL",
    amount: decimal("10.00"),
    currency: "EUR",
    refundEvents: [
      {
        id: "refund-1",
        status: "REFUNDED",
        amount: decimal("2.35"),
        timestamp: "2026-07-01T12:59:00Z",
      },
    ],
  });
  const before = [
    await suite.db.execute(sql`select * from payments`),
    await suite.db.execute(sql`select * from payment_refunds`),
  ];
  const audit = new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
  });
  const result = await audit.reconcile(period, now);
  expect(result.refundEvidence).toMatchObject({
    complete: true,
    checkedAt: now.toISOString(),
    parents: [
      {
        processorRef: "old-charge",
        events: [{ id: "refund-1", amount: "2.35", at: "2026-07-01T12:59:00.000Z" }],
      },
    ],
  });
  expect(result.resweepAfter).toBeUndefined();
  expect([
    await suite.db.execute(sql`select * from payments`),
    await suite.db.execute(sql`select * from payment_refunds`),
  ]).toEqual(before);
  expect(send).not.toHaveBeenCalled();
  expect(refund).not.toHaveBeenCalled();
});

it.each([false, true, "midnight"])(
  "reads a locally recorded backup refund through its known charge (historical=%s)",
  async (historical) => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const capturedAt =
      historical === "midnight"
        ? "2026-06-01T23:40:00.000Z"
        : historical
          ? "2026-06-01T12:00:00.000Z"
          : "2026-07-01T12:00:00.000Z";
    await withTransaction(suite.db, async (tx) => {
      await insertCapturedPayment(tx, {
        provider: "manual",
        externalProvider: "connected_account",
        paymentRef: "backup-return",
        externalRef: "operation",
        amount: decimal("10.00"),
        origin: deviceOrigin(seeded.deviceId),
        nodeId: seeded.nodeId,
        workingOrderId: seeded.workingOrderId,
        settledAt: new Date(capturedAt),
      });
      await recordRefund(tx, {
        provider: "manual",
        paymentRef: "backup-return",
        amount: decimal("10.00"),
        at: new Date("2026-07-01T13:00:00.000Z"),
      });
      if (historical)
        await tx.insert(reconciliationRuns).values({
          duty: "payments.reconcile.sumup",
          periodFrom:
            historical === "midnight" ? "2026-06-02T00:00:00.000Z" : "2026-06-01T00:00:00.000Z",
          periodTo:
            historical === "midnight" ? "2026-06-03T00:00:00.000Z" : "2026-06-02T00:00:00.000Z",
          generation: 0,
          state: "succeeded",
          summary: {
            backupMatches: [{ paymentRef: "backup-return", references: ["backup-charge"] }],
          },
        });
    });
    const client = new FakeSumUp();
    vi.spyOn(client, "historyPage").mockResolvedValue({
      items: historical
        ? []
        : [
            {
              type: "PAYMENT",
              transaction_id: "backup-charge",
              status: "SUCCESSFUL",
              amount: 10,
              currency: "EUR",
              timestamp: capturedAt,
            },
          ],
    });
    const find = vi.spyOn(client, "findTransaction").mockResolvedValue({
      id: "backup-charge",
      status: "SUCCESSFUL",
      amount: decimal("10.00"),
      currency: "EUR",
      timestamp: historical === "midnight" ? "2026-06-02T00:05:00.000Z" : capturedAt,
      refundEvents: [],
    });
    const result = await new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    }).reconcile(period, now);
    expect(result.refundEvidence).toMatchObject({
      complete: true,
      parents: [{ processorRef: "backup-charge", events: [] }],
    });
    expect(find.mock.calls).toEqual([[{ id: "backup-charge" }]]);
  },
);

it("passes a retryable refund read failure to the scheduler", async () => {
  const client = new FakeSumUp();
  vi.spyOn(client, "historyPage").mockResolvedValue({
    items: [{ type: "REFUND", transaction_id: "refund-parent", timestamp: "2026-07-01T12:00:00Z" }],
  });
  vi.spyOn(client, "findTransaction").mockRejectedValue(new Error("offline"));
  const result = await new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
  }).reconcile(period, now);
  expect(result.resweepAfter).toEqual(new Date("2026-07-26T00:00:00Z"));
});

describe("abandoned-order refunds", () => {
  it("recovers a lost reply, commits its claim before sending, and confirms once on a later day despite history failure", async () => {
    const seeded = await failedPayment("lost-orphan");
    await suite.db.execute(
      sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
    );
    const before = suite.db.all(
      sql`select id, node_id, amount, source, device_id, reader_id, working_order_id from payments`,
    );
    const client = new FakeSumUp();
    const transaction = {
      id: "orphan-charge",
      foreignTransactionId: "lost-orphan",
      status: "SUCCESSFUL",
      amount: decimal("10.00"),
      currency: "EUR",
      timestamp: "2026-07-01T12:03:00.000Z",
      refundEvents: [] as {
        id: string;
        status: string;
        amount: ReturnType<typeof decimal>;
        timestamp: string;
      }[],
    };
    vi.spyOn(client, "findTransaction").mockImplementation(async () =>
      structuredClone(transaction),
    );
    let marker: unknown;
    vi.spyOn(client, "sendRefund").mockImplementation(async () => {
      marker = suite.db.all(sql`select state, external_ref, reconcile_remediated_at from payments`);
      return { httpStatus: 201 };
    });
    const audit = new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
    });
    const result = await audit.reconcile(period, now);
    expect(marker).toEqual([
      {
        state: "captured",
        external_ref: "orphan-charge",
        reconcile_remediated_at: now.toISOString(),
      },
    ]);
    expect(result.checked).toBe(1);
    expect(result.missingLocal).toEqual([]);
    expect(result.orphan.map((row) => row.paymentRef)).toEqual(["lost-orphan"]);
    expect(result.remediated).toBe(0);
    expect(result.remediationUnconfirmed).toEqual(["lost-orphan"]);
    expect(client.sendRefund).toHaveBeenCalledExactlyOnceWith({
      transactionId: "orphan-charge",
      amount: "10.00",
    });
    expect(
      suite.db.all(
        sql`select id, node_id, amount, source, device_id, reader_id, working_order_id from payments`,
      ),
    ).toEqual(before);
    transaction.refundEvents.push({
      id: "refund-1",
      status: "REFUNDED",
      amount: decimal("10.00"),
      timestamp: "2026-07-26T13:00:00.000Z",
    });
    vi.spyOn(client, "historyPage").mockRejectedValue(new Error("history unavailable"));
    const later = { from: new Date("2026-07-26T00:00:00Z"), to: new Date("2026-07-27T00:00:00Z") };
    await expect(audit.reconcile(later, later.to)).rejects.toThrow("history unavailable");
    await expect(audit.reconcile(later, later.to)).rejects.toThrow("history unavailable");
    expect(client.sendRefund).toHaveBeenCalledTimes(1);
    expect(suite.db.all(sql`select state, settled_at from payments`)).toEqual([
      { state: "refunded", settled_at: "2026-07-01T12:03:00.000Z" },
    ]);
    expect(
      suite.db.all(sql`select amount, provider_refund_ref, created_at from payment_refunds`),
    ).toEqual([
      { amount: 1000, provider_refund_ref: "refund-1", created_at: "2026-07-26T13:00:00.000Z" },
    ]);
  });
});

it.each([
  { change: "no reference", allowed: false },
  { change: "wrong reference", allowed: false },
  { change: "different amount", allowed: false },
  { change: "missing events", allowed: false },
  { change: "pending refund", allowed: false },
  { change: "partial refund", allowed: false },
  { change: "failed refund", allowed: false },
  { change: "invalid evidence", allowed: false },
  { change: "closed clock", allowed: false },
  { change: "refused transaction", allowed: false },
  { change: "valid empty events", allowed: true },
])("$change controls the abandoned refund before claiming", async ({ change, allowed }) => {
  const seeded = await failedPayment("limits");
  await suite.db.execute(
    sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
  );
  const client = new FakeSumUp();
  const t = {
    id: "limit-charge",
    foreignTransactionId: "limits",
    status: "SUCCESSFUL",
    amount: decimal(change === "different amount" ? "9.00" : "10.00"),
    currency: "EUR",
    timestamp: "2026-07-01T12:00:00Z",
    refundEvents: [] as {
      id: string;
      status: string;
      amount: ReturnType<typeof decimal>;
      timestamp: string;
    }[],
    refundEvidenceInvalid: change === "invalid evidence",
  };
  if (change === "no reference")
    delete (t as { foreignTransactionId?: string }).foreignTransactionId;
  if (change === "wrong reference") t.foreignTransactionId = "reader-outside";
  if (change === "missing events") delete (t as { refundEvents?: unknown }).refundEvents;
  if (["pending refund", "partial refund", "failed refund"].includes(change))
    t.refundEvents.push({
      id: "existing-refund",
      status:
        change === "pending refund"
          ? "PENDING"
          : change === "failed refund"
            ? "FAILED"
            : "REFUNDED",
      amount: decimal("4.00"),
      timestamp: "2026-07-02T12:00:00Z",
    });
  vi.spyOn(client, "findTransaction").mockImplementation(async () => structuredClone(t));
  const result = await new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
    reconcileMoney: {
      paused: async () => change === "closed clock",
      admit: async () => change !== "refused transaction",
    },
  })
    .reconcile(period, now)
    .catch((error) => {
      if (change !== "wrong reference") throw error;
    });
  if (change === "closed clock" || change === "refused transaction") {
    expect(result?.resweepAfter).toEqual(new Date("2026-07-26T00:00:00Z"));
    expect(suite.db.all(sql`select code from incidents`)).toEqual([
      { code: "payment.reconcile_missing_local" },
    ]);
  }
  expect(client.sendRefundCalls).toEqual(
    allowed ? [{ transactionId: "limit-charge", amount: "10.00" }] : [],
  );
  expect(
    suite.db.all<{ mark: string | null }>(
      sql`select reconcile_remediated_at as mark from payments`,
    )[0]!.mark,
  ).toBe(allowed ? now.toISOString() : null);
});

it.each([
  "missing events",
  "pending refund",
  "partial refund",
  "failed refund",
  "different currency",
  "paused",
  "transaction refused",
  "timeout",
  "server error",
  "definite refusal",
  "crash before send",
])("keeps a claimed %s outcome visible without resending", async (change) => {
  const seeded = await failedPayment("marked");
  await suite.db.execute(
    sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
  );
  const client = new FakeSumUp();
  let claimed = false;
  let secondSweep = false;
  let admitCalls = 0;
  vi.spyOn(client, "findTransaction").mockImplementation(async () => {
    const marker = suite.db.all<{ mark: string | null }>(
      sql`select reconcile_remediated_at as mark from payments`,
    )[0]!.mark;
    claimed ||= marker !== null;
    return {
      id: "marked-charge",
      foreignTransactionId: "marked",
      status: "SUCCESSFUL",
      amount: decimal("10.00"),
      currency: claimed && change === "different currency" && !secondSweep ? "USD" : "EUR",
      timestamp: "2026-07-01T12:00:00Z",
      ...(claimed && change === "missing events"
        ? {}
        : {
            refundEvents:
              claimed && ["pending refund", "partial refund", "failed refund"].includes(change)
                ? [
                    {
                      id: "r-pending",
                      status:
                        change === "pending refund"
                          ? "PENDING"
                          : change === "failed refund"
                            ? "FAILED"
                            : "REFUNDED",
                      amount: decimal("4.00"),
                      timestamp: "2026-07-25T10:00:00Z",
                    },
                  ]
                : [],
          }),
    };
  });
  const send = vi.spyOn(client, "sendRefund").mockImplementation(async () => {
    if (change === "timeout") throw new Error("timeout");
    return {
      httpStatus: change === "server error" ? 500 : change === "definite refusal" ? 400 : 201,
    };
  });
  const audit = new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
    reconcileMoney: {
      paused: async () => claimed && change === "paused",
      admit: async () => {
        admitCalls++;
        if (admitCalls > 1 && change === "crash before send") throw new Error("crash");
        return !(admitCalls > 1 && change === "transaction refused");
      },
    },
  });
  const result = await audit.reconcile(period, now);
  const sends = ["timeout", "server error", "definite refusal"].includes(change) ? 1 : 0;
  expect(send).toHaveBeenCalledTimes(sends);
  expect(result.remediated).toBe(0);
  if (change === "definite refusal" || change === "crash before send")
    expect(result.remediationFailures).toEqual([{ paymentRef: "marked", reason: "unknown" }]);
  else expect(result.remediationUnconfirmed).toEqual(["marked"]);
  secondSweep = true;
  await audit.reconcile(period, now);
  expect(send).toHaveBeenCalledTimes(sends);
  expect(suite.db.all(sql`select state from payments`)).toEqual([{ state: "captured" }]);
});

it.each(["before", "after", "refused"] as const)(
  "handles a stopped refund audit at the %s claim boundary",
  async (phase) => {
    const seeded = await failedPayment("stepdown");
    await failedPayment("needs-check");
    await suite.db.execute(
      sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
    );
    const controller = new AbortController();
    const mark = () =>
      suite.db.all<{ at: string | null }>(
        sql`select reconcile_remediated_at as at from payments where payment_ref = 'stepdown'`,
      )[0]!.at;
    const client = new FakeSumUp();
    let admitted = phase !== "refused";
    vi.spyOn(client, "findTransaction").mockImplementation(async (query) => {
      const needsCheck =
        ("foreignTransactionId" in query && query.foreignTransactionId === "needs-check") ||
        ("id" in query && query.id === "needs-check-charge");
      if (!needsCheck && (mark() === null) === (phase !== "after")) controller.abort();
      return {
        id: needsCheck ? "needs-check-charge" : "stepdown-charge",
        foreignTransactionId: needsCheck ? "needs-check" : "stepdown",
        status: "SUCCESSFUL",
        amount: decimal("10.00"),
        currency: "EUR",
        timestamp: "2026-07-01T12:00:00Z",
        refundEvents: [],
      };
    });
    const audit = new SumUpReconciler({
      db: suite.db,
      resolveClient: async () => client,
      incidents: captureAlerts.raise,
      heldAlerts,
      reconcileMoney: { paused: async () => false, admit: async () => admitted },
    });
    const stopped = await audit.reconcile(period, now, controller.signal);
    expect(controller.signal.aborted).toBe(true);
    const auditRefs = phase === "after" ? ["needs-check"] : ["needs-check", "stepdown"];
    expect(stopped.missingLocal.map((row) => row.references)).toEqual(
      auditRefs.map((ref) => [ref + "-charge"]),
    );
    expect(stopped.chargeAudit?.missingLocal.map((row) => row.hintedPaymentRef)).toEqual(auditRefs);
    expect(
      suite.db.all(sql`
      select json_extract(params, '$.count') as count,
             json_extract(params, '$.settlements[0].paymentRef') as first,
             json_extract(params, '$.settlements[1].paymentRef') as second
      from incidents where code = 'payment.reconcile_missing_local'
    `),
    ).toEqual([
      {
        count: phase === "refused" ? 2 : 1,
        first: "needs-check",
        second: phase === "refused" ? "stepdown" : null,
      },
    ]);
    const refund = { transactionId: "stepdown-charge", amount: "10.00" };
    if (phase !== "after") {
      expect(stopped.resweepAfter).toEqual(new Date("2026-07-26T00:00:00Z"));
      expect(mark()).toBeNull();
      expect(client.sendRefundCalls).toEqual([]);
    } else {
      expect(mark()).toBe(now.toISOString());
      expect(client.sendRefundCalls).toEqual([refund]);
    }

    admitted = true;
    await audit.reconcile(period, new Date("2026-07-26T00:00:00Z"));
    expect(client.sendRefundCalls).toEqual([refund]);
  },
);

it("two sweeps claim a captured orphan once", async () => {
  const seeded = await seedWorkingOrder(suite.db, freshNif());
  await withTransaction(suite.db, (tx) =>
    insertCapturedPayment(tx, {
      provider: "sumup",
      paymentRef: "race",
      externalRef: "race-charge",
      amount: decimal("10.00"),
      settledAt: period.from,
      workingOrderId: seeded.workingOrderId,
      nodeId: seeded.nodeId,
      origin: deviceOrigin(seeded.deviceId),
    }),
  );
  await suite.db.execute(
    sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
  );
  const client = new FakeSumUp();
  vi.spyOn(client, "findTransaction").mockResolvedValue({
    id: "race-charge",
    foreignTransactionId: "race",
    amount: decimal("10.00"),
    status: "SUCCESSFUL",
    currency: "EUR",
    timestamp: period.from.toISOString(),
    refundEvents: [],
  });
  const deps = {
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
  };
  const results = await Promise.all([
    new SumUpReconciler(deps).reconcile(period, now),
    new SumUpReconciler(deps).reconcile(period, now),
  ]);
  expect(client.sendRefundCalls).toEqual([{ transactionId: "race-charge", amount: "10.00" }]);
  expect(
    results.reduce((total, result) => total + (result.remediationUnconfirmed?.length ?? 0), 0),
  ).toBe(1);
  expect(suite.db.all(sql`select state from payments`)).toEqual([{ state: "captured" }]);
});

it("records an already completed full refund without sending, and checks admission after its lookup", async () => {
  const seeded = await failedPayment("already-returned");
  await suite.db.execute(
    sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
  );
  const client = new FakeSumUp();
  let permit = true;
  let freezeAfterClaim = true;
  vi.spyOn(client, "findTransaction").mockImplementation(async () => {
    if (
      freezeAfterClaim &&
      suite.db.all<{ mark: string | null }>(
        sql`select reconcile_remediated_at as mark from payments`,
      )[0]!.mark !== null
    )
      permit = false;
    return {
      id: "returned-charge",
      foreignTransactionId: "already-returned",
      amount: decimal("10.00"),
      status: "SUCCESSFUL",
      currency: "EUR",
      timestamp: period.from.toISOString(),
      refundEvents: [
        {
          id: "r-complete",
          status: "REFUNDED",
          amount: decimal("10.00"),
          timestamp: "2026-07-25T12:00:00Z",
        },
      ],
    };
  });
  const audit = new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
    reconcileMoney: { paused: async () => false, admit: async () => permit },
  });
  const first = await audit.reconcile(period, now);
  expect(first.remediationUnconfirmed).toEqual(["already-returned"]);
  expect(suite.db.all(sql`select * from payment_refunds`)).toEqual([]);
  freezeAfterClaim = false;
  permit = true;
  await audit.reconcile(period, now);
  await audit.reconcile(period, now);
  expect(suite.db.all(sql`select state from payments`)).toEqual([{ state: "refunded" }]);
  expect(suite.db.all(sql`select provider_refund_ref from payment_refunds`)).toEqual([
    { provider_refund_ref: "r-complete" },
  ]);
  expect(client.sendRefundCalls).toEqual([]);
});

it("leaves a captured orphan with an existing partial provider refund unclaimed", async () => {
  const seeded = await seedWorkingOrder(suite.db, freshNif());
  await withTransaction(suite.db, (tx) =>
    insertCapturedPayment(tx, {
      provider: "sumup",
      paymentRef: "partial-orphan",
      externalRef: "partial-charge",
      amount: decimal("10.00"),
      settledAt: period.from,
      workingOrderId: seeded.workingOrderId,
      nodeId: seeded.nodeId,
      origin: deviceOrigin(seeded.deviceId),
    }),
  );
  await suite.db.execute(
    sql`update working_orders set status = 'abandoned' where id = ${seeded.workingOrderId}`,
  );
  const client = new FakeSumUp();
  vi.spyOn(client, "findTransaction").mockResolvedValue({
    id: "partial-charge",
    foreignTransactionId: "partial-orphan",
    amount: decimal("10.00"),
    status: "SUCCESSFUL",
    currency: "EUR",
    timestamp: period.from.toISOString(),
    refundEvents: [
      {
        id: "partial-r",
        status: "REFUNDED",
        amount: decimal("4.00"),
        timestamp: "2026-07-02T12:00:00Z",
      },
    ],
  });
  const result = await new SumUpReconciler({
    db: suite.db,
    resolveClient: async () => client,
    incidents: captureAlerts.raise,
    heldAlerts,
  }).reconcile(period, now);
  expect(result.orphan.map((row) => row.paymentRef)).toEqual(["partial-orphan"]);
  expect(suite.db.all(sql`select state, reconcile_remediated_at from payments`)).toEqual([
    { state: "captured", reconcile_remediated_at: null },
  ]);
  expect(client.sendRefundCalls).toEqual([]);
});

it.each([
  "lost reply",
  "offline at one hour",
  "refused",
  "already returned",
  "lookup unavailable",
  "wrong page amount",
  "wrong foreign ID",
  "partial",
  "crash before sending",
  "wrong checkout",
  "wrong transaction",
  "wrong amount",
  "paused",
] as const)(
  "recovers a released hosted payment without a reader reference: %s",
  async (scenario) => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const billPaymentId = await seedBillPayment(suite.db, seeded);
    await withTransaction(suite.db, (tx) =>
      insertInitiated(tx, {
        billPaymentId,
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        provider: "sumup",
        paymentRef: "guest",
        amount: decimal("10.00"),
        origin: { source: "customer", deviceId: null },
      }),
    );
    await suite.db.execute(sql`update payments set state='failed',
      checkout_id='page', resolution_outcome='failed', resolved_at='2026-07-01T12:01:00Z',
      resolution_cancelled_at_provider=1, external_ref=${scenario === "wrong transaction" ? "different" : null}`);
    const lookup = vi.fn().mockResolvedValue({
      state: "paid",
      checkoutId: scenario === "wrong checkout" ? "other" : "page",
      externalRef: "charge",
      transactionCode: "TPAGE",
    });
    const client = Object.assign(new FakeSumUp(), {
      hosted: { lookup, initiate: vi.fn(), cancel: vi.fn(), provider: "sumup" },
    });
    const amount = decimal("10.00");
    if (scenario === "lost reply")
      await suite.db.execute(sql`update working_orders set status='abandoned'`);
    const timestamp = period.from.toISOString();
    const returned = { id: "refund", status: "REFUNDED", amount, timestamp };
    const charge = {
      id: "charge",
      ...(scenario !== "crash before sending" && { transactionCode: "TPROOF" }),
      ...(scenario === "wrong foreign ID" && { foreignTransactionId: "other" }),
      status: "SUCCESSFUL",
      amount: scenario === "wrong amount" ? decimal("11.00") : amount,
      currency: "EUR",
      timestamp,
      refundEvents: scenario === "already returned" ? [returned] : [],
    };
    vi.spyOn(client, "findTransaction").mockImplementation(async (query) =>
      "id" in query ? charge : null,
    );
    client.scriptNextSendRefund(
      scenario === "refused" ? { httpStatus: 409 } : { made: "REFUNDED", throws: true },
    );
    const sweep = (minutes = 0) =>
      new SumUpReconciler({
        db: suite.db,
        resolveClient: async () => client,
        incidents: captureAlerts.raise,
        heldAlerts,
        reconcileMoney: { paused: async () => false, admit: async () => scenario !== "paused" },
      }).reconcile(period, new Date(now.getTime() + minutes * 60_000));
    const alerts = () =>
      suite.db.all(sql`select json_extract(params,'$.payments[0].outcome') as outcome
      from incidents where code='payment.online_attention' and acknowledged_at is null`);
    const identification = () =>
      suite.db.all(sql`select json_extract(params,'$.payments[0].transactionCode') as code,
      json_extract(params,'$.payments[0].amount') as amount from incidents where acknowledged_at is null`);
    if (scenario === "lookup unavailable") {
      lookup.mockRejectedValueOnce(new Error("offline"));
      expect((await sweep()).resweepAfter).toEqual(new Date("2026-07-26T00:00:00Z"));
      vi.mocked(client.findTransaction).mockResolvedValueOnce(null);
      await sweep();
      expect(suite.db.all(sql`select state,external_ref from payments`)).toEqual([
        { state: "failed", external_ref: "charge" },
      ]);
      expect(alerts()).toEqual([{ outcome: "unconfirmed" }]);
      expect(identification()).toEqual([{ code: "TPAGE", amount: "10.00" }]);
      expect(client.sendRefundCalls).toEqual([]);
    }
    if (scenario === "wrong page amount") {
      const wrong = new CheckoutAmountMismatch("page", "charge", decimal("12.00"), "EUR");
      lookup.mockRejectedValue(wrong);
      await sweep();
      const saved = suite.db.all(sql`select external_ref,code from payments cross join incidents`);
      expect(saved).toEqual([{ external_ref: "charge", code: "payment.capture_mismatch" }]);
    }
    if (scenario === "partial") charge.refundEvents.push({ ...returned, amount: decimal("4.00") });
    if (scenario === "crash before sending") {
      await suite.db.execute(sql`update payments set state='captured', external_ref='charge',
        settled_at=${timestamp}, reconcile_remediated_at=${now.toISOString()}`);
      await sweep(59);
      expect(alerts()).toEqual([]);
      await sweep(60);
      expect(client.sendRefundCalls).toEqual([]);
      expect(alerts()).toEqual([{ outcome: "overdue" }]);
      expect(
        suite.db.all(sql`select json_extract(params,'$.payments[0].startedAt') as at
        from incidents where acknowledged_at is null`),
      ).toEqual(suite.db.all(sql`select created_at as at from payments`));
      return;
    }
    const results = await Promise.all([sweep(), sweep()]);
    if (scenario === "lost reply")
      expect(results.map((r) => r.resweepAfter)).toContainEqual(new Date("2026-07-25T01:00:00Z"));
    const details = () =>
      suite.db.all(sql`select json_extract(params,'$.payments[0].externalRef') as ref,
      json_extract(params,'$.payments[0].amount') as amount from incidents where acknowledged_at is null`);
    if (scenario === "partial") expect(details()).toEqual([{ ref: "charge", amount: "6.00" }]);
    if (scenario.startsWith("wrong") || scenario === "paused" || scenario === "partial") {
      if (scenario === "wrong page amount") expect(lookup).toHaveBeenCalledTimes(1);
      const request = { paymentRef: "guest", checkoutId: "page", amount, currency: "EUR" };
      expect(lookup).toHaveBeenCalledWith(request);
      if (scenario === "partial") {
        charge.refundEvents.push({ ...returned, id: "second", amount: decimal("1.00") });
        await sweep(1);
        expect(details()).toEqual([{ ref: "charge", amount: "5.00" }]);
      }
      expect(client.sendRefundCalls).toEqual([]);
      expect(suite.db.all(sql`select state from payments`)).toEqual([{ state: "failed" }]);
      return;
    }
    const sends = scenario === "already returned" ? [] : [{ transactionId: "charge", amount }];
    expect(client.sendRefundCalls).toEqual(sends);
    expect(alerts()).toEqual(
      scenario === "already returned"
        ? []
        : [{ outcome: scenario === "refused" ? "refused" : "unconfirmed" }],
    );
    if (scenario === "lost reply" || scenario === "offline at one hour") {
      expect((await sweep(59)).orphan).toEqual([]);
      expect(alerts()).toEqual([{ outcome: "unconfirmed" }]);
      if (scenario === "offline at one hour")
        vi.mocked(client.findTransaction).mockResolvedValueOnce(null);
      await sweep(60);
      expect(alerts()).toEqual([{ outcome: "overdue" }]);
      const code = scenario === "lost reply" ? "TPROOF" : "TPAGE";
      expect(identification()).toEqual([{ code, amount: "10.00" }]);
    }
    if (scenario === "refused") {
      expect(identification()).toEqual([{ code: "TPROOF", amount: "10.00" }]);
      expect(details()).toEqual([{ ref: "charge", amount: "10.00" }]);
      await sweep(60);
      expect(alerts()).toEqual([{ outcome: "refused" }]);
    }
    if (scenario === "lookup unavailable") {
      charge.refundEvents.push({ ...returned, id: "failed", status: "FAILED" });
      await sweep(1);
      expect(alerts()).toEqual([{ outcome: "refused" }]);
    }
    if (scenario !== "already returned") charge.refundEvents.push(returned);
    await sweep(70);
    await sweep(80);
    expect(client.sendRefundCalls).toEqual(sends);
    expect(alerts()).toEqual([]);
    expect(suite.db.all(sql`select state,external_ref from payments`)).toEqual([
      { state: "refunded", external_ref: "charge" },
    ]);
    expect(suite.db.all(sql`select amount from payment_refunds where state='succeeded'`)).toEqual([
      { amount: 1000 },
    ]);
  },
);
