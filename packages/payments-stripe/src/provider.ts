import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { AppError, compareDecimal, decimal, isAppError, subtractDecimal } from "@waitron/shared";
import type { Decimal } from "@waitron/shared";
import { UNIQUE_VIOLATION, refusalOn, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type {
  AbandonedAttemptAudit,
  AbandonedAttemptOutcome,
  BookingCollectParams,
  CollectParams,
  CollectionOwners,
  ForwardResult,
  CaptureMismatchSink,
  PaymentProvider,
  PaymentResult,
  ProviderCapabilities,
  RefundAnswer,
  RefundLookup,
  RefundLookupQuery,
  RefundSend,
  ReaderStopResult,
} from "@waitron/payments";
import {
  captureAttempting,
  recordCaptureMismatch,
  payments,
  countProviderCancelledResolutions,
  failAttempting,
  getPaymentByRef,
  reserveReaderAttempt,
  listAttempting,
  recordAttemptResolution,
  saveCharge,
  stampAttemptingRef,
} from "@waitron/payments";
import { billPaymentIdempotencyKey, fromMinorUnits, workingOrderIdempotencyKey } from "./client.js";
import type { StripeClient } from "./client.js";
import { stripeReaderStopFailure } from "./stripe-client.js";
import "./errors.js";
import { sendStripeRefund, lookupStripeRefund } from "./refund.js";
import { reverseViaStripe } from "./reverse.js";

interface Activity {
  collecting: Set<string>;
  resolving: Set<string>;
}

// A credential change replaces the provider, while its previous collect can still be running.
const activities = new WeakMap<Database, Activity>();
function activityOf(db: Database): Activity {
  let activity = activities.get(db);
  if (activity === undefined) {
    activity = { collecting: new Set(), resolving: new Set() };
    activities.set(db, activity);
  }
  return activity;
}

const PROVIDER = "stripe";

export async function readerIntentKey(
  tx: Transaction,
  payment:
    | { workingOrderId: string; billPaymentId?: string }
    | { bookingId: string; submissionId: string },
): Promise<string> {
  if ("bookingId" in payment) return `booking_${payment.submissionId}`;
  if (payment.billPaymentId !== undefined) return billPaymentIdempotencyKey(payment.billPaymentId);
  const { workingOrderId } = payment;
  const cancelled = await countProviderCancelledResolutions(tx, {
    provider: PROVIDER,
    workingOrderId,
  });
  return workingOrderIdempotencyKey(workingOrderId, cancelled);
}

const CURRENCY = "eur";
/** Stripe (stripe@23.0.0, `resources/PaymentIntents.d.ts`): "You can cancel a PaymentIntent object when it's
 * in one of these statuses: requires_payment_method, requires_capture, requires_confirmation,
 * requires_action or, in rare cases, processing." */
const CANCELLABLE = new Set([
  "requires_payment_method",
  "requires_capture",
  "requires_confirmation",
  "requires_action",
  "processing",
]);
const EXTERNAL_REF_KEY = { table: "payments", columns: ["provider", "external_ref"] };
const DEFAULT_POLL = {
  maxAttempts: 60,
  intervalMs: 1000,
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
};
const STAFF_STOP_OPTIONS = { timeout: 5_000, maxNetworkRetries: 0 };

type DriveOutcome =
  | { kind: "captured"; settledAt: Date; piId: string; amount: Decimal; tipAmount?: Decimal }
  | { kind: "unknown" }
  | { kind: "failed"; failureReason?: string }
  | { kind: "unclaimed"; claim: "held_elsewhere" | "not_attempting" };

function captureOutcome(
  piId: string,
  intent: Awaited<ReturnType<StripeClient["retrievePaymentIntent"]>>,
): DriveOutcome {
  if (intent.status !== "succeeded") return { kind: "unknown" };
  return {
    kind: "captured",
    settledAt: new Date(),
    piId,
    amount: fromMinorUnits(intent.amountReceived),
    tipAmount: intent.tipAmount === undefined ? undefined : fromMinorUnits(intent.tipAmount),
  };
}

/** Stripe keeps an idempotency key at least this long: "You can remove keys from the system
 * automatically after they're at least 24 hours old. We generate a new request if a key is reused
 * after the original is pruned." (https://docs.stripe.com/api/idempotent_requests, read
 * 2026-09-27). */
const IDEMPOTENCY_KEY_KEPT_MS = 24 * 60 * 60 * 1000;

type Resolution = AbandonedAttemptOutcome & { incidentsRaised?: number; checked?: true };

interface Settle {
  key: { provider: string; paymentRef: string };
  now: Date;
  personId: string | null;
}

export interface StripeTerminalProviderOptions {
  client: StripeClient;
  db: Database;
  captureAlerts: CaptureMismatchSink;
  poll?: { maxAttempts?: number; intervalMs?: number; sleep?: (ms: number) => Promise<void> };
}

/** The row carries its PaymentIntent id before the reader is asked to process it, and a PaymentIntent
 * the row could not claim is never processed. So an `attempting` row with no id never reached a
 * reader, which `resolveAbandonedAttempt` relies on. */
export class StripeTerminalProvider implements PaymentProvider {
  readonly provider = PROVIDER;
  readonly capabilities: ProviderCapabilities = { partialRefund: true };
  readonly refundResendWindowMs = IDEMPOTENCY_KEY_KEPT_MS;
  private readonly poll: Required<NonNullable<StripeTerminalProviderOptions["poll"]>>;

  constructor(private readonly opts: StripeTerminalProviderOptions) {
    this.poll = { ...DEFAULT_POLL, ...opts.poll };
  }

  /** Guard: `scripts/no-bare-transaction.test.ts` refuses a `.transaction(` here. */
  private inTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(this.opts.db, fn);
  }

  collectBooking(params: BookingCollectParams) {
    return this.collect(params);
  }

  async collect(params: CollectParams | BookingCollectParams): Promise<PaymentResult> {
    const paymentRef = randomUUID();
    const activity = activityOf(this.opts.db);
    activity.collecting.add(paymentRef);
    try {
      return await this.collectHeld(params, paymentRef);
    } finally {
      activity.collecting.delete(paymentRef);
    }
  }

  private async collectHeld(
    params: CollectParams | BookingCollectParams,
    paymentRef: string,
  ): Promise<PaymentResult> {
    // Per-collect, not per-provider: one cached provider serves every reader on this vendor.
    if (params.readerRef === undefined)
      throw new Error(
        "stripe collect requires a readerRef (the chosen reader's provider reference)",
      );
    const readerId = params.readerRef;
    const key = { provider: PROVIDER, paymentRef };

    // Commit the attempt before any network call.
    const reservation = await this.inTransaction(async (tx) => {
      const replay = await reserveReaderAttempt(tx, key, params);
      return replay ?? readerIntentKey(tx, params);
    });
    if (typeof reservation !== "string") return reservation;

    const outcome = await this.drive(
      readerId,
      params.amount,
      reservation,
      (piId) => this.stamp(key, piId),
      params.onReaderCheckout,
    );

    if (outcome.kind === "unknown") {
      const row = (await this.inTransaction((tx) => getPaymentByRef(tx, key)))!;
      return {
        provider: PROVIDER,
        paymentRef,
        state: row.state,
        amount: decimal(row.amount),
        settledAt: row.settledAt === null ? null : new Date(row.settledAt),
      };
    }

    if (outcome.kind === "unclaimed") {
      // A row already resolved by someone else stays as they left it.
      if (outcome.claim === "held_elsewhere") {
        await this.inTransaction((tx) => failAttempting(tx, key));
      }
      return {
        provider: PROVIDER,
        paymentRef,
        state: "failed",
        amount: params.amount,
        settledAt: null,
      };
    }
    const save = () =>
      this.inTransaction(async (tx) => {
        const current = await getPaymentByRef(tx, key);
        if (current?.state !== "attempting") return current!;
        if (outcome.kind === "captured") {
          if (
            compareDecimal(outcome.amount, params.amount) !== 0 &&
            !(
              compareDecimal(outcome.amount, params.amount) > 0 &&
              outcome.tipAmount !== undefined &&
              compareDecimal(outcome.tipAmount, subtractDecimal(outcome.amount, params.amount)) ===
                0
            )
          ) {
            await recordCaptureMismatch(
              tx,
              this.opts.captureAlerts,
              {
                ...key,
                ...("bookingId" in params
                  ? { workingOrderId: null, bookingId: params.bookingId }
                  : { workingOrderId: params.workingOrderId }),
                externalRef: outcome.piId,
                requestedAmount: params.amount,
                reportedAmount: outcome.amount,
              },
              outcome.settledAt,
            );
          }
          if (compareDecimal(outcome.amount, decimal("0")) === 0) return failAttempting(tx, key);
          return captureAttempting(tx, {
            ...key,
            settledAt: outcome.settledAt,
            externalRef: outcome.piId,
            amount: outcome.amount,
          });
        }
        return failAttempting(tx, key);
      });
    const row = outcome.kind === "captured" ? await saveCharge(save) : await save();
    return {
      provider: PROVIDER,
      paymentRef,
      state: row.state,
      amount: decimal(row.amount),
      settledAt: row.settledAt === null ? null : new Date(row.settledAt),
      ...(outcome.kind === "failed" &&
      row.state === "failed" &&
      outcome.failureReason !== undefined &&
      outcome.failureReason !== "card_declined"
        ? { failureReason: outcome.failureReason }
        : {}),
    };
  }

  /** `held_elsewhere`: another payment row already carries this PaymentIntent, so it may be live on
   * a reader right now. `not_attempting`: the row was resolved before the stamp landed. */
  private async stamp(
    key: { provider: string; paymentRef: string },
    piId: string,
  ): Promise<"stamped" | "held_elsewhere" | "not_attempting"> {
    try {
      const stamped = await this.inTransaction((tx) =>
        stampAttemptingRef(tx, key, piId, new Date()),
      );
      return stamped ? "stamped" : "not_attempting";
    } catch (error) {
      if (refusalOn(error, UNIQUE_VIOLATION, EXTERNAL_REF_KEY)) return "held_elsewhere";
      throw error;
    }
  }

  async checkPayment(paymentRef: string, now: Date, owners: CollectionOwners): Promise<boolean> {
    return (await this.resolveInactiveAttempt(paymentRef, now, null, owners)).checked === true;
  }

  async resolvePending(
    now: Date,
    owners: CollectionOwners,
    signal?: AbortSignal,
  ): Promise<ForwardResult> {
    const rows = await this.inTransaction((tx) => listAttempting(tx, PROVIDER, owners));
    let forwarded = 0;
    let declined = 0;
    let pending = false;
    let incidentsRaised = 0;
    for (const row of rows) {
      if (signal?.aborted) {
        pending = true;
        break;
      }
      try {
        const result = await this.resolveInactiveAttempt(row.paymentRef, now, null);
        incidentsRaised += result.incidentsRaised ?? 0;
        if (result.outcome === "captured") forwarded++;
        else if (result.outcome === "failed") declined++;
        else pending = true;
      } catch (error) {
        if (!isAppError(error) || error.code !== "payment.not_found") throw error;
      }
    }
    return {
      nextDueAt: pending ? new Date(now.getTime() + 60_000) : null,
      forwarded,
      declined,
      incidentsRaised,
    };
  }

  private async drive(
    readerId: string,
    amount: Decimal,
    idempotencyKey: string,
    claim: (piId: string) => Promise<"stamped" | "held_elsewhere" | "not_attempting">,
    onReaderCheckout: CollectParams["onReaderCheckout"],
  ): Promise<DriveOutcome> {
    let piId: string;
    try {
      const intent = await this.opts.client.createPaymentIntent({
        amount,
        currency: CURRENCY,
        idempotencyKey,
      });
      piId = intent.id;
    } catch {
      return { kind: "failed", failureReason: "reader_unavailable" };
    }

    const claimed = await claim(piId);
    if (claimed !== "stamped") return { kind: "unclaimed", claim: claimed };

    let collecting = true;
    let checkPayment = false;
    let stopMayHaveReachedReader = false;
    let stopInFlight: Promise<ReaderStopResult> | undefined;
    let outcome: DriveOutcome | undefined;
    try {
      await this.opts.client.processPaymentIntent(readerId, piId);
      onReaderCheckout?.(() => {
        if (!collecting) return Promise.resolve("unavailable");
        stopInFlight ??= this.stopReader(readerId, piId, () => collecting).then(
          ({ result, attempted }) => {
            if (result === "requested") checkPayment = true;
            else stopInFlight = undefined;
            stopMayHaveReachedReader ||= attempted && result === "unknown";
            return result;
          },
        );
        return stopInFlight;
      });
      for (let attempt = 0; attempt < this.poll.maxAttempts && !checkPayment; attempt++) {
        const o = await this.opts.client.readerOutcome(readerId);
        if (o.status === "succeeded") {
          outcome = captureOutcome(piId, await this.opts.client.retrievePaymentIntent(piId));
          break;
        }
        if (o.status === "failed") {
          outcome =
            o.failureCode === "connection_error"
              ? { kind: "unknown" }
              : { kind: "failed", failureReason: o.failureCode };
          break;
        }
        checkPayment ||= stopMayHaveReachedReader && o.noAction === true;
        if (!checkPayment) await this.poll.sleep(this.poll.intervalMs);
      }
    } catch {
      outcome = undefined;
    }
    collecting = false;
    // Stripe stops the reader's current action, so keep this attempt live until dispatch ends.
    await stopInFlight;
    if (checkPayment && outcome?.kind !== "captured") {
      try {
        const intent = await this.opts.client.retrievePaymentIntent(piId, STAFF_STOP_OPTIONS);
        return intent.status === "requires_payment_method"
          ? { kind: "failed" }
          : captureOutcome(piId, intent);
      } catch {
        return { kind: "unknown" };
      }
    }
    if (outcome === undefined) await this.stopReader(readerId, piId, () => true);
    return outcome ?? { kind: "unknown" };
  }

  private async stopReader(
    readerId: string,
    piId: string,
    collecting: () => boolean,
  ): Promise<{ result: ReaderStopResult; attempted: boolean }> {
    let attempted = false;
    try {
      const reader = await this.opts.client.readerOutcome(readerId, STAFF_STOP_OPTIONS);
      if (!collecting() || reader.status !== "in_progress" || reader.activePaymentIntentId !== piId)
        return { result: "unavailable", attempted };
      attempted = true;
      await this.opts.client.cancelReaderAction(readerId, STAFF_STOP_OPTIONS);
      return { result: "requested", attempted };
    } catch (error) {
      return { result: stripeReaderStopFailure(error), attempted };
    }
  }

  async resolveAbandonedAttempt(
    paymentRef: string,
    now: Date,
    audit: AbandonedAttemptAudit,
  ): Promise<AbandonedAttemptOutcome> {
    const result = await this.resolveInactiveAttempt(paymentRef, now, audit.personId);
    delete result.incidentsRaised;
    return result;
  }

  private async resolveInactiveAttempt(
    paymentRef: string,
    now: Date,
    personId: string | null,
    lookupOwners?: CollectionOwners,
  ): Promise<Resolution> {
    const activity = activityOf(this.opts.db);
    if (activity.collecting.has(paymentRef) || activity.resolving.has(paymentRef)) {
      return { outcome: "unknown", reason: "ambiguous" };
    }
    activity.resolving.add(paymentRef);
    try {
      return await this.resolveOwnedAttempt(paymentRef, now, personId, lookupOwners);
    } finally {
      activity.resolving.delete(paymentRef);
    }
  }

  private async resolveOwnedAttempt(
    paymentRef: string,
    now: Date,
    personId: string | null,
    lookupOwners?: CollectionOwners,
  ): Promise<Resolution> {
    const key = { provider: PROVIDER, paymentRef };
    const settle = { key, now, personId };
    if (lookupOwners !== undefined) {
      const [lookup] = await this.inTransaction((tx) =>
        listAttempting(tx, PROVIDER, lookupOwners, paymentRef),
      );
      if (lookup?.externalRef == null) return { outcome: "unknown", reason: "ambiguous" };
      const intent = await this.readIntent(lookup.externalRef);
      return intent === undefined
        ? { outcome: "unknown", reason: "unreachable", checked: true }
        : { ...(await this.settleFrom(settle, lookup.amount, intent)), checked: true };
    }
    const row = await this.inTransaction((tx) => getPaymentByRef(tx, key));
    if (row?.state !== "attempting") throw new AppError("payment.not_found", key);
    if (row.externalRef === null) {
      return this.resolveRow(settle, { outcome: "failed", cancelledAtProvider: false }, null);
    }
    const piId = row.externalRef;
    const first = await this.readIntent(piId);
    if (first === undefined) return { outcome: "unknown", reason: "unreachable" };
    if (!CANCELLABLE.has(first.status)) return this.settleFrom(settle, row.amount, first);

    try {
      await this.opts.client.cancelPaymentIntent(piId);
    } catch {
      // The re-read below decides, whether or not the cancel went through.
    }
    const after = await this.readIntent(piId);
    if (after === undefined) return { outcome: "unknown", reason: "unreachable" };
    return this.settleFrom(settle, row.amount, after);
  }

  private async readIntent(
    piId: string,
  ): Promise<
    { id: string; status: string; amountReceived: number; tipAmount?: number } | undefined
  > {
    try {
      return await this.opts.client.retrievePaymentIntent(piId);
    } catch {
      return undefined;
    }
  }

  /** A `canceled` PaymentIntent counts as cancelled at the provider whoever cancelled it: either way
   * the order's key must move on (`workingOrderIdempotencyKey`). Any status still awaiting the card
   * here is one a cancel did not move, so it stays unknown. */
  private async settleFrom(
    settle: Settle,
    amount: string,
    intent: { id: string; status: string; amountReceived: number; tipAmount?: number },
  ): Promise<Resolution> {
    if (intent.status === "succeeded") {
      return this.resolveRow(
        settle,
        {
          outcome: "captured",
          externalRef: intent.id,
          amount: fromMinorUnits(intent.amountReceived),
          requestedAmount: decimal(amount),
          tipAmount: intent.tipAmount === undefined ? undefined : fromMinorUnits(intent.tipAmount),
        },
        intent.status,
      );
    }
    if (intent.status === "canceled") {
      return this.resolveRow(
        settle,
        { outcome: "failed", cancelledAtProvider: true },
        intent.status,
      );
    }
    return Promise.resolve({
      outcome: "unknown",
      reason: "ambiguous",
      providerStatus: intent.status,
    });
  }

  private async resolveRow(
    { key, now, personId }: Settle,
    resolved:
      | {
          outcome: "captured";
          externalRef: string;
          amount: Decimal;
          requestedAmount: Decimal;
          tipAmount?: Decimal;
        }
      | { outcome: "failed"; cancelledAtProvider: boolean },
    providerStatus: string | null,
  ): Promise<Resolution> {
    return this.inTransaction(async (tx) => {
      const row = await getPaymentByRef(tx, key);
      if (row?.state !== "attempting") throw new AppError("payment.not_found", key);
      let incidentsRaised = 0;
      const captured =
        resolved.outcome === "captured" && compareDecimal(resolved.amount, decimal("0")) > 0;
      if (resolved.outcome === "captured") {
        const extra = subtractDecimal(resolved.amount, resolved.requestedAmount);
        const expectedTip =
          compareDecimal(extra, decimal("0")) > 0 &&
          resolved.tipAmount !== undefined &&
          compareDecimal(extra, resolved.tipAmount) === 0;
        if (compareDecimal(resolved.amount, resolved.requestedAmount) !== 0 && !expectedTip) {
          const [payment] = await tx
            .select({ workingOrderId: payments.workingOrderId, bookingId: payments.bookingId })
            .from(payments)
            .where(eq(payments.id, row.id));
          if (
            await recordCaptureMismatch(
              tx,
              this.opts.captureAlerts,
              {
                ...key,
                workingOrderId: payment!.workingOrderId,
                ...(payment!.bookingId && { bookingId: payment!.bookingId }),
                externalRef: resolved.externalRef,
                requestedAmount: resolved.requestedAmount,
                reportedAmount: resolved.amount,
              },
              now,
            )
          )
            incidentsRaised++;
        }
      }
      if (resolved.outcome === "captured" && captured) {
        await captureAttempting(tx, {
          ...key,
          settledAt: now,
          externalRef: resolved.externalRef,
          amount: resolved.amount,
        });
      } else {
        await failAttempting(tx, key);
      }
      const outcome = captured ? ("captured" as const) : ("failed" as const);
      const cancelledAtProvider = resolved.outcome === "failed" && resolved.cancelledAtProvider;
      await recordAttemptResolution(tx, key, {
        personId,
        outcome,
        cancelledAtProvider,
        providerStatus,
        resolvedAt: now,
      });
      return {
        ...(outcome === "captured" ? { outcome } : { outcome, cancelledAtProvider }),
        ...(incidentsRaised === 0 ? {} : { incidentsRaised }),
      };
    });
  }

  sendRefund(req: RefundSend): Promise<RefundAnswer> {
    return sendStripeRefund(this.opts.client, req, "bill_payment_refund_id");
  }

  lookupRefund(query: RefundLookupQuery): Promise<RefundLookup> {
    return lookupStripeRefund(this.opts.client, query, "bill_payment_refund_id");
  }

  private reverse(kind: "void" | "refund", ref: string, amount?: Decimal): Promise<PaymentResult> {
    return reverseViaStripe(this.opts.db, this.opts.client, PROVIDER, ref, kind, amount);
  }

  void(ref: string): Promise<PaymentResult> {
    return this.reverse("void", ref);
  }
  refund(ref: string): Promise<PaymentResult> {
    return this.reverse("refund", ref);
  }
  partialRefund(ref: string, amount: Decimal): Promise<PaymentResult> {
    return this.reverse("refund", ref, amount);
  }
}
