import type { BillPaymentsLoopDeps } from "./bill-payments-loop.js";
import { centsToDecimal } from "@waitron/shared";
import { and, eq, exists, isNull, lte, ne, notExists } from "drizzle-orm";
import { type Database, type Transaction, withTransaction, workingOrders } from "@waitron/db";
import {
  payments,
  type CheckoutRequest,
  type CheckoutResult,
  type PolledPaymentProvider,
  recordAttemptResolution,
} from "@waitron/payments";
import { ONLINE_PAYMENT_PROVIDER } from "@waitron/composition";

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
  const [changed] = await withTransaction(db, (tx) =>
    tx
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
      .where(and(key, eq(payments.state, "initiated")))
      .returning({ id: payments.billPaymentId }),
  );
  return changed;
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
  stopped: () => boolean,
  redirectUrl?: string,
) {
  const found = await provider.lookup({ ...input, ...(checkoutId && { checkoutId }) });
  if (found !== null || checkoutId || stopped()) return found;
  // Only an empty lookup by reference permits another create. SumUp rejects a duplicate reference.
  return provider.initiate({ ...input, ...(redirectUrl && { redirectUrl }) });
}

export async function checkCheckout(
  deps: Pick<BillPaymentsLoopDeps, "db" | "clock" | "clockUnconfirmed">,
  row: typeof payments.$inferSelect,
  provider: PolledPaymentProvider,
  now: Date,
  stopped: () => boolean,
): Promise<CheckoutRelease | undefined> {
  const { db } = deps;
  const due =
    row.cancelRequestedAt !== null || (await onlinePaymentDue(db, row.workingOrderId, now));
  if (due && !row.cancelRequestedAt) await requestCheckoutCancellation(db, row.id, now);
  if (stopped()) return;
  const checkout = await recoverCheckout(
    provider,
    { paymentRef: row.paymentRef, amount: centsToDecimal(row.amount), currency: "EUR" },
    row.checkoutId,
    () => stopped() || !!deps.clockUnconfirmed?.(),
  ).catch(() => null);
  if (!checkout || stopped()) return;
  const changed = await saveCheckoutResult(db, row.paymentRef, checkout, deps.clock.now().instant);
  if (!changed || checkout.state === "paid") return;
  const key = { id: row.id, checkoutId: checkout.checkoutId };
  if (checkout.state === "expired") return { ...key, cancelled: false };
  if (
    due &&
    !stopped() &&
    !deps.clockUnconfirmed?.() &&
    (await provider.cancel(checkout.checkoutId).catch(() => null)) === "cancelled"
  )
    return { ...key, cancelled: true };
}

export async function releaseCheckout(tx: Transaction, release: CheckoutRelease, now: Date) {
  const [failed] = await tx
    .update(payments)
    .set({ state: "failed", updatedAt: now.toISOString() })
    .where(
      and(
        eq(payments.id, release.id),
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
    await tx
      .update(workingOrders)
      .set({ status: "abandoned" })
      .where(and(eq(workingOrders.id, failed.workingOrderId), eq(workingOrders.status, "open")));
}

// Early expiry releases the payment immediately. The order can still be retried
// until the original deadline, even when no pending payment remains to poll.
export async function abandonExpiredOrders(tx: Transaction, now: Date) {
  const sameOrder = eq(payments.workingOrderId, workingOrders.id);
  const cutoff = new Date(now.getTime() - HOLD_MS).toISOString();
  await tx
    .update(workingOrders)
    .set({ status: "abandoned" })
    .where(
      and(
        eq(workingOrders.status, "open"),
        eq(workingOrders.source, "customer"),
        exists(
          tx
            .select({ id: payments.id })
            .from(payments)
            .where(
              and(sameOrder, eq(payments.source, "customer"), lte(payments.createdAt, cutoff)),
            ),
        ),
        notExists(
          tx
            .select({ id: payments.id })
            .from(payments)
            .where(and(sameOrder, ne(payments.state, "failed"))),
        ),
      ),
    );
}
