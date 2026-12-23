import type { BillPaymentsLoopDeps } from "./bill-payments-loop.js";
import { markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { centsToDecimal } from "@waitron/shared";
import { and, eq, exists, isNull, lte, ne, not, notExists, type SQL } from "drizzle-orm";
import {
  type Database,
  type Transaction,
  withTransaction,
  billPayments,
  workingOrders,
} from "@waitron/db";
import {
  payments,
  CheckoutAmountMismatch,
  recordCaptureMismatch,
  recordOnlineIssue,
  type CheckoutRequest,
  type CheckoutResult,
  type PolledPaymentProvider,
  recordAttemptResolution,
} from "@waitron/payments";
import { ONLINE_PAYMENT_PROVIDER } from "@waitron/composition";

type CheckoutDeps = Pick<BillPaymentsLoopDeps, "db" | "clock" | "log">;

export async function checkoutFailure(
  deps: CheckoutDeps,
  row: typeof payments.$inferSelect,
  error: unknown,
) {
  if (!(error instanceof CheckoutAmountMismatch)) {
    deps.log?.("warn", "payment.checkout_failed", {
      paymentRef: row.paymentRef,
      error: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
  // A different amount is a real charge. Keep the bill pending for reconciliation.
  await withTransaction(deps.db, async (tx) => {
    const now = deps.clock.now().instant;
    const [saved] = await tx
      .update(payments)
      .set({
        checkoutId: error.checkoutId,
        externalRef: error.externalRef,
        updatedAt: now.toISOString(),
      })
      .where(
        and(eq(payments.id, row.id), eq(payments.state, "initiated"), isNull(payments.externalRef)),
      )
      .returning({ id: payments.id });
    if (saved)
      await recordCaptureMismatch(
        tx,
        { raise: recordIncidentOnce, handle: markIncidentHandled },
        {
          provider: row.provider,
          paymentRef: row.paymentRef,
          workingOrderId: row.workingOrderId,
          externalRef: error.externalRef,
          requestedAmount: centsToDecimal(row.amount),
          reportedAmount: error.amount,
        },
        now,
      );
  });
  return null;
}

export async function saveCheckoutResult(
  db: Database,
  paymentRef: string,
  result: CheckoutResult,
  now: Date,
) {
  // A verified charge must survive a refusal to issue the receipt. A late
  // checkout link must never overwrite a capture or revive a released hold.
  const key = and(
    eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
    eq(payments.paymentRef, paymentRef),
  );
  return withTransaction(db, async (tx) => {
    const [changed] = await tx
      .update(payments)
      .set({
        checkoutId: result.checkoutId,
        updatedAt: now.toISOString(),
        ...(result.state === "paid" && {
          state: "captured" as const,
          externalRef: result.externalRef,
          settledAt: now.toISOString(),
        }),
      })
      .where(and(key, eq(payments.state, "initiated"), isNull(payments.externalRef)))
      .returning({ id: payments.billPaymentId });
    if (!changed && result.state === "paid") {
      // Keep the release intact. Only reconciliation may act on this money.
      const [late] = await tx
        .update(payments)
        .set({ externalRef: result.externalRef, updatedAt: now.toISOString() })
        .where(
          and(
            key,
            eq(payments.source, "customer"),
            eq(payments.state, "failed"),
            eq(payments.resolutionOutcome, "failed"),
            eq(payments.checkoutId, result.checkoutId),
            isNull(payments.externalRef),
          ),
        )
        .returning({ workingOrderId: payments.workingOrderId });
      if (late) {
        const [order] = await tx
          .select({ orderNumber: workingOrders.orderNumber })
          .from(workingOrders)
          .where(eq(workingOrders.id, late.workingOrderId));
        await recordOnlineIssue(
          tx,
          { raise: recordIncidentOnce, handle: markIncidentHandled },
          { ...late, orderNumber: order!.orderNumber, paymentRef, outcome: "unconfirmed" },
          now,
        );
      }
    }
    return changed;
  });
}

const HOLD_MS = 600_000;

export async function onlinePaymentDue(
  db: Database | Transaction,
  workingOrderId: string,
  now: Date,
) {
  const [first] = await db
    .select({ at: payments.createdAt })
    .from(payments)
    .where(and(eq(payments.workingOrderId, workingOrderId), eq(payments.source, "customer")))
    .orderBy(payments.createdAt)
    .limit(1);
  return first !== undefined && now.getTime() >= Date.parse(first.at) + HOLD_MS;
}

export async function requestCheckoutCancellation(db: Database, id: string, now: Date) {
  await withTransaction(db, (tx) =>
    tx
      .update(payments)
      .set({ cancelRequestedAt: now.toISOString() })
      .where(
        and(
          eq(payments.id, id),
          eq(payments.state, "initiated"),
          isNull(payments.cancelRequestedAt),
        ),
      ),
  );
}

export type CheckoutRelease = { id: string; checkoutId: string; cancelled: boolean };

export async function recoverCheckout(
  provider: PolledPaymentProvider,
  input: CheckoutRequest,
  checkoutId: string | null,
  canRecreate: () => boolean,
  redirectUrl?: string,
) {
  const found = await provider.lookup({ ...input, ...(checkoutId && { checkoutId }) });
  if (found !== null || checkoutId || !canRecreate()) return found;
  // Only an empty lookup by reference permits another create. SumUp rejects a duplicate reference.
  return provider.initiate({ ...input, ...(redirectUrl && { redirectUrl }) });
}

// Only detach network waits. A late reply must not touch the database after stepdown.
async function untilStop<T>(work: Promise<T>, signal?: AbortSignal) {
  if (!signal) return work;
  let stop!: () => void;
  const stopped = new Promise<null>((resolve) => {
    stop = () => resolve(null);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([work, stopped]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export async function checkCheckout(
  deps: CheckoutDeps & Pick<BillPaymentsLoopDeps, "clockUnconfirmed">,
  row: typeof payments.$inferSelect,
  getProvider: () => Promise<PolledPaymentProvider>,
  now: Date,
  stopped: () => boolean,
  signal?: AbortSignal,
): Promise<CheckoutRelease | undefined> {
  if (row.externalRef !== null) return;
  const { db } = deps;
  const due =
    row.cancelRequestedAt !== null || (await onlinePaymentDue(db, row.workingOrderId, now));
  if (due && !row.cancelRequestedAt) await requestCheckoutCancellation(db, row.id, now);
  if (stopped()) return;
  const provider = await getProvider();
  if (stopped() || deps.clockUnconfirmed?.()) return;
  const checkout = await untilStop(
    recoverCheckout(
      provider,
      { paymentRef: row.paymentRef, amount: centsToDecimal(row.amount), currency: "EUR" },
      row.checkoutId,
      () => due && !stopped() && !deps.clockUnconfirmed?.(),
    ),
    signal,
  ).catch((error: unknown) => (stopped() ? null : checkoutFailure(deps, row, error)));
  if (!checkout || stopped()) return;
  const changed = await saveCheckoutResult(db, row.paymentRef, checkout, deps.clock.now().instant);
  if (!changed || checkout.state === "paid") return;
  const key = { id: row.id, checkoutId: checkout.checkoutId };
  if (checkout.state === "expired") return { ...key, cancelled: false };
  if (
    due &&
    !stopped() &&
    !deps.clockUnconfirmed?.() &&
    (await untilStop(provider.cancel(checkout.checkoutId), signal).catch((error: unknown) =>
      stopped() ? null : checkoutFailure(deps, row, error),
    )) === "cancelled"
  )
    return { ...key, cancelled: true };
}

function noReceivedPayment(tx: Transaction) {
  return notExists(
    tx
      .select({ id: billPayments.id })
      .from(billPayments)
      .where(
        and(eq(billPayments.workingOrderId, workingOrders.id), eq(billPayments.state, "received")),
      ),
  );
}

export async function releaseCheckout(tx: Transaction, release: CheckoutRelease, now: Date) {
  const [failed] = await tx
    .update(payments)
    .set({ state: "failed", updatedAt: now.toISOString() })
    .where(
      and(
        eq(payments.id, release.id),
        isNull(payments.externalRef),
        eq(payments.checkoutId, release.checkoutId),
        eq(payments.state, "initiated"),
      ),
    )
    .returning();
  if (!failed) return;
  await recordAttemptResolution(tx, failed, {
    personId: null,
    outcome: "failed",
    cancelledAtProvider: release.cancelled,
    providerStatus: release.cancelled ? null : "EXPIRED",
    resolvedAt: now,
  });
  if (failed.cancelRequestedAt)
    await abandonOrAlert(tx, eq(workingOrders.id, failed.workingOrderId), now);
}

async function abandonOrAlert(tx: Transaction, eligible: SQL, now: Date) {
  const open = and(
    eligible,
    eq(workingOrders.status, "open"),
    eq(workingOrders.source, "customer"),
  );
  await tx
    .update(workingOrders)
    .set({ status: "abandoned" })
    .where(and(open, noReceivedPayment(tx)));
  const blocked = await tx
    .select({ workingOrderId: workingOrders.id, orderNumber: workingOrders.orderNumber })
    .from(workingOrders)
    .where(and(open, not(noReceivedPayment(tx))));
  for (const order of blocked)
    await recordOnlineIssue(
      tx,
      { raise: recordIncidentOnce, handle: markIncidentHandled },
      { ...order, outcome: "received" },
      now,
    );
}

// Early expiry releases the payment immediately. The order can still be retried
// until the original deadline, even when no pending payment remains to poll.
export async function abandonExpiredOrders(tx: Transaction, now: Date) {
  const sameOrder = eq(payments.workingOrderId, workingOrders.id);
  const cutoff = new Date(now.getTime() - HOLD_MS).toISOString();
  await abandonOrAlert(
    tx,
    and(
      exists(
        tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(sameOrder, eq(payments.source, "customer"), lte(payments.createdAt, cutoff))),
      ),
      notExists(
        tx
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(sameOrder, ne(payments.state, "failed"), isNull(payments.reconcileRemediatedAt)),
          ),
      ),
    )!,
    now,
  );
}
