import { recordCaptureMismatch } from "./capture-mismatch.js";
import { CheckoutAmountMismatch, type CheckoutResult } from "./provider.js";
import { incidents, workingOrders } from "@waitron/db";
import { payments } from "./schema/payments.js";
import { eq, and, isNull } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, centsToDecimal, jobOrigin } from "@waitron/shared";
import type { Origin } from "@waitron/shared";
import "./errors.js";
import { listOpenHolds } from "./holds.js";
import type { OpenHold } from "./holds.js";
import type { IncidentSink } from "./reconcile.js";

const HELD = "payment.reconcile_held";
const PAYMENT_CHECK = jobOrigin("payment_check");

interface HeldAlertIncident {
  id: string;
  params: unknown;
  acknowledgedAt: Date | null;
}

/** Typed structurally so this package keeps `@waitron/core` a DEV dependency; `recordIncidentOnce`,
 * `currentIncidentsOf` and `markIncidentHandled` are assignable to it verbatim. */
export interface HeldAlertSink {
  raise: IncidentSink;
  current(
    tx: Transaction,
    input: { origin: Origin; code: string },
  ): Promise<{ open: HeldAlertIncident | null; lastHandled: HeldAlertIncident | null }>;
  handle(
    tx: Transaction,
    input: { id: string; personId: string | null; handledAt: Date },
  ): Promise<unknown>;
}

/**
 * Keeps one open `payment.reconcile_held` alert naming every held payment. An open alert's params
 * never change, so a changed set replaces it.
 */
export async function refreshHeldAlert(
  tx: Transaction,
  sink: HeldAlertSink,
  input: { now: Date; by: string | null },
): Promise<boolean> {
  const held = await listOpenHolds(tx);
  const { open, lastHandled } = await sink.current(tx, { origin: PAYMENT_CHECK, code: HELD });
  const heldRefs = new Set(held.map((hold) => hold.paymentRef));

  if (held.length === 0) {
    if (open !== null) await handle(tx, sink, open, input);
    return false;
  }
  if (open !== null) {
    if (sameSet(namedRefs(open), heldRefs)) return false;
    await handle(tx, sink, open, input);
    return raise(tx, sink, held, input.now);
  }
  if (lastHandled === null) return raise(tx, sink, held, input.now);
  const handledRefs = namedRefs(lastHandled);
  if ([...heldRefs].some((ref) => !handledRefs.has(ref))) return raise(tx, sink, held, input.now);

  const clock = await readVenueClock(tx);
  // `current` answers a handled incident as `lastHandled`.
  if (businessDayAt(clock, lastHandled.acknowledgedAt!) < businessDayAt(clock, input.now)) {
    return raise(tx, sink, held, input.now);
  }
  return false;
}

async function handle(
  tx: Transaction,
  sink: HeldAlertSink,
  incident: HeldAlertIncident,
  input: { now: Date; by: string | null },
): Promise<void> {
  await sink.handle(tx, { id: incident.id, personId: input.by, handledAt: input.now });
}

function raise(
  tx: Transaction,
  sink: HeldAlertSink,
  held: OpenHold[],
  now: Date,
): Promise<boolean> {
  return sink.raise(tx, {
    origin: PAYMENT_CHECK,
    error: new AppError(HELD, {
      count: held.length,
      payments: held.map((hold) => ({
        paymentRef: hold.paymentRef,
        workingOrderId: hold.workingOrderId,
        ...(hold.bookingId && { bookingId: hold.bookingId }),
        amount: hold.amount,
        providerAmount: hold.providerAmount,
      })),
    }),
    severity: "error",
    detectedAt: now,
  });
}

function namedRefs(incident: HeldAlertIncident): Set<string> {
  const { payments } = incident.params as AppError<typeof HELD>["params"];
  return new Set(payments.map((payment) => payment.paymentRef));
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((ref) => b.has(ref));
}

const ONLINE = "payment.online_attention";
type OnlineIssue = AppError<typeof ONLINE>["params"]["payments"][number];

export async function recordOnlineIssue(
  tx: Transaction,
  sink: Pick<HeldAlertSink, "handle" | "raise">,
  issue: OnlineIssue,
  now: Date,
) {
  const rows = await tx.select().from(incidents).where(eq(incidents.code, ONLINE));
  const entries = (row: (typeof rows)[number]) => row.params.payments as OnlineIssue[];
  const sameIssue = (item: OnlineIssue) =>
    item.workingOrderId === issue.workingOrderId && item.paymentRef === issue.paymentRef;
  // Acknowledging the alert must not make the next expiry pass raise it again.
  if (
    rows.some((row) =>
      entries(row).some(
        (item) =>
          sameIssue(item) &&
          item.outcome === issue.outcome &&
          (item.outcome !== "refused" ||
            issue.outcome !== "refused" ||
            item.amount === issue.amount),
      ),
    )
  )
    return;
  const open = rows.find((row) => row.acknowledgedAt === null);
  if (issue.outcome === "confirmed" && (!open || !entries(open).some(sameIssue))) return;
  const payments = open ? entries(open).filter((item) => !sameIssue(item)) : [];
  if (open) await sink.handle(tx, { id: open.id, personId: null, handledAt: now });
  if (issue.outcome === "received") payments.push(issue);
  else if (issue.outcome !== "confirmed") {
    const prior = rows.flatMap(entries).find((item) => sameIssue(item) && item.transactionCode);
    const code = issue.transactionCode ?? prior?.transactionCode;
    payments.push({ ...issue, transactionCode: code, reference: code ? "code" : "start" } as const);
  }
  if (!payments.length) return;
  await sink.raise(tx, {
    origin: PAYMENT_CHECK,
    error: new AppError(ONLINE, { payments }),
    severity: "error",
    detectedAt: now,
  });
}

export async function saveLateCharge(
  tx: Transaction,
  sink: Pick<HeldAlertSink, "handle" | "raise">,
  provider: string,
  paymentRef: string,
  result: Extract<CheckoutResult, { state: "paid" }> | CheckoutAmountMismatch,
  now: Date,
) {
  // Keep the release intact. Only reconciliation may act on this money.
  const [late] = await tx
    .update(payments)
    .set({ externalRef: result.externalRef, updatedAt: now.toISOString() })
    .where(
      and(
        eq(payments.provider, provider),
        eq(payments.paymentRef, paymentRef),
        eq(payments.source, "customer"),
        eq(payments.state, "failed"),
        eq(payments.resolutionOutcome, "failed"),
        eq(payments.checkoutId, result.checkoutId),
        isNull(payments.externalRef),
      ),
    )
    .returning({
      workingOrderId: payments.workingOrderId,
      requested: payments.amount,
      startedAt: payments.createdAt,
    });
  if (late && late.workingOrderId !== null) {
    if (result instanceof CheckoutAmountMismatch) {
      await recordCaptureMismatch(
        tx,
        sink,
        {
          provider,
          paymentRef,
          workingOrderId: late.workingOrderId,
          externalRef: result.externalRef,
          requestedAmount: centsToDecimal(late.requested),
          reportedAmount: result.amount,
        },
        now,
      );
      return;
    }
    const [order] = await tx
      .select({ orderNumber: workingOrders.orderNumber })
      .from(workingOrders)
      .where(eq(workingOrders.id, late.workingOrderId));
    await recordOnlineIssue(
      tx,
      sink,
      {
        workingOrderId: late.workingOrderId,
        orderNumber: order!.orderNumber,
        paymentRef,
        outcome: "unconfirmed",
        amount: centsToDecimal(late.requested),
        transactionCode: result.transactionCode,
        startedAt: late.startedAt,
      },
      now,
    );
  }
}
