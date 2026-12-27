import { endedGuestVisit } from "./guest-visit.js";
import { perDatabase, claimLive } from "./live-in-process.js";
import type { BillPaymentsLoopDeps } from "./bill-payments-loop.js";
import type { findSubmission } from "./bill-payments.js";
import { markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { businessDayAt, centsToDecimal } from "@waitron/shared";
import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  type Database,
  type Transaction,
  withTransaction,
  guestTableOrders,
  readVenueClock,
  collectionSchedule,
  billPayments,
  workingOrders,
} from "@waitron/db";
import {
  payments,
  CheckoutAmountMismatch,
  CheckoutCreationRefused,
  recordCaptureMismatch,
  recordOnlineIssue,
  saveLateCharge,
  type CheckoutRequest,
  type CheckoutResult,
  type PolledPaymentProvider,
  recordAttemptResolution,
} from "@waitron/payments";
import { ONLINE_PAYMENT_PROVIDER } from "@waitron/composition";

export function matchingPayment(
  previous: Awaited<ReturnType<typeof findSubmission>>,
  workingOrderId: string,
  print: string,
) {
  const row = previous.payment;
  return row?.source === "customer" &&
    row.workingOrderId === workingOrderId &&
    row.fingerprint === print
    ? row
    : undefined;
}

type CheckoutDeps = Pick<BillPaymentsLoopDeps, "db" | "clock" | "log">;

export async function checkoutFailure(
  deps: CheckoutDeps,
  row: typeof payments.$inferSelect,
  error: unknown,
) {
  if (!(error instanceof CheckoutAmountMismatch)) {
    deps.log?.("warn", "payment.checkout_failed", {
      paymentRef: row.paymentRef,
      ...(error instanceof CheckoutCreationRefused ? { status: error.status } : undefined),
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
    if (!saved)
      await saveLateCharge(
        tx,
        { raise: recordIncidentOnce, handle: markIncidentHandled },
        row.provider,
        row.paymentRef,
        error,
        now,
      );
    else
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

const checkouts = new WeakMap<Database, Map<string, { declined: boolean; url: string | null }>>();

export function checkoutUrl(db: Database, paymentRef: string) {
  return checkouts.get(db)?.get(paymentRef)?.url ?? null;
}

export function checkoutDeclined(db: Database, paymentRef: string) {
  return checkouts.get(db)?.get(paymentRef)?.declined ?? false;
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
  const saved = await withTransaction(db, async (tx) => {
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
      .returning({ id: payments.billPaymentId, stopping: payments.cancelRequestedAt });
    if (!changed && result.state === "paid") {
      await saveLateCharge(
        tx,
        { raise: recordIncidentOnce, handle: markIncidentHandled },
        ONLINE_PAYMENT_PROVIDER,
        paymentRef,
        result,
        now,
      );
    }
    return changed;
  });
  if (saved && result.state === "pending") {
    const refs = checkouts.get(db) ?? new Map<string, { declined: boolean; url: string | null }>();
    const previous = refs.get(paymentRef);
    refs.set(paymentRef, {
      declined: result.declined || previous?.declined === true,
      url: result.url ?? previous?.url ?? null,
    });
    checkouts.set(db, refs);
  } else if (saved) checkouts.get(db)?.delete(paymentRef);
  return saved;
}

export const ONLINE_PAYMENT_HOLD_MS = 600_000;

function scheduled(db: Database | Transaction) {
  return exists(
    db
      .select({ id: collectionSchedule.orderId })
      .from(collectionSchedule)
      .where(eq(collectionSchedule.orderId, workingOrders.id)),
  );
}

function paymentDue(db: Database | Transaction, now: Date, paymentId?: string) {
  const cutoff = new Date(now.getTime() - ONLINE_PAYMENT_HOLD_MS).toISOString();
  return or(
    and(lte(workingOrders.trustedOpenedAt, cutoff), scheduled(db)),
    and(
      not(scheduled(db)),
      exists(
        db
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(
              eq(payments.workingOrderId, workingOrders.id),
              eq(payments.source, "customer"),
              // Collection holds the order. A table holds only the current checkout.
              or(isNull(workingOrders.partyId), paymentId ? eq(payments.id, paymentId) : undefined),
              lte(payments.createdAt, cutoff),
            ),
          ),
      ),
    ),
  )!;
}

// A takeover changes who controls the bill, not which payment the guest already started.
export async function linkApprovedPayment(tx: Transaction, orderId: string, paymentId: string) {
  await tx
    .update(guestTableOrders)
    .set({ pending: sql`json_set(${guestTableOrders.pending}, '$.billPaymentId', ${paymentId})` })
    .where(eq(guestTableOrders.submissionId, orderId));
}

export const approvedCheckout = sql`(select ${guestTableOrders.pending}
  from ${guestTableOrders} where ${guestTableOrders.acceptedBillId} = ${billPayments.workingOrderId}
  and ${guestTableOrders.pending} ->> '$.billPaymentId' = ${billPayments.id})`.mapWith(
  guestTableOrders.pending,
);

export function stopTime({
  createdAt,
  approvedCheckout: approved,
}: {
  createdAt: string;
  approvedCheckout: typeof guestTableOrders.$inferSelect.pending;
}) {
  if (approved) return null;
  return new Date(Date.parse(createdAt) + ONLINE_PAYMENT_HOLD_MS).toISOString();
}

export async function onlinePaymentDue(
  db: Database | Transaction,
  workingOrderId: string,
  now: Date,
  paymentId?: string,
) {
  if (paymentId) {
    const [row] = await db
      .select({ pending: approvedCheckout, createdAt: payments.createdAt })
      .from(payments)
      .innerJoin(billPayments, eq(payments.billPaymentId, billPayments.id))
      .where(and(eq(payments.id, paymentId), eq(payments.workingOrderId, workingOrderId)));
    if (row?.pending) {
      const clock = await readVenueClock(db);
      return (
        businessDayAt(clock, new Date(row.createdAt)) !== businessDayAt(clock, now) ||
        (await endedGuestVisit(db, row.pending.visit, now.getTime()))
      );
    }
  }
  const [due] = await db
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(and(eq(workingOrders.id, workingOrderId), paymentDue(db, now, paymentId)));
  return due !== undefined;
}

export function requestStaffCancellation(
  db: Database,
  billId: string,
  paymentId: string,
  now: Date,
) {
  return withTransaction(db, async (tx) => {
    const stopped = await tx
      .update(payments)
      .set({
        cancelRequestedAt: sql`coalesce(${payments.cancelRequestedAt}, ${now.toISOString()})`,
      })
      .where(
        and(
          eq(payments.billPaymentId, paymentId),
          eq(payments.workingOrderId, billId),
          eq(payments.source, "customer"),
          eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
          eq(payments.state, "initiated"),
        ),
      )
      .returning({ id: payments.id })
      .get();
    if (!stopped) return false;
    await tx
      .update(guestTableOrders)
      .set({ reason: "staff" })
      .where(and(eq(guestTableOrders.acceptedBillId, billId), isNotNull(guestTableOrders.pending)));
    return true;
  });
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

const creating = perDatabase(() => new Set<string>());

export async function whileCreating<T>(db: Database, ref: string, work: () => Promise<T>) {
  const live = creating(db);
  if (live.has(ref)) return null;
  const done = claimLive(live, ref);
  try {
    return await work();
  } finally {
    done();
  }
}

export async function recoverCheckout(
  db: Database,
  provider: PolledPaymentProvider,
  input: CheckoutRequest,
  checkoutId: string | null,
  canRecreate: () => boolean,
  redirectUrl?: string,
) {
  const found = await provider.lookup({ ...input, ...(checkoutId && { checkoutId }) });
  if (found !== null || checkoutId || !canRecreate()) return found;
  // Only an empty lookup by reference permits another create. SumUp rejects a duplicate reference.
  return whileCreating(db, input.paymentRef, async () => {
    // A first refusal or a capture may have committed while the lookup was in flight.
    const [current] = await db
      .select({ id: payments.id })
      .from(payments)
      .where(
        and(
          eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
          eq(payments.paymentRef, input.paymentRef),
          eq(payments.state, "initiated"),
          isNull(payments.checkoutId),
          isNull(payments.externalRef),
          redirectUrl ? isNull(payments.cancelRequestedAt) : undefined,
        ),
      );
    if (!current || !canRecreate()) return null;
    return provider.initiate({ ...input, ...(redirectUrl && { redirectUrl }) });
  });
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
    row.cancelRequestedAt !== null || (await onlinePaymentDue(db, row.workingOrderId, now, row.id));
  if (due && !row.cancelRequestedAt) await requestCheckoutCancellation(db, row.id, now);
  if (stopped()) return;
  const provider = await getProvider();
  if (stopped() || deps.clockUnconfirmed?.()) return;
  const checkout = await untilStop(
    recoverCheckout(
      db,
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
  ) {
    checkouts.get(db)?.delete(row.paymentRef);
    return { ...key, cancelled: true };
  }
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

export async function releaseCheckout(
  tx: Transaction,
  release: CheckoutRelease | { id: string; checkoutId: null; cancelled: false },
  now: Date,
) {
  const [failed] = await tx
    .update(payments)
    .set({ state: "failed", updatedAt: now.toISOString() })
    .where(
      and(
        eq(payments.id, release.id),
        isNull(payments.externalRef),
        release.checkoutId === null
          ? isNull(payments.checkoutId)
          : eq(payments.checkoutId, release.checkoutId),
        eq(payments.state, "initiated"),
      ),
    )
    .returning();
  if (!failed) return false;
  await recordAttemptResolution(tx, failed, {
    personId: null,
    outcome: "failed",
    cancelledAtProvider: release.cancelled,
    providerStatus: release.cancelled || release.checkoutId === null ? null : "EXPIRED",
    resolvedAt: now,
  });
  if (failed.cancelRequestedAt)
    await abandonOrAlert(
      tx,
      and(eq(workingOrders.id, failed.workingOrderId), not(scheduled(tx)))!,
      now,
    );
  return true;
}

async function abandonOrAlert(tx: Transaction, eligible: SQL, now: Date) {
  const open = and(
    eligible,
    isNull(workingOrders.partyId),
    // Moving a table bill to the counter clears its party but keeps its phone payments.
    notExists(
      tx
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(
          and(eq(billPayments.workingOrderId, workingOrders.id), isNotNull(billPayments.phoneId)),
        ),
    ),
    eq(workingOrders.status, "open"),
    eq(workingOrders.source, "customer"),
  );
  const ended = await tx
    .update(workingOrders)
    .set({ status: "abandoned" })
    .where(and(open, noReceivedPayment(tx)))
    .returning({ id: workingOrders.id });
  if (ended.length)
    await tx
      .update(collectionSchedule)
      .set({ name: "", email: "" })
      .where(
        inArray(
          collectionSchedule.orderId,
          ended.map(({ id }) => id),
        ),
      );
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

export function expiredOrder(tx: Transaction, now: Date) {
  return and(releasableOrder(tx), paymentDue(tx, now))!;
}

export async function leaveCollection(tx: Transaction, id: string, now: Date) {
  await abandonOrAlert(tx, and(eq(workingOrders.id, id), releasableOrder(tx))!, now);
}

function releasableOrder(tx: Transaction) {
  return and(
    eq(workingOrders.beforeRestore, false),
    notExists(
      tx
        .select({ id: payments.id })
        .from(payments)
        .where(
          and(
            eq(payments.workingOrderId, workingOrders.id),
            ne(payments.state, "failed"),
            isNull(payments.reconcileRemediatedAt),
          ),
        ),
    ),
  )!;
}

// Early expiry releases the payment immediately. The order can still be retried
// until the original deadline, even when no pending payment remains to poll.
export async function abandonExpiredOrders(tx: Transaction, now: Date) {
  await abandonOrAlert(tx, expiredOrder(tx, now), now);
}
