import { and, eq, gt, sql } from "drizzle-orm";
import { currentIncidentsOf, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { credentialProvisioned, type KeyRing } from "@waitron/credentials";
import {
  billPayments,
  incidents,
  refunds,
  tenders,
  withTransaction,
  type Database,
} from "@waitron/db";
import {
  payments,
  reconciliationRuns,
  refreshHeldAlert,
  runDue,
  type CardProviderContribution,
  type PaymentReconciler,
  type RefundEvidence,
  type ReconcileMoneyGates,
  type TickResult,
} from "@waitron/payments";
import { codeOf } from "@waitron/server-kit";
import { decimal } from "@waitron/shared";
import { raiseRefundFound } from "./bill-refund-alerts.js";
import type { DutyTimings } from "./config.js";
import { storeFoundRefunds } from "./found-refunds.js";
import type { Logger } from "./logger.js";
import { reconcilePassFor, reconcilerAsDuty, reconciliationMoneyGates } from "./reconcile-duty.js";

type Listed = RefundEvidence["parents"][number]["events"][number];
const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK = "payments.reconcile.";

/** The daily check of each connected card provider's payments. */
export function paymentCheckPass(
  deps: Omit<Parameters<typeof reconciliationMoneyGates>[0], "db"> & {
    db: Database;
    ring: KeyRing;
    environment: "preproduction" | "production";
    stripe: PaymentReconciler;
    providers: readonly CardProviderContribution[];
    paymentsInstalled: boolean;
    timings: DutyTimings;
    log: Logger;
  },
): (now: Date, signal?: AbortSignal) => Promise<TickResult> {
  const { db, ring, environment, timings, log } = deps;
  const reconcileMoney = reconciliationMoneyGates(deps);
  const heldAlerts = {
    raise: recordIncidentOnce,
    current: currentIncidentsOf,
    handle: markIncidentHandled,
  };
  return reconcilePassFor({
    paymentsInstalled: deps.paymentsInstalled,
    duties: [
      { duty: reconcilerAsDuty(deps.stripe), credentialPurpose: "payments.stripe" },
      ...deps.providers.flatMap((provider) =>
        provider.createReconciler === undefined
          ? []
          : [
              {
                duty: reconcilerAsDuty(
                  provider.createReconciler({
                    db,
                    ring,
                    environment,
                    incidents: recordIncidentOnce,
                    captureAlerts: { raise: recordIncidentOnce, handle: markIncidentHandled },
                    reconcileMoney,
                    heldAlerts,
                  }),
                ),
                credentialPurpose: provider.credentialPurpose,
              },
            ],
      ),
    ],
    refreshHeld: (at) =>
      withTransaction(db, (tx) => refreshHeldAlert(tx, heldAlerts, { now: at, by: null })),
    onHeldRefreshFailure: (error) =>
      log("warn", "payment.held_alert_refresh_failed", { errorCode: codeOf(error) }),
    credentialProvisioned: (purpose) => credentialProvisioned(db, purpose),
    runDue: async (at, duties, signal) => {
      const result = await runDue(
        {
          db,
          duties,
          horizonDays: timings.scheduler.horizonDays,
          maxPeriodsPerTick: timings.scheduler.maxPeriodsPerTick,
          maxAttempts: timings.scheduler.maxAttempts,
          backoffBaseMs: timings.scheduler.backoffBaseMs,
          staleAfterMs: timings.scheduler.staleAfterMs,
          skipRetryMs: timings.skipRetryMs,
        },
        at,
        signal,
      );
      if (result.ran.length > 0)
        await storeFromSavedAnswers(deps, reconcileMoney, at, signal).catch((error: unknown) =>
          log("warn", "payment.found_refunds_look_failed", { errorCode: codeOf(error) }),
        );
      return result;
    },
  });
}

/** Goes through the answers the checks saved over the scheduler's whole horizon, not only the last
 * one: a day whose check is finished is not asked about again, even when this box could store
 * nothing on it. */
async function storeFromSavedAnswers(
  { db, clock, cfg, timings, log }: Parameters<typeof paymentCheckPass>[0],
  gates: ReconcileMoneyGates,
  now: Date,
  signal?: AbortSignal,
): Promise<void> {
  const from = new Date(now.getTime() - (timings.scheduler.horizonDays + 1) * DAY_MS);
  const runs = await db
    .select({ duty: reconciliationRuns.duty, summary: reconciliationRuns.summary })
    .from(reconciliationRuns)
    .where(gt(reconciliationRuns.periodFrom, from.toISOString()));
  const newest = new Map<
    string,
    { checkedAt: string; provider: string; processorRef: string; events: Listed[] }
  >();
  for (const { duty, summary } of runs) {
    const evidence = summary?.refundEvidence as RefundEvidence | undefined;
    const provider = duty.slice(CHECK.length);
    for (const { processorRef, events, issue } of evidence?.parents ?? []) {
      const key = JSON.stringify([provider, processorRef]);
      const checkedAt = evidence!.checkedAt;
      if (issue === undefined && checkedAt >= (newest.get(key)?.checkedAt ?? ""))
        newest.set(key, { checkedAt, provider, processorRef, events });
    }
  }
  const box = () => ({ nodeId: cfg.nodeId, now: clock.now().instant });
  for (const { provider, processorRef, events } of newest.values()) {
    if (signal?.aborted) return;
    try {
      await withTransaction(db, async (tx) => {
        if (!(await gates.admit(tx))) return;
        const [payment] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.provider, provider), eq(payments.externalRef, processorRef)));
        if (payment === undefined) return;
        await storeFoundRefunds(
          tx,
          box(),
          payment.id,
          events.map((event) => ({
            providerRefundRef: event.id,
            amount: decimal(event.amount),
            at: new Date(event.at),
          })),
        );
      });
    } catch (error) {
      log("warn", "payment.found_refund_not_stored", {
        provider,
        processorRef,
        errorCode: codeOf(error),
      });
    }
  }
  // Another box's found refund comes back with its records, but its alert does not.
  await withTransaction(db, async (tx) => {
    if (!(await gates.admit(tx))) return;
    const unflagged = await tx
      .select({ refund: refunds, orderId: billPayments.workingOrderId })
      .from(refunds)
      .leftJoin(tenders, eq(tenders.id, refunds.tenderId))
      .innerJoin(
        billPayments,
        eq(billPayments.id, sql`coalesce(${refunds.billPaymentId}, ${tenders.billPaymentId})`),
      )
      .where(
        and(
          eq(refunds.source, "payment_check"),
          sql`not exists (select 1 from ${incidents} where ${incidents.code} = 'bill.refund_found'
            and ${incidents.params} ->> 'foundRefundId' = ${refunds.id})`,
        ),
      );
    for (const { refund, orderId } of unflagged)
      await raiseRefundFound(tx, refund, orderId, box().now);
  });
}
