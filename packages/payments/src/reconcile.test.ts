import { seedPerson } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, decimal, deviceOrigin, nodeId as brandNodeId } from "@waitron/shared";
import { currentIncidentsOf, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { PAYMENTS_MIGRATIONS } from "./migrations.js";
import { reconcilePayments, DEFAULT_SETTLEMENT_LAG_MS } from "./reconcile.js";
import type { ReconcileDeps, SettlementRecord } from "./reconcile.js";
import { claimAbandonedCapture, insertCapturedPayment, insertInitiated } from "./store.js";
import { listOpenHolds, recordHoldOutcome } from "./holds.js";
import { FakeSettlementReport } from "./testing/fake-settlement-report.js";
import { freshNif, seedSale, seedWorkingOrder } from "../test/seed.js";
import type { Seeded } from "../test/seed.js";
import { seedDevice } from "@waitron/db/testing/seed.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });
beforeEach(async () => {
  await seedPerson(suite.db, {
    id: "22222222-2222-4222-8222-222222222222",
    displayName: "Manager",
  });
});

/** A raw `select` skips the json column's read mapping, so `incidents.params` arrives as TEXT. */
function parseParams<T, R extends { params: string } = { params: string }>(result: {
  rows: R[];
}): { rows: (Omit<R, "params"> & { params: T })[] } {
  return {
    rows: result.rows.map(({ params, ...rest }) => ({
      ...rest,
      params: JSON.parse(params) as T,
    })),
  };
}

const PROVIDER = "fake";
const NOW = new Date("2026-07-25T12:00:00Z");
/** Older than NOW - DEFAULT_SETTLEMENT_LAG_MS, so the in-flight tolerance has expired. */
const OLD_SETTLED = new Date("2026-07-01T12:00:00Z");
const PERIOD = { from: new Date("2026-07-01T00:00:00Z"), to: new Date("2026-07-02T00:00:00Z") };

function recordingReverse() {
  const calls: string[] = [];
  const fn = async (paymentRef: string): Promise<void> => {
    calls.push(paymentRef);
  };
  return { calls, fn };
}

function deps(report: FakeSettlementReport, reverse = recordingReverse().fn): ReconcileDeps {
  return {
    db: suite.db,
    provider: PROVIDER,
    report,
    reverse,
    incidents: recordIncidentOnce,
    heldAlerts: {
      raise: recordIncidentOnce,
      current: currentIncidentsOf,
      handle: markIncidentHandled,
    },
    settlementLagMs: DEFAULT_SETTLEMENT_LAG_MS,
  };
}

async function capture(
  seeded: Seeded,
  paymentRef: string,
  externalRef: string | undefined,
  amount = "10.00",
) {
  await withTransaction(suite.db, (tx) =>
    insertCapturedPayment(tx, {
      origin: deviceOrigin(seeded.deviceId),
      workingOrderId: seeded.workingOrderId,
      nodeId: seeded.nodeId,
      provider: PROVIDER,
      paymentRef,
      externalRef,
      amount: decimal(amount),
      settledAt: OLD_SETTLED,
    }),
  );
}

async function seedSecondTill(): Promise<Seeded> {
  // A raw insert runs no drizzle `$defaultFn`, so `id` and the timestamps are supplied by hand.
  const stamp = new Date().toISOString();
  const node2 = await suite.db.execute<{ id: string }>(sql`
    insert into nodes (id, name, created_at)
    values (${randomUUID()}, 'Node 2', ${stamp}) returning id`);
  const { deviceId } = await seedDevice(suite.db, {});
  const wo2 = await suite.db.execute<{ id: string }>(sql`
    insert into working_orders (id, source, device_id, order_number, opened_at, dining)
    values (${randomUUID()}, 'device', ${deviceId}, (select coalesce(max(order_number), 0) + 1 from working_orders), ${stamp}, 'eat_in') returning id`);
  return {
    deviceId,
    nodeId: brandNodeId(node2.rows[0].id),
    workingOrderId: wo2.rows[0].id,
  };
}

async function openIncidentCodes(): Promise<string[]> {
  const { rows } = await suite.db.execute<{ code: string }>(
    sql`select code from incidents order by code`,
  );
  return rows.map((r) => r.code);
}

function settlement(over: Partial<SettlementRecord> = {}): SettlementRecord {
  return { references: ["ext-1"], amount: decimal("10.00"), settledAt: OLD_SETTLED, ...over };
}

describe("reconcilePayments", () => {
  it("audits both exact and drifting orphans without claiming, holding or reversing them", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "audit-exact", "exact");
    await capture(seeded, "audit-drift", "drift");
    await setOrderStatus(seeded, "abandoned");
    const before = await suite.db.execute(sql`select * from payments order by payment_ref`);
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      {
        ...deps(
          new FakeSettlementReport([
            settlement({ references: ["exact"] }),
            settlement({ references: ["drift"], amount: decimal("12.00") }),
          ]),
          reverse.fn,
        ),
        mode: "audit-only",
      },
      PERIOD,
      NOW,
    );
    expect(result.orphan.map((row) => row.paymentRef).sort()).toEqual([
      "audit-drift",
      "audit-exact",
    ]);
    expect(result.drift.map((row) => row.paymentRef)).toEqual(["audit-drift"]);
    expect(result.remediated).toBe(0);
    expect(reverse.calls).toEqual([]);
    expect(await suite.db.execute(sql`select * from payments order by payment_ref`)).toEqual(
      before,
    );
    expect(await listOpenHolds(suite.db)).toEqual([]);
    expect(await suite.db.execute(sql`select * from payment_refunds`)).toMatchObject({ rows: [] });
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_drift",
      "payment.reconcile_orphan",
    ]);
    const { rows } = parseParams<{ payments: { remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(rows[0].params.payments.map((row) => row.remediation)).toEqual([
      "auditOnly",
      "auditOnly",
    ]);
  });

  it("answers all-empty for a taxpayer with nothing to check", async () => {
    const result = await reconcilePayments(deps(new FakeSettlementReport([])), PERIOD, NOW);
    expect(result).toMatchObject({
      checked: 0,
      unsettled: [],
      lostSettlement: [],
      orphan: [],
      missingLocal: [],
      drift: [],
      incidentsRaised: 0,
      remediated: 0,
    });
  });

  it("reports a clean, fully-settled period with no incidents", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await associate(seeded, "p1");
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()])),
      PERIOD,
      NOW,
    );
    expect(result.checked).toBe(1);
    expect(result.incidentsRaised).toBe(0);
    expect(await openIncidentCodes()).toEqual([]);
  });

  it("raises one aggregated unsettled incident covering every stale payment", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await capture(seeded, "p2", "ext-2", "20.00");
    // Not associated with a sale, and the working order stays "open", so these two rows are
    // unsettled only, never orphans.
    const result = await reconcilePayments(deps(new FakeSettlementReport([])), PERIOD, NOW);
    expect(result.unsettled).toHaveLength(2);
    expect(result.incidentsRaised).toBe(1);
    const { rows } = parseParams<{
      count: number;
      payments: { paymentRef: string; settledAt: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_unsettled'`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].params.count).toBe(2);
    expect(rows[0].params.payments.map((p) => p.settledAt)).toEqual([
      OLD_SETTLED.toISOString(),
      OLD_SETTLED.toISOString(),
    ]);
  });

  it("raises its incident as the payment check, naming no device", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await reconcilePayments(deps(new FakeSettlementReport([])), PERIOD, NOW);
    const { rows } = await suite.db.execute<{ source: string; device_id: string | null }>(
      sql`select source, device_id from incidents where code = 'payment.reconcile_unsettled'`,
    );
    expect(rows).toEqual([{ source: "payment_check", device_id: null }]);
  });

  it("aggregates per class across devices — payments on two devices make one incident", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const second = await seedSecondTill();
    await capture(seeded, "p1", "ext-1");
    await capture(second, "p2", "ext-2", "20.00");
    const result = await reconcilePayments(deps(new FakeSettlementReport([])), PERIOD, NOW);
    expect(result.unsettled).toHaveLength(2);
    expect(result.incidentsRaised).toBe(1);
    const { rows } = parseParams<{ count: number; payments: { paymentRef: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_unsettled'`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].params.count).toBe(2);
    expect(rows[0].params.payments.map((p) => p.paymentRef).sort()).toEqual(["p1", "p2"]);
  });

  it("does not re-count an incident a second sweep re-detects", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await associate(seeded, "p1");
    const d = deps(new FakeSettlementReport([]));
    const first = await reconcilePayments(d, PERIOD, NOW);
    const second = await reconcilePayments(d, PERIOD, NOW);
    expect(first.incidentsRaised).toBe(1);
    // Still reported as a mismatch — the audit finding is always reported — but the open incident
    // already exists, so nothing new was inserted.
    expect(second.unsettled).toHaveLength(1);
    expect(second.incidentsRaised).toBe(0);
  });

  it("classifies a differing settled amount as drift and raises its incident", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await associate(seeded, "p1");
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("9.00") })])),
      PERIOD,
      NOW,
    );
    expect(result.drift).toHaveLength(1);
    expect(result.drift[0]).toMatchObject({ localAmount: "10.00", settledAmount: "9.00" });
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_drift"]);
    const { rows } = parseParams<{
      count: number;
      payments: { paymentRef: string; captured: string; settled: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_drift'`,
      ),
    );
    expect(rows[0].params).toEqual({
      count: 1,
      payments: [{ paymentRef: "p1", captured: "10.00", settled: "9.00" }],
    });
  });

  it("classifies an initiated row the report settled as lostSettlement", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await withTransaction(suite.db, (tx) =>
      insertInitiated(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        provider: PROVIDER,
        paymentRef: "p-init",
        amount: decimal("10.00"),
        externalRef: "ext-1",
      }),
    );
    const now = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) };
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()])),
      now,
      NOW,
    );
    expect(result.lostSettlement).toHaveLength(1);
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_lost_settlement"]);
    const { rows } = parseParams<{
      count: number;
      payments: { paymentRef: string; amount: string; workingOrderId: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_lost_settlement'`,
      ),
    );
    expect(rows[0].params).toEqual({
      count: 1,
      payments: [{ paymentRef: "p-init", amount: "10.00", workingOrderId: seeded.workingOrderId }],
    });
  });

  it("reports an unattributable missingLocal WITHOUT raising an incident", async () => {
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ references: ["ext-ghost"] })])),
      PERIOD,
      NOW,
    );
    expect(result.missingLocal).toHaveLength(1);
    expect(result.missingLocal[0]).toMatchObject({ paymentRef: null, references: ["ext-ghost"] });
    expect(result.incidentsRaised).toBe(0);
    expect(await openIncidentCodes()).toEqual([]);
  });

  it("raises an incident for a missingLocal the processor attributed via a hint", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const result = await reconcilePayments(
      deps(
        new FakeSettlementReport([
          settlement({
            references: ["ext-ghost"],
            hint: { workingOrderId: seeded.workingOrderId, paymentRef: "p-lost" },
          }),
        ]),
      ),
      PERIOD,
      NOW,
    );
    expect(result.missingLocal).toHaveLength(1);
    expect(result.incidentsRaised).toBe(1);
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_missing_local"]);
    const origins = await suite.db.execute<{ source: string; device_id: string | null }>(
      sql`select source, device_id from incidents`,
    );
    expect(origins.rows).toEqual([{ source: "payment_check", device_id: null }]);
    const { rows } = parseParams<{
      count: number;
      settlements: {
        references: string[];
        amount: string;
        settledAt: string;
        paymentRef: string;
      }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_missing_local'`,
      ),
    );
    expect(rows[0].params).toEqual({
      count: 1,
      settlements: [
        {
          references: ["ext-ghost"],
          amount: "10.00",
          settledAt: OLD_SETTLED.toISOString(),
          paymentRef: "p-lost",
        },
      ],
    });
  });

  it("saves each charge with no local payment, and the payment its provider names", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const result = await reconcilePayments(
      {
        ...deps(
          new FakeSettlementReport([
            settlement({
              references: ["ext-named"],
              hint: { workingOrderId: seeded.workingOrderId, paymentRef: "p-lost" },
            }),
            settlement({ references: ["ext-unknown"], amount: decimal("7.00") }),
          ]),
        ),
        collectChargeAudit: true,
      },
      PERIOD,
      NOW,
    );
    const settledAt = OLD_SETTLED.toISOString();
    expect(result.chargeAudit).toEqual({
      matches: [],
      missingLocal: [
        { references: ["ext-named"], amount: "10.00", settledAt, hintedPaymentRef: "p-lost" },
        { references: ["ext-unknown"], amount: "7.00", settledAt, hintedPaymentRef: null },
      ],
    });
  });

  it("raises no missing-payment alert for a settlement the adapter will retry", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const hinted = (paymentRef: string) =>
      settlement({
        references: [`ext-${paymentRef}`],
        hint: { workingOrderId: seeded.workingOrderId, paymentRef },
      });
    const [lost, retried] = [hinted("lost"), hinted("retried")];
    await reconcilePayments(
      {
        ...deps(new FakeSettlementReport([lost, retried])),
        prepareOrphans: async () => ({ claimed: [], deferred: new Set([retried]) }),
      },
      PERIOD,
      NOW,
    );
    const { rows } = parseParams<{ settlements: { paymentRef: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_missing_local'`,
      ),
    );
    expect(rows.map(({ params }) => params.settlements.map((row) => row.paymentRef))).toEqual([
      ["lost"],
    ]);
  });

  it("reports an old capture that has no processor reference as unsettled", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", undefined);
    const result = await reconcilePayments(deps(new FakeSettlementReport([])), PERIOD, NOW);
    expect(result.unsettled).toMatchObject([{ paymentRef: "p1", references: [] }]);
  });

  it("raises an incident for a missingLocal whose hint names a working order that does not exist", async () => {
    const result = await reconcilePayments(
      deps(
        new FakeSettlementReport([
          settlement({
            references: ["ext-ghost"],
            hint: { workingOrderId: randomUUID(), paymentRef: "p-lost" },
          }),
        ]),
      ),
      PERIOD,
      NOW,
    );
    expect(result.missingLocal).toHaveLength(1);
    expect(result.incidentsRaised).toBe(1);
    const { rows } = await suite.db.execute<{
      code: string;
      source: string;
      device_id: string | null;
    }>(sql`select code, source, device_id from incidents`);
    expect(rows).toEqual([
      { code: "payment.reconcile_missing_local", source: "payment_check", device_id: null },
    ]);
  });

  it("resolves each missingLocal candidate independently — one settlement's existing row must not clear another's", async () => {
    // The existence check is one batched query: a non-empty answer must not clear every candidate.
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    // ext-2's local row settled outside PERIOD; the existence check is unbounded by period.
    await withTransaction(suite.db, (tx) =>
      insertCapturedPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        provider: PROVIDER,
        paymentRef: "p-elsewhere",
        externalRef: "ext-2",
        amount: decimal("10.00"),
        settledAt: new Date("2026-06-15T12:00:00Z"),
      }),
    );
    const result = await reconcilePayments(
      deps(
        new FakeSettlementReport([
          settlement({ references: ["ext-1"] }),
          settlement({ references: ["ext-2"] }),
        ]),
      ),
      PERIOD,
      NOW,
    );
    expect(result.missingLocal).toHaveLength(1);
    expect(result.missingLocal[0]).toMatchObject({ references: ["ext-1"] });
  });

  it("does not call a settlement missingLocal when a local row exists outside the period", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    // A period that excludes the payment entirely, while the report still carries its settlement.
    const elsewhere = {
      from: new Date("2026-06-01T00:00:00Z"),
      to: new Date("2026-06-02T00:00:00Z"),
    };
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()])),
      elsewhere,
      NOW,
    );
    expect(result.checked).toBe(0);
    expect(result.missingLocal).toEqual([]);
  });

  it("fetches the report even when there are no local rows at all", async () => {
    const report = new FakeSettlementReport([settlement({ references: ["ext-ghost"] })]);
    await reconcilePayments(deps(report), PERIOD, NOW);
    expect(report.windows).toHaveLength(1);
  });

  it("fetches the report over a window widened by the settlement lag", async () => {
    const report = new FakeSettlementReport([]);
    await reconcilePayments(deps(report), PERIOD, NOW);
    expect(report.windows[0].from).toEqual(PERIOD.from);
    expect(report.windows[0].to).toEqual(new Date(PERIOD.to.getTime() + DEFAULT_SETTLEMENT_LAG_MS));
  });
});

/** Associates a payment with a freshly-seeded sale, so it is not an orphan. */
async function associate(seeded: Seeded, paymentRef: string): Promise<void> {
  const saleId = await seedSale(suite.db, seeded);
  await suite.db.execute(sql`
    update payments set sale_id = ${saleId}
    where payment_ref = ${paymentRef}`);
}

/** `settled` also needs `settled_at` (the biconditional CHECK `working_orders_settled_at_ck`);
 * `abandoned` must leave it null. */
async function setOrderStatus(seeded: Seeded, status: "settled" | "abandoned"): Promise<void> {
  await suite.db.execute(sql`
    update working_orders
    set status = ${status}, settled_at = ${status === "settled" ? new Date().toISOString() : null}
    where id = ${seeded.workingOrderId}`);
}

describe("orphan remediation", () => {
  it("leaves a capture claimed as an orphan out of the saved matches", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "abandoned-during-report", "ext-1");
    const result = await reconcilePayments(
      {
        ...deps(new FakeSettlementReport([])),
        report: {
          async fetch() {
            await setOrderStatus(seeded, "abandoned");
            return [settlement()];
          },
        },
        collectChargeAudit: true,
        prepareOrphans: async (tx) => {
          const claimed = await claimAbandonedCapture(tx, {
            provider: PROVIDER,
            paymentRef: "abandoned-during-report",
            externalRef: "ext-1",
            amount: decimal("10.00"),
            settledAt: OLD_SETTLED,
            at: NOW,
          });
          return { claimed: claimed ? [claimed] : [] };
        },
      },
      PERIOD,
      NOW,
    );

    expect(result.orphan.map((row) => row.paymentRef)).toEqual(["abandoned-during-report"]);
    expect(result.chargeAudit?.matches).toEqual([]);
  });

  it("counts prepared payments once and reports their own settlement amounts", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "prepared-inside", "ext-inside", "10.00");
    await capture(seeded, "prepared-outside", "ext-outside", "20.00");
    const outsideAt = new Date("2026-07-03T12:00:00Z");
    await suite.db.execute(sql`
      update payments set settled_at = ${outsideAt.toISOString()}
      where payment_ref = 'prepared-outside'`);
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      {
        ...deps(
          new FakeSettlementReport([
            settlement({ references: ["unrelated"], amount: decimal("99.00") }),
            settlement({ references: ["ext-inside"] }),
            settlement({
              references: ["ext-outside"],
              amount: decimal("20.00"),
              settledAt: outsideAt,
            }),
          ]),
          reverse.fn,
        ),
        prepareOrphans: async (tx) => {
          const prepared = [];
          for (const input of [
            {
              paymentRef: "prepared-inside",
              externalRef: "ext-inside",
              amount: decimal("10.00"),
              settledAt: OLD_SETTLED,
            },
            {
              paymentRef: "prepared-outside",
              externalRef: "ext-outside",
              amount: decimal("20.00"),
              settledAt: outsideAt,
            },
          ]) {
            const row = await claimAbandonedCapture(tx, {
              ...input,
              provider: PROVIDER,
              at: NOW,
            });
            if (row !== undefined) prepared.push(row);
          }
          return { claimed: prepared };
        },
      },
      PERIOD,
      NOW,
    );

    expect(result.checked).toBe(2);
    expect(
      result.orphan.map(({ paymentRef, settledAmount }) => ({ paymentRef, settledAmount })),
    ).toEqual([
      { paymentRef: "prepared-inside", settledAmount: "10.00" },
      { paymentRef: "prepared-outside", settledAmount: "20.00" },
    ]);
    expect(reverse.calls).toEqual(["prepared-inside", "prepared-outside"]);
  });

  it("auto-reverses an orphan on an ABANDONED order and stamps the marker", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.remediated).toBe(1);
    expect(reverse.calls).toEqual(["p1"]);
    const { rows } = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
      sql`select reconcile_remediated_at from payments where payment_ref = 'p1'`,
    );
    expect(rows[0].reconcile_remediated_at).not.toBeNull();
    const incident = parseParams<{
      count: number;
      payments: {
        paymentRef: string;
        amount: string;
        workingOrderId: string;
        workingOrderStatus: string;
        remediation: string;
      }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(incident.rows[0].params).toEqual({
      count: 1,
      payments: [
        {
          paymentRef: "p1",
          amount: "10.00",
          workingOrderId: seeded.workingOrderId,
          workingOrderStatus: "abandoned",
          remediation: "claimed",
        },
      ],
    });
  });

  it("reports a reversal the processor has not confirmed as neither done nor failed", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const result = await reconcilePayments(
      {
        ...deps(new FakeSettlementReport([settlement()])),
        reverse: async () => "unconfirmed",
      },
      PERIOD,
      NOW,
    );
    expect(result.remediationUnconfirmed).toEqual(["p1"]);
    expect(result.remediated).toBe(0);
    expect(result.remediationFailures).toEqual([]);
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_orphan"]);
  });

  it("stamps the marker BEFORE calling reverse, never after", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    // Reads the marker at call time: a stamp moved after the network call would read null here.
    const markersAtCallTime: (string | null)[] = [];
    const reverse = async (paymentRef: string): Promise<void> => {
      const { rows } = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
        sql`select reconcile_remediated_at from payments where payment_ref = ${paymentRef}`,
      );
      markersAtCallTime.push(rows[0]?.reconcile_remediated_at ?? null);
    };
    await reconcilePayments(deps(new FakeSettlementReport([settlement()]), reverse), PERIOD, NOW);
    expect(markersAtCallTime).toHaveLength(1);
    expect(markersAtCallTime[0]).not.toBeNull();
  });

  it("does NOT reverse an orphan on a SETTLED order — it reports and raises only", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "settled");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.remediated).toBe(0);
    expect(reverse.calls).toEqual([]);
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_orphan"]);
    const { rows } = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
      sql`select reconcile_remediated_at from payments where payment_ref = 'p1'`,
    );
    expect(rows[0].reconcile_remediated_at).toBeNull();
    const incident = parseParams<{
      payments: { workingOrderStatus: string; remediation: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(incident.rows[0].params.payments).toEqual([
      {
        paymentRef: "p1",
        amount: "10.00",
        workingOrderId: seeded.workingOrderId,
        workingOrderStatus: "settled",
        remediation: "workingOrderNotAbandoned",
      },
    ]);
  });

  it("reverses each orphan at most once, however many sweeps run", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const d = deps(new FakeSettlementReport([settlement()]), reverse.fn);
    await reconcilePayments(d, PERIOD, NOW);
    const second = await reconcilePayments(d, PERIOD, NOW);
    // Still REPORTED — the audit finding never disappears — but not reversed again.
    expect(second.orphan).toHaveLength(1);
    expect(second.remediated).toBe(0);
    expect(reverse.calls).toEqual(["p1"]);
  });

  it("raises a remediation-failed incident when the processor refuses the reversal", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const refusing = async (): Promise<void> => {
      throw new AppError("payment.not_refundable", { paymentRef: "p1", state: "refunded" });
    };
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()]), refusing),
      PERIOD,
      NOW,
    );
    expect(result.remediated).toBe(0);
    expect(result.remediationFailures).toEqual([
      { paymentRef: "p1", reason: "payment.not_refundable" },
    ]);
    // One orphan aggregate + one remediation-failed aggregate.
    expect(result.incidentsRaised).toBe(2);
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_orphan",
      "payment.reconcile_remediation_failed",
    ]);
    const { rows } = parseParams<{
      count: number;
      payments: { paymentRef: string; amount: string; reason: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_remediation_failed'`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].params).toEqual({
      count: 1,
      payments: [{ paymentRef: "p1", amount: "10.00", reason: "payment.not_refundable" }],
    });
    // The marker is stamped even on failure, so this is not retried every sweep.
    const marker = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
      sql`select reconcile_remediated_at from payments where payment_ref = 'p1'`,
    );
    expect(marker.rows[0].reconcile_remediated_at).not.toBeNull();
  });

  it("reports a non-AppError reversal failure with an unknown reason and keeps sweeping", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await capture(seeded, "p2", "ext-2", "20.00");
    await setOrderStatus(seeded, "abandoned");
    const calls: string[] = [];
    const flaky = async (paymentRef: string): Promise<void> => {
      calls.push(paymentRef);
      if (paymentRef === "p1") throw new Error("socket hang up");
    };
    const result = await reconcilePayments(
      deps(
        new FakeSettlementReport([
          settlement(),
          settlement({ references: ["ext-2"], amount: decimal("20.00") }),
        ]),
        flaky,
      ),
      PERIOD,
      NOW,
    );
    // One failure does not abort the pass: p2 was still reversed.
    expect(calls).toEqual(["p1", "p2"]);
    expect(result.remediated).toBe(1);
    expect(result.remediationFailures).toEqual([{ paymentRef: "p1", reason: "unknown" }]);
    // One orphan aggregate (both p1 and p2) + one remediation-failed aggregate (p1 only).
    expect(result.incidentsRaised).toBe(2);
    const { rows } = parseParams<{
      count: number;
      payments: { paymentRef: string; amount: string; reason: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_remediation_failed'`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].params).toEqual({
      count: 1,
      payments: [{ paymentRef: "p1", amount: "10.00", reason: "unknown" }],
    });
  });

  it("aggregates two failed reversals into ONE incident, not two racing for one dedup slot", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await capture(seeded, "p2", "ext-2", "20.00");
    await setOrderStatus(seeded, "abandoned");
    const refusingBoth = async (paymentRef: string): Promise<void> => {
      throw new AppError("payment.not_refundable", { paymentRef, state: "refunded" });
    };
    const result = await reconcilePayments(
      deps(
        new FakeSettlementReport([
          settlement(),
          settlement({ references: ["ext-2"], amount: decimal("20.00") }),
        ]),
        refusingBoth,
      ),
      PERIOD,
      NOW,
    );
    expect(result.remediated).toBe(0);
    // Both orphans name no sale or bill and share the payment check's source: without aggregation, the
    // second `payment.reconcile_remediation_failed` insert would collide on the open-incident dedup
    // key (source, device, code, sale_id, working_order_id) and be silently dropped.
    const { rows } = parseParams<{
      count: number;
      payments: { paymentRef: string; amount: string; reason: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_remediation_failed'`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].params.count).toBe(2);
    expect(rows[0].params.payments.map((p) => p.paymentRef).sort()).toEqual(["p1", "p2"]);
    expect(rows[0].params.payments.map((p) => p.reason)).toEqual([
      "payment.not_refundable",
      "payment.not_refundable",
    ]);
    expect(result.remediationFailures).toEqual([
      { paymentRef: "p1", reason: "payment.not_refundable" },
      { paymentRef: "p2", reason: "payment.not_refundable" },
    ]);
  });

  it("records a failure on the RESULT even when its incident is swallowed by an open one", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const refusing = async (paymentRef: string): Promise<void> => {
      throw new AppError("payment.not_refundable", { paymentRef, state: "refunded" });
    };
    const d = deps(
      new FakeSettlementReport([
        settlement(),
        settlement({ references: ["ext-2"], amount: decimal("20.00") }),
      ]),
      refusing,
    );
    const first = await reconcilePayments(d, PERIOD, NOW);
    expect(first.remediationFailures).toEqual([
      { paymentRef: "p1", reason: "payment.not_refundable" },
    ]);

    // A new orphan while the first failure's incident is still open: its own
    // incident is deduplicated away, so the result is the only record of it.
    await capture(seeded, "p2", "ext-2", "20.00");
    const second = await reconcilePayments(d, PERIOD, NOW);
    expect(second.incidentsRaised).toBe(0);
    expect(second.remediationFailures).toEqual([
      { paymentRef: "p2", reason: "payment.not_refundable" },
    ]);
  });

  it("reports alreadyClaimed for an orphan an earlier sweep already stamped", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const first = recordingReverse();
    await reconcilePayments(deps(new FakeSettlementReport([settlement()]), first.fn), PERIOD, NOW);
    expect(first.calls).toEqual(["p1"]);

    // While the first sweep's incident stays open, the second sweep's insert is deduplicated away.
    await suite.db.execute(sql`
      update incidents set acknowledged_at = ${new Date().toISOString()}
      where code = 'payment.reconcile_orphan'`);

    const second = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()]), second.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.remediated).toBe(0);
    expect(second.calls).toEqual([]);
    const incident = parseParams<{ payments: { remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(sql`
      select params from incidents
      where code = 'payment.reconcile_orphan' and acknowledged_at is null`),
    );
    expect(incident.rows).toHaveLength(1);
    expect(incident.rows[0].params.payments[0].remediation).toBe("alreadyClaimed");
  });

  it("reports alreadyClaimed, not amountDrifted, for a row that is both already-claimed and drifting", async () => {
    // Pins the gate order: already-claimed precedes drift.
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const first = recordingReverse();
    await reconcilePayments(deps(new FakeSettlementReport([settlement()]), first.fn), PERIOD, NOW);
    expect(first.calls).toEqual(["p1"]);

    // Acknowledged for the same reason as in the test above.
    await suite.db.execute(sql`
      update incidents set acknowledged_at = ${new Date().toISOString()}
      where code = 'payment.reconcile_orphan'`);

    // The second sweep's report now drifts the amount for the already-claimed row.
    const second = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("12.50") })]), second.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.drift).toHaveLength(1);
    expect(result.remediated).toBe(0);
    expect(second.calls).toEqual([]);
    const incident = parseParams<{ payments: { remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(sql`
      select params from incidents
      where code = 'payment.reconcile_orphan' and acknowledged_at is null`),
    );
    expect(incident.rows).toHaveLength(1);
    expect(incident.rows[0].params.payments[0].remediation).toBe("alreadyClaimed");
  });

  it("does NOT claim an orphan whose amount has DRIFTED — it holds it instead", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("12.50") })]), reverse.fn),
      PERIOD,
      NOW,
    );

    expect(result.orphan).toHaveLength(1);
    expect(result.drift).toHaveLength(1);
    expect(result.remediated).toBe(0);
    // Not a failed remediation — one correctly never attempted.
    expect(result.remediationFailures).toEqual([]);
    expect(reverse.calls).toEqual([]);
    // No marker: the payment is held, and a held payment is never claimed.
    const { rows } = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
      sql`select reconcile_remediated_at from payments where payment_ref = 'p1'`,
    );
    expect(rows[0].reconcile_remediated_at).toBeNull();
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_held"]);
    const held = parseParams<{
      payments: { paymentRef: string; amount: string; providerAmount: string }[];
    }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_held'`,
      ),
    );
    expect(held.rows[0].params.payments).toEqual([
      {
        paymentRef: "p1",
        workingOrderId: seeded.workingOrderId,
        amount: "10.00",
        providerAmount: "12.50",
      },
    ]);
  });

  it("records a held payment once, with the provider's figure", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const report = new FakeSettlementReport([settlement({ amount: decimal("12.50") })]);
    await reconcilePayments(deps(report), PERIOD, NOW);
    await reconcilePayments(deps(report), PERIOD, new Date("2026-07-26T12:00:00Z"));

    const { rows } = await suite.db.execute<{ provider_amount: number; found_at: string }>(sql`
      select p.hold_provider_amount as provider_amount, p.held_at as found_at from payments p where p.held_at is not null and p.payment_ref = 'p1'`);
    expect(rows).toEqual([{ provider_amount: 1250, found_at: NOW.toISOString() }]);
  });

  it("leaves a held payment out of the orphan and difference alerts", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await capture(seeded, "p2", "ext-nomatch", "20.00");
    await setOrderStatus(seeded, "abandoned");
    const report = new FakeSettlementReport([settlement({ amount: decimal("12.50") })]);
    const result = await reconcilePayments(deps(report), PERIOD, NOW);

    // Still in the sweep's own lists.
    expect(result.orphan.map((m) => m.paymentRef).sort()).toEqual(["p1", "p2"]);
    expect(result.drift.map((m) => m.paymentRef)).toEqual(["p1"]);
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_held",
      "payment.reconcile_orphan",
      "payment.reconcile_unsettled",
    ]);
    expect(result.incidentsRaised).toBe(3);
    const orphan = parseParams<{ payments: { paymentRef: string; remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(orphan.rows[0].params.payments).toMatchObject([
      { paymentRef: "p2", remediation: "claimed" },
    ]);
    const held = parseParams<{ payments: unknown[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_held'`,
      ),
    );
    expect(held.rows[0].params.payments).toEqual([
      {
        paymentRef: "p1",
        workingOrderId: seeded.workingOrderId,
        amount: "10.00",
        providerAmount: "12.50",
      },
    ]);

    await suite.db.execute(sql`delete from incidents where code <> 'payment.reconcile_held'`);
    await reconcilePayments(deps(report), PERIOD, new Date("2026-07-26T12:00:00Z"));
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_held",
      "payment.reconcile_orphan",
      "payment.reconcile_unsettled",
    ]);
    const later = parseParams<{ payments: { paymentRef: string; remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(later.rows[0].params.payments).toMatchObject([
      { paymentRef: "p2", remediation: "alreadyClaimed" },
    ]);
  });

  it("leaves the held alert alone when its writes record no new hold", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const report = new FakeSettlementReport([settlement({ amount: decimal("12.50") })]);
    await reconcilePayments(deps(report), PERIOD, NOW);

    const counted = deps(report);
    let reads = 0;
    counted.heldAlerts = {
      ...counted.heldAlerts,
      current: (tx, input) => {
        reads += 1;
        return currentIncidentsOf(tx, input);
      },
    };
    await reconcilePayments(counted, PERIOD, new Date("2026-07-26T12:00:00Z"));
    expect(reads).toBe(0);
    expect(await openIncidentCodes()).toEqual(["payment.reconcile_held"]);
  });

  it("records no hold for an orphan that is claimed for a refund", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    await reconcilePayments(deps(new FakeSettlementReport([settlement()])), PERIOD, NOW);
    const { rows } = await suite.db.execute(sql`select id from payments where held_at is not null`);
    expect(rows).toEqual([]);
  });

  it("records no hold when the provider's figure is not positive, and still reports the orphan", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("0.00") })]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.drift).toHaveLength(1);
    expect(reverse.calls).toEqual([]);
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_drift",
      "payment.reconcile_orphan",
    ]);
    const { rows } = await suite.db.execute(sql`select id from payments where held_at is not null`);
    expect(rows).toEqual([]);
  });

  it("records no hold when the provider's figure rounds to zero cents, and still reports the orphan", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("0.004") })]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.drift).toHaveLength(1);
    expect(reverse.calls).toEqual([]);
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_drift",
      "payment.reconcile_orphan",
    ]);
    const orphan = parseParams<{ payments: unknown[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(orphan.rows[0].params.payments).toEqual([
      {
        paymentRef: "p1",
        amount: "10.00",
        workingOrderId: seeded.workingOrderId,
        workingOrderStatus: "abandoned",
        remediation: "amountDrifted",
      },
    ]);
    const { rows } = await suite.db.execute(sql`select id from payments where held_at is not null`);
    expect(rows).toEqual([]);
  });

  it("never claims a held payment, even when a later report omits its settlement", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("12.50") })])),
      PERIOD,
      NOW,
    );

    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.remediated).toBe(0);
    expect(reverse.calls).toEqual([]);
    const { rows } = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
      sql`select reconcile_remediated_at from payments where payment_ref = 'p1'`,
    );
    expect(rows[0].reconcile_remediated_at).toBeNull();
    expect(await openIncidentCodes()).toEqual([
      "payment.reconcile_held",
      "payment.reconcile_unsettled",
    ]);
    const held = parseParams<{ payments: { paymentRef: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_held'`,
      ),
    );
    expect(held.rows[0].params.payments.map(({ paymentRef }) => paymentRef)).toEqual(["p1"]);
  });

  it("stops checking a held payment once its outcome is recorded", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const report = new FakeSettlementReport([settlement({ amount: decimal("12.50") })]);
    await reconcilePayments(deps(report), PERIOD, NOW);
    const [hold] = await withTransaction(suite.db, (tx) => listOpenHolds(tx));
    await withTransaction(suite.db, (tx) =>
      recordHoldOutcome(tx, {
        paymentId: hold!.paymentId,
        outcome: "put_on_bill",
        note: null,
        personId: "22222222-2222-4222-8222-222222222222",
        at: NOW,
      }),
    );
    await suite.db.execute(sql`delete from incidents`);

    const reverse = recordingReverse();
    const result = await reconcilePayments(deps(report, reverse.fn), PERIOD, NOW);
    expect(result).toMatchObject({
      checked: 1,
      unsettled: [],
      lostSettlement: [],
      orphan: [],
      missingLocal: [],
      drift: [],
      incidentsRaised: 0,
      remediated: 0,
    });
    expect(reverse.calls).toEqual([]);
    expect(await openIncidentCodes()).toEqual([]);
  });

  it("still claims an orphan whose amount MATCHES — this is a gate, not a disabling", async () => {
    // Guards the test above: a drift set built over every classified row would stop all reversals.
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement()]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.drift).toEqual([]);
    expect(result.remediated).toBe(1);
    expect(reverse.calls).toEqual(["p1"]);
  });

  it("still claims and reverses an abandoned orphan whose reference matches NOTHING in the report", async () => {
    // An unmatched row produces no `drift` entry, so the orphan is reversed with no amount
    // comparison. A gate written as `entry.settled === null || driftedRefs.has(ref)` would pass
    // every other test in this file. The row is also `unsettled`: the classes are independent.
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-nomatch");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.orphan).toHaveLength(1);
    expect(result.orphan[0]).toMatchObject({ paymentRef: "p1", settledAmount: null });
    expect(result.unsettled).toHaveLength(1);
    expect(result.drift).toEqual([]);
    expect(result.remediated).toBe(1);
    expect(reverse.calls).toEqual(["p1"]);
    const { rows } = await suite.db.execute<{ reconcile_remediated_at: string | null }>(
      sql`select reconcile_remediated_at from payments where payment_ref = 'p1'`,
    );
    expect(rows[0].reconcile_remediated_at).not.toBeNull();
  });

  it("reports the FIRST gate when a row trips several — not the drift one", async () => {
    // A settled-order orphan whose amount also drifted: the settled working order forbids the
    // reversal whatever the amount says.
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await setOrderStatus(seeded, "settled");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(new FakeSettlementReport([settlement({ amount: decimal("12.50") })]), reverse.fn),
      PERIOD,
      NOW,
    );
    expect(result.drift).toHaveLength(1);
    expect(reverse.calls).toEqual([]);
    const orphan = parseParams<{ payments: { remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(orphan.rows[0].params.payments[0].remediation).toBe("workingOrderNotAbandoned");
  });

  it("gates only the DRIFTING orphan, not every orphan in the sweep", async () => {
    // The single-payment tests above would all pass a gate of the shape `if (driftedRefs.size > 0)`.
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await capture(seeded, "p1", "ext-1");
    await capture(seeded, "p2", "ext-2", "20.00");
    await setOrderStatus(seeded, "abandoned");
    const reverse = recordingReverse();
    const result = await reconcilePayments(
      deps(
        new FakeSettlementReport([
          settlement(),
          settlement({ references: ["ext-2"], amount: decimal("22.00") }),
        ]),
        reverse.fn,
      ),
      PERIOD,
      NOW,
    );
    expect(result.drift).toHaveLength(1);
    expect(result.remediated).toBe(1);
    expect(reverse.calls).toEqual(["p1"]);
    const orphan = parseParams<{ payments: { paymentRef: string; remediation: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_orphan'`,
      ),
    );
    expect(orphan.rows).toHaveLength(1);
    expect(
      orphan.rows[0].params.payments
        .map(({ paymentRef, remediation }) => ({ paymentRef, remediation }))
        .sort((a, b) => a.paymentRef.localeCompare(b.paymentRef)),
    ).toEqual([{ paymentRef: "p1", remediation: "claimed" }]);
    const held = parseParams<{ payments: { paymentRef: string }[] }>(
      await suite.db.execute<{ params: string }>(
        sql`select params from incidents where code = 'payment.reconcile_held'`,
      ),
    );
    expect(held.rows[0].params.payments.map(({ paymentRef }) => paymentRef)).toEqual(["p2"]);
  });
});
