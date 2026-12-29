import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { CORE_MIGRATIONS, persons, withTransaction, withFoldedPersonKeys } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, decimal, deviceOrigin, jobOrigin } from "@waitron/shared";
import { currentIncidentsOf, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { PAYMENTS_MIGRATIONS } from "./migrations.js";
import {
  captureAttempting,
  insertAttempting,
  getPaymentByRef,
  insertCapturedPayment,
} from "./store.js";
import { listOpenHolds, recordHold, recordHoldOutcome } from "./holds.js";
import { refreshHeldAlert, recordOnlineIssue, saveLateCharge } from "./held-alert.js";
import type { HeldAlertSink } from "./held-alert.js";
import { CheckoutAmountMismatch } from "./provider.js";
import { payments } from "./schema/payments.js";
import { freshNif, seedReleasedGuestPayment, seedWorkingOrder } from "../test/seed.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });

const sink: HeldAlertSink = {
  raise: recordIncidentOnce,
  current: currentIncidentsOf,
  handle: markIncidentHandled,
};

const MANAGER = "22222222-2222-4222-8222-222222222222";
const SETTLED = new Date("2026-06-30T20:30:00.000Z");

beforeEach(async () => {
  await suite.db
    .insert(persons)
    .values(withFoldedPersonKeys({ id: MANAGER, displayName: "Manager" }));
});

let refCounter = 0;

async function aHeldPayment(foundAt: string, amount = "12.10", providerAmount = "11.95") {
  const { workingOrderId, deviceId, nodeId } = await seedWorkingOrder(suite.db, freshNif());
  const paymentRef = `held-${++refCounter}`;
  await withTransaction(suite.db, async (tx) => {
    await insertCapturedPayment(tx, {
      origin: deviceOrigin(deviceId),
      workingOrderId,
      nodeId,
      provider: "stripe",
      paymentRef,
      amount: decimal(amount),
      settledAt: SETTLED,
    });
    const paymentId = (await getPaymentByRef(tx, { provider: "stripe", paymentRef }))!.id;
    await recordHold(tx, {
      paymentId,
      providerAmount: decimal(providerAmount),
      foundAt: new Date(foundAt),
    });
  });
  return { paymentRef, workingOrderId, amount, providerAmount };
}

function refresh(now: string, by: string | null = null) {
  return withTransaction(suite.db, (tx) => refreshHeldAlert(tx, sink, { now: new Date(now), by }));
}

interface IncidentRow {
  id: string;
  source: string;
  code: string;
  severity: string;
  params: { count: number; payments: { paymentRef: string }[] };
  detectedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

async function incidentRows(): Promise<IncidentRow[]> {
  const { rows } = await suite.db.execute<{
    id: string;
    source: string;
    code: string;
    severity: string;
    params: string;
    detected_at: string;
    acknowledged_at: string | null;
    acknowledged_by: string | null;
  }>(
    sql`select id, source, code, severity, params, detected_at, acknowledged_at, acknowledged_by
        from incidents order by detected_at, acknowledged_at is null, acknowledged_at`,
  );
  return rows.map((row) => ({
    id: row.id,
    source: row.source,
    code: row.code,
    severity: row.severity,
    params: JSON.parse(row.params) as IncidentRow["params"],
    detectedAt: row.detected_at,
    acknowledgedAt: row.acknowledged_at,
    acknowledgedBy: row.acknowledged_by,
  }));
}

function openRows(rows: IncidentRow[]) {
  return rows.filter((row) => row.acknowledgedAt === null);
}

function refsOf(row: IncidentRow) {
  return row.params.payments.map((payment) => payment.paymentRef).sort();
}

async function handleOpen(at: string) {
  const [open] = openRows(await incidentRows());
  await withTransaction(suite.db, (tx) =>
    markIncidentHandled(tx, { id: open!.id, personId: MANAGER, handledAt: new Date(at) }),
  );
}

describe("refreshHeldAlert", () => {
  it("raises one alert naming every held payment, whatever day it was held", async () => {
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    const second = await aHeldPayment("2026-07-02T01:00:00.000Z", "20.00", "19.50");
    await refresh("2026-07-02T01:05:00.000Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "payment_check",
      code: "payment.reconcile_held",
      severity: "error",
      detectedAt: "2026-07-02T01:05:00.000Z",
      acknowledgedAt: null,
    });
    expect(rows[0]!.params).toEqual({
      count: 2,
      payments: [
        {
          paymentRef: first.paymentRef,
          workingOrderId: first.workingOrderId,
          amount: "12.10",
          providerAmount: "11.95",
        },
        {
          paymentRef: second.paymentRef,
          workingOrderId: second.workingOrderId,
          amount: "20.00",
          providerAmount: "19.50",
        },
      ],
    });
  });

  it("replaces an open alert when a payment is newly held", async () => {
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    await refresh("2026-07-01T01:05:00.000Z");
    const second = await aHeldPayment("2026-07-01T09:00:00.000Z");
    await refresh("2026-07-01T09:05:00.000Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      acknowledgedAt: "2026-07-01T09:05:00.000Z",
      acknowledgedBy: null,
    });
    expect(refsOf(rows[0]!)).toEqual([first.paymentRef]);
    expect(rows[1]!.acknowledgedAt).toBeNull();
    expect(rows[1]!.params.count).toBe(2);
    expect(refsOf(rows[1]!)).toEqual([first.paymentRef, second.paymentRef].sort());
  });

  it("replaces an alert twice at one instant and still finds the open one", async () => {
    const now = "2026-07-01T01:05:00.000Z";
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    await refresh(now);
    const second = await aHeldPayment("2026-07-01T01:01:00.000Z");
    await refresh(now);
    const third = await aHeldPayment("2026-07-01T01:02:00.000Z");
    await refresh(now);
    expect(await incidentRows()).toHaveLength(3);
    await refresh(now);
    const rows = await incidentRows();
    expect(rows).toHaveLength(3);
    const open = openRows(rows);
    expect(open).toHaveLength(1);
    expect(refsOf(open[0]!)).toEqual(
      [first.paymentRef, second.paymentRef, third.paymentRef].sort(),
    );
  });

  it("raises at the venue cutover after staying quiet through local and UTC midnight", async () => {
    const held = await aHeldPayment("2026-07-01T09:00:00.000Z");
    await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid", dayCutover: "06:00:00" });
    await refresh("2026-07-01T09:05:00.000Z");
    await handleOpen("2026-07-01T21:00:00.000Z");

    for (const at of [
      "2026-07-01T22:00:00.000Z",
      "2026-07-02T00:00:00.000Z",
      "2026-07-02T03:59:59.999Z",
    ]) {
      expect(await refresh(at), at).toBe(false);
      expect(openRows(await incidentRows()), at).toEqual([]);
    }
    expect(await refresh("2026-07-02T04:00:00.000Z")).toBe(true);
    const rows = await incidentRows();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ detectedAt: "2026-07-02T04:00:00.000Z", acknowledgedAt: null });
    expect(refsOf(rows[1]!)).toEqual([held.paymentRef]);
  });

  it("does not raise again the same day after it was handled", async () => {
    await aHeldPayment("2026-07-01T01:00:00.000Z");
    await refresh("2026-07-01T01:05:00.000Z");
    await handleOpen("2026-07-01T10:00:00.000Z");
    await refresh("2026-07-01T23:59:59.999Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(1);
    expect(openRows(rows)).toHaveLength(0);
  });

  it("does not raise again the day it was handled, even when it was raised the day before", async () => {
    const held = await aHeldPayment("2026-07-01T00:00:00.000Z");
    await refresh("2026-07-01T00:05:00.000Z");
    await handleOpen("2026-07-02T15:00:00.000Z");
    await refresh("2026-07-02T16:00:00.000Z");
    expect(await refresh("2026-07-01T18:00:00.000Z")).toBe(false);
    expect(await incidentRows()).toHaveLength(1);
    await refresh("2026-07-03T06:05:00.000Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ detectedAt: "2026-07-03T06:05:00.000Z", acknowledgedAt: null });
    expect(refsOf(rows[1]!)).toEqual([held.paymentRef]);
  });

  it("raises at once, the same day, for a payment the handled alert did not name", async () => {
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    await refresh("2026-07-01T01:05:00.000Z");
    await handleOpen("2026-07-01T10:00:00.000Z");
    const second = await aHeldPayment("2026-07-01T11:00:00.000Z");
    await refresh("2026-07-01T11:05:00.000Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ detectedAt: "2026-07-01T11:05:00.000Z", acknowledgedAt: null });
    expect(refsOf(rows[1]!)).toEqual([first.paymentRef, second.paymentRef].sort());
  });

  it("closes the open alert when no held payment is left", async () => {
    await aHeldPayment("2026-07-01T01:00:00.000Z");
    await refresh("2026-07-01T01:05:00.000Z");
    await withTransaction(suite.db, async (tx) => {
      const [hold] = await listOpenHolds(tx);
      await recordHoldOutcome(tx, {
        paymentId: hold!.paymentId,
        outcome: "put_on_bill",
        note: null,
        personId: MANAGER,
        at: new Date("2026-07-01T12:00:00.000Z"),
      });
    });
    await refresh("2026-07-01T12:00:00.000Z", MANAGER);
    const rows = await incidentRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      acknowledgedAt: "2026-07-01T12:00:00.000Z",
      acknowledgedBy: MANAGER,
    });
  });

  it("marks a replaced alert handled by the person given", async () => {
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    await aHeldPayment("2026-07-01T01:01:00.000Z");
    await refresh("2026-07-01T01:05:00.000Z");
    await withTransaction(suite.db, async (tx) => {
      const holds = await listOpenHolds(tx);
      const second = holds.find((hold) => hold.paymentRef !== first.paymentRef)!;
      await recordHoldOutcome(tx, {
        paymentId: second.paymentId,
        outcome: "refunded_at_provider",
        note: null,
        personId: MANAGER,
        at: new Date("2026-07-01T12:00:00.000Z"),
      });
    });
    await refresh("2026-07-01T12:00:00.000Z", MANAGER);
    const rows = await incidentRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      acknowledgedAt: "2026-07-01T12:00:00.000Z",
      acknowledgedBy: MANAGER,
    });
    expect(rows[1]!.acknowledgedAt).toBeNull();
    expect(rows[1]!.params.count).toBe(1);
    expect(refsOf(rows[1]!)).toEqual([first.paymentRef]);
  });

  it("does not raise again the same day when a payment the handled alert named is no longer held", async () => {
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    await aHeldPayment("2026-07-01T01:01:00.000Z");
    await refresh("2026-07-01T01:05:00.000Z");
    await handleOpen("2026-07-01T10:00:00.000Z");
    await withTransaction(suite.db, async (tx) => {
      const holds = await listOpenHolds(tx);
      const second = holds.find((hold) => hold.paymentRef !== first.paymentRef)!;
      await recordHoldOutcome(tx, {
        paymentId: second.paymentId,
        outcome: "put_on_bill",
        note: null,
        personId: MANAGER,
        at: new Date("2026-07-01T11:00:00.000Z"),
      });
    });
    await refresh("2026-07-01T11:05:00.000Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(1);
    expect(openRows(rows)).toHaveLength(0);
  });

  it("keeps an open alert that names the held payments in another order", async () => {
    const first = await aHeldPayment("2026-07-01T01:00:00.000Z");
    const second = await aHeldPayment("2026-07-01T01:01:00.000Z");
    await withTransaction(suite.db, (tx) =>
      recordIncidentOnce(tx, {
        origin: jobOrigin("payment_check"),
        error: new AppError("payment.reconcile_held", {
          count: 2,
          payments: [second, first].map((held) => ({
            paymentRef: held.paymentRef,
            workingOrderId: held.workingOrderId,
            amount: held.amount,
            providerAmount: held.providerAmount,
          })),
        }),
        severity: "error",
        detectedAt: new Date("2026-07-01T01:05:00.000Z"),
      }),
    );
    await refresh("2026-07-01T09:00:00.000Z");
    const rows = await incidentRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.acknowledgedAt).toBeNull();
    expect(rows[0]!.params.payments.map((payment) => payment.paymentRef)).toEqual([
      second.paymentRef,
      first.paymentRef,
    ]);
  });

  it("raises nothing when no payment is held", async () => {
    await refresh("2026-07-01T01:05:00.000Z");
    expect(await incidentRows()).toEqual([]);
  });
});

it("updates each late refund separately on the same order and ignores repeated replies", async () => {
  const order = { workingOrderId: "order", orderNumber: 42 };
  const first = { ...order, paymentRef: "first", outcome: "unconfirmed" } as const;
  const second = { ...first, paymentRef: "second" };
  const returned = { ...first, outcome: "confirmed" } as const;
  await withTransaction(suite.db, async (tx) => {
    for (const issue of [first, second, returned, returned])
      await recordOnlineIssue(tx, sink, issue, SETTLED);
  });
  const rows = await incidentRows();
  expect(rows).toHaveLength(3);
  expect(openRows(rows).map((row) => row.params.payments)).toEqual([
    [{ ...second, reference: "start" }],
  ]);
});

describe("recordOnlineIssue", () => {
  const order = { workingOrderId: "order", orderNumber: 42 };
  const record = (issue: Parameters<typeof recordOnlineIssue>[2]) =>
    withTransaction(suite.db, (tx) => recordOnlineIssue(tx, sink, issue, SETTLED));
  const openPayments = async () => openRows(await incidentRows()).map((row) => row.params.payments);

  it("replaces a refused refund's alert only when the amount left to refund changes", async () => {
    const refused = { ...order, paymentRef: "guest", outcome: "refused", amount: "10.00" } as const;
    await record(refused);
    await record(refused);
    expect(await incidentRows()).toHaveLength(1);
    await record({ ...refused, amount: "6.00" });
    expect(await incidentRows()).toHaveLength(2);
    expect(await openPayments()).toEqual([[{ ...refused, amount: "6.00", reference: "start" }]]);
  });

  it("keeps the transaction code when a later outcome arrives without one", async () => {
    const late = { ...order, paymentRef: "guest", amount: "10.00" };
    await record({ ...late, outcome: "unconfirmed", transactionCode: "TPAGE" });
    await record({ ...late, outcome: "overdue" });
    expect(await openPayments()).toEqual([
      [{ ...late, outcome: "overdue", transactionCode: "TPAGE", reference: "code" }],
    ]);
  });

  it("closes the alert when its last refund is confirmed", async () => {
    const late = { ...order, paymentRef: "guest" };
    await record({ ...late, outcome: "unconfirmed" });
    await record({ ...late, outcome: "confirmed" });
    const rows = await incidentRows();
    expect(rows.map((row) => row.acknowledgedAt)).toEqual([SETTLED.toISOString()]);
  });

  it("names an order holding received money once, even after the alert is handled", async () => {
    const received = { ...order, outcome: "received" } as const;
    await record(received);
    expect(await openPayments()).toEqual([[received]]);
    await handleOpen("2026-07-01T09:00:00.000Z");
    await record(received);
    expect(await incidentRows()).toHaveLength(1);
  });
});

describe("saveLateCharge", () => {
  const NOW = new Date("2026-07-01T09:00:00.000Z");
  const STARTED = "2026-07-01T08:00:00.000Z";
  const paid = {
    state: "paid",
    checkoutId: "page",
    externalRef: "charge",
    transactionCode: "TPAGE",
  } as const;

  async function guestPayment(change: Partial<typeof payments.$inferInsert> = {}) {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await seedReleasedGuestPayment(suite.db, seeded, change);
    return seeded.workingOrderId;
  }
  const save = (result: Parameters<typeof saveLateCharge>[4]) =>
    withTransaction(suite.db, (tx) => saveLateCharge(tx, sink, "sumup", "guest", result, NOW));
  const saved = () =>
    suite.db.select({ state: payments.state, externalRef: payments.externalRef }).from(payments);

  it("saves a charge on a released guest payment and alerts once, leaving it released", async () => {
    const workingOrderId = await guestPayment();
    await save(paid);
    await save({ ...paid, externalRef: "another" });
    expect(await saved()).toEqual([{ state: "failed", externalRef: "charge" }]);
    const rows = await incidentRows();
    expect(rows.map(({ code, params }) => ({ code, params }))).toEqual([
      {
        code: "payment.online_attention",
        params: {
          payments: [
            {
              workingOrderId,
              orderNumber: expect.any(Number),
              paymentRef: "guest",
              outcome: "unconfirmed",
              amount: "10.00",
              transactionCode: "TPAGE",
              startedAt: STARTED,
              reference: "code",
            },
          ],
        },
      },
    ]);
  });

  it("records a late charge of the wrong amount as a capture mismatch with both amounts", async () => {
    const workingOrderId = await guestPayment();
    await save(new CheckoutAmountMismatch("page", "charge", decimal("12.00"), "EUR"));
    expect(await saved()).toEqual([{ state: "failed", externalRef: "charge" }]);
    const rows = await incidentRows();
    expect(rows.map(({ code, params }) => ({ code, params }))).toEqual([
      {
        code: "payment.capture_mismatch",
        params: {
          payments: [
            {
              provider: "sumup",
              paymentRef: "guest",
              workingOrderId,
              orderNumber: expect.any(Number),
              externalRef: "charge",
              requestedAmount: "10.00",
              reportedAmount: "12.00",
            },
          ],
        },
      },
    ]);
  });

  it.each([
    [
      "still open",
      {
        state: "initiated",
        resolutionOutcome: null,
        resolvedAt: null,
        resolutionCancelledAtProvider: null,
      },
    ],
    ["for another checkout", { checkoutId: "other" }],
  ] as const)("writes nothing for a payment %s", async (_, change) => {
    await guestPayment(change);
    const before = await saved();
    await save(paid);
    expect(await saved()).toEqual(before);
    expect(await incidentRows()).toEqual([]);
  });
});

it("identifies a held booking charge without a bill", async () => {
  const { deviceId, nodeId } = await seedWorkingOrder(suite.db, freshNif());
  const bookingId = crypto.randomUUID();
  const key = { provider: "stripe", paymentRef: "booking" };
  await withTransaction(suite.db, async (tx) => {
    await insertAttempting(tx, {
      ...key,
      origin: deviceOrigin(deviceId),
      nodeId,
      bookingId,
      bookingDocument: {
        partySize: 4,
        bookingDate: "2026-12-30",
        tableId: null,
        invoice: { kind: "ticket" },
        purpose: "deposit",
        delivery: { medium: "email", recipient: "ana@example.com" },
      } as const,
      submissionId: crypto.randomUUID(),
      amount: decimal("12.10"),
    });
    const payment = await captureAttempting(tx, {
      ...key,
      settledAt: SETTLED,
      externalRef: "charge",
    });
    await recordHold(tx, {
      paymentId: payment.id,
      providerAmount: decimal("11.95"),
      foundAt: SETTLED,
    });
  });
  await refresh(SETTLED.toISOString());
  expect(await incidentRows()).toMatchObject([
    { params: { payments: [{ bookingId, paymentRef: "booking" }] } },
  ]);
});
