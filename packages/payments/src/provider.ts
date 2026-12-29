// Side-effect only: registers this package's `payment.*` codes on the shared `ErrorParams`
// registry and keeps ./errors.ts reachable from the public barrel (scripts/errors-reachable.test.ts).
import "./errors.js";
import type { Transaction } from "@waitron/db";
import type { Decimal, DeviceOrigin, NodeId, WorkingOrderId } from "@waitron/shared";

/**
 * The lifecycle of one electronic tender, provider-neutral. `attempting` is written before an
 * integrated adapter's network call and resolved after it. `initiated` is a hosted payment minted but
 * not yet paid; the inbound settlement advances it to `captured` or `failed`.
 */
export type PaymentState =
  "attempting" | "captured" | "voided" | "refunded" | "partially_refunded" | "failed" | "initiated";

/** A payment still waiting on its provider: `attempting` until it answers, `initiated` until a
 * hosted payment is paid or expires. */
export const IN_PROGRESS_PAYMENT_STATES = [
  "attempting",
  "initiated",
] as const satisfies readonly PaymentState[];

/**
 * `network_unavailable` is reported but never persisted: it is returned when the network is down, and nothing durable is written.
 */
export type PaymentResultState = PaymentState | "network_unavailable";

export interface ProviderCapabilities {
  partialRefund: boolean;
}

export type ReaderStopResult = "requested" | "unavailable" | "refused" | "unknown";
export type RequestReaderStop = () => Promise<ReaderStopResult>;

export interface CollectParams {
  /** Offered only while this collection has a reader checkout that can be stopped. */
  onReaderCheckout?: (requestStop: RequestReaderStop) => void;
  requestedBy?: string;
  /** The device the payment is started on, written on the provider's `payments` row. */
  origin: DeviceOrigin;
  workingOrderId: WorkingOrderId;
  /** The box starting the payment, written on the provider's `payments` rows as their collection
   * owner. */
  nodeId: NodeId;
  /** Tax-inclusive. Split tender is several `collect` calls against one working order, each with
   * its own amount. */
  amount: Decimal;
  /** The vendor's own id for THIS sale's reader. Supplied per collect so one cached provider serves
   * every reader of a vendor. A server-driven reader provider throws without it; a provider with no
   * server-side reader ignores it. */
  readerRef?: string;
  /** Waitron's `card_readers.id` for this sale's reader, distinct from the vendor's `readerRef`.
   * Written on the provider's rows; the start is refused unless the origin device holds it and no
   * other device has a payment in progress on it. */
  readerId?: string;
  /** A local simulator result selected by the practice UI. The server only forwards this field to
   * the simulator; real payment adapters never receive a browser-selected outcome. */
  simulationOutcome?: "captured" | "declined" | "attempting";
  /** The bill payment this charge is for, absent for a charge of the whole order. Every provider
   * writes it on the first `payments` row it writes for the charge, which is how a pending bill
   * payment is found again from the provider's row after a crash. */
  billPaymentId?: string;
  /** The device profile the route checked this request under. The SumUp and Stripe terminal
   * providers pass it to `insertAttempting`, which refuses `device.profile_changed` if the device
   * has moved to another profile since. */
  deviceProfileId?: string;
}

export interface BookingCollectParams extends Pick<
  CollectParams,
  "origin" | "amount" | "readerRef" | "onReaderCheckout"
> {
  bookingId: string;
  submissionId: string;
  reserve(
    tx: Transaction,
    paymentRef: string,
    readerDispatchedAt?: Date,
  ): Promise<{ replay: boolean; paymentRef: string }>;
}

/**
 * `scheme` is the network as the provider names it (underscores → spaces), NOT a curated set;
 * `authCode` is null when the transaction carries none.
 */
export interface CardDetails {
  scheme: string;
  last4: string;
  entryMode: "contactless" | "chip" | "swipe" | "unknown";
  authCode: string | null;
}

/**
 * `settledAt` feeds `RecordSaleTender.settledAt`: non-null on a `captured` result from `collect`;
 * null on `failed` and `network_unavailable`, where `recordSale` refuses. `paymentRef` is the
 * provider's opaque reference and the key that later associates the payment with the sale.
 */
export interface PaymentResult {
  provider: string;
  paymentRef: string;
  state: PaymentResultState;
  /** The captured total on a successful `collect`, the requested total while pending or failed,
   * the captured total for `void`/`refund`, or the amount refunded for `partialRefund`. */
  amount: Decimal;
  settledAt: Date | null;
  /** Present only on a `captured` result whose provider can supply the card facts. */
  card?: CardDetails;
  /** Staff-facing failure category or provider refusal code; absent when no reason was supplied. */
  failureReason?: string;
}

/** `nextDueAt` is the only field a scheduler needs (null = nothing pending); the counts are for a
 * log line. */
export interface ForwardResult {
  nextDueAt: Date | null;
  forwarded: number;
  declined: number;
  incidentsRaised: number;
}

export interface CardDetailFollowUp {
  outcome: "filled" | "exhausted";
  paymentRef: string;
  attempts: number;
  ageSeconds: number;
}

/** Which payments a box may handle in its provider sweep. */
export interface CollectionOwners {
  /** This box. */
  readonly nodeId: NodeId;
  /** The boxes this box has taken over collection from. */
  readonly takenOverFrom: readonly NodeId[];
  /** Whether payments that name no box are this box's: true only while it is the venue's singleton
   * primary. */
  readonly unowned: boolean;
}

/**
 * What `resolveAbandonedAttempt` did to one `attempting` row. `captured`: the row is now captured,
 * with its settlement time and processor reference. `failed`: the row is now failed and nothing was
 * or can still be charged through it; `cancelledAtProvider` says the processor's own payment is
 * cancelled, so the working order's next card payment must not reuse it. `unknown`: the row is
 * untouched — the processor could not be asked (`unreachable`) or answered something that is
 * neither a charge nor a certain refusal (`ambiguous`, with its own status when it gave one).
 */
export type AbandonedAttemptOutcome =
  | { outcome: "captured" }
  | { outcome: "failed"; cancelledAtProvider: boolean }
  | {
      outcome: "unknown";
      reason: "unreachable" | "ambiguous";
      providerStatus?: string;
    };

/** Who asked for `resolveAbandonedAttempt`. */
export interface AbandonedAttemptAudit {
  personId: string;
}

/** One refund request for part or all of a captured payment, as the caller has already recorded it. */
export interface RefundSend {
  /** The payment's `external_ref`: what the processor's refund addresses. */
  processorRef: string;
  /** The exact amount to give back, never the whole capture unless that is what was asked. */
  amount: Decimal;
  /** Derived from the caller's own refund record, so a resend of the same record carries it again.
   * Ignored by a processor whose refund takes no key. */
  idempotencyKey: string;
  /** The caller's refund record id. A processor whose refund takes metadata carries it there, so
   * `lookupRefund` can find that refund again by it. */
  refundId: string;
}

/** What a refund's evidence says of it: made, not made, or not yet known. */
export type RefundOutcome = "completed" | "failed" | "pending";

export type RefundRefusalReason = "provider_balance_unavailable";

/**
 * The processor's own answer to one refund request, as data; never thrown.
 * - `outcome`: the processor returned its refund record, whose status it maps to an outcome.
 * - `accepted`: the processor took the request and returned no record to read (SumUp's
 *   `201 {}`), so only a lookup can say what became of it.
 * - `refused`: an HTTP refusal. `documented` is true only for a status the processor's own
 *   documentation says means the refund was not made; it settles nothing about an earlier request.
 *   Its optional reason explains this answer and never decides the refund's outcome.
 * - `uncertain`: no answer that says anything — a timeout, a network failure, a server error.
 */
export type RefundAnswer =
  | {
      kind: "outcome";
      outcome: RefundOutcome;
      providerRefundRef: string;
      providerStatus: string;
    }
  | { kind: "accepted" }
  | { kind: "refused"; httpStatus: number; documented: boolean; reason?: RefundRefusalReason }
  | {
      kind: "uncertain";
      reason: "timeout" | "network" | "server_error";
      httpStatus?: number;
    };

export type CompletedRefunds =
  | { kind: "unknown" }
  | {
      kind: "known";
      processorRef: string;
      captured: Decimal;
      refunds: readonly { providerRefundRef: string; amount: Decimal }[];
    };

export interface RefundLookupQuery {
  processorRef: string;
  /** The `RefundSend.refundId` the refund was asked for with. */
  refundId: string;
  amount: Decimal;
  /** When the caller first sent the request, by its own clock. */
  sentAt: Date;
  /** Processor refund ids the caller has already recorded against other refunds of this payment. */
  excludeRefs: readonly string[];
  /** `existingRefundRefs` as read just before the first send; absent when no reading was taken. */
  refsBeforeSend?: readonly string[];
}

/** `ambiguous`: more than one processor refund could be this one, or one could be this one or a
 * refund made before it. `unreachable`: the processor could not be asked. */
export type RefundLookup =
  | { kind: "match"; providerRefundRef: string; outcome: RefundOutcome; providerStatus: string }
  | { kind: "none" }
  | { kind: "ambiguous"; candidates: number }
  | { kind: "unreachable" };

/**
 * A lookup's verdict over the processor refunds that could be this one: `none` for none,
 * `ambiguous` for more than one or for one that is `unattributable` (it may be a refund made before
 * this one), else a `match`.
 */
export function refundLookupOf<T>(
  candidates: readonly T[],
  matchOf: (candidate: T) => {
    providerRefundRef: string;
    outcome: RefundOutcome;
    providerStatus: string;
  },
  unattributable = false,
): RefundLookup {
  if (candidates.length === 0) return { kind: "none" };
  if (candidates.length > 1 || unattributable) {
    return { kind: "ambiguous", candidates: candidates.length };
  }
  return { kind: "match", ...matchOf(candidates[0]!) };
}

/**
 * No method takes a transaction handle, because a database transaction is never held across a
 * network call. A method returning a `PaymentResult` does its own short-transaction bookkeeping, and
 * the caller passes that result into `recordSale` as data; `sendRefund` records nothing and
 * `lookupRefund` only reads.
 *
 * Cash needs no provider: it is recorded directly as a settled tender. `reconcile` lives on
 * `PaymentReconciler` (./reconcile.ts) because the audit is per settlement identity, and a hosted
 * adapter is not a `PaymentProvider` at all.
 */
export interface PaymentProvider {
  readonly provider: string;
  readonly capabilities: ProviderCapabilities;

  /** An uncertain charge stays `attempting`. SumUp's
   * and Stripe's terminal adapters throw `ChargeNotSavedError` (./charge-not-saved.ts) when saving a
   * charge their processor reported fails for a full disk; the on-device Stripe adapter and the
   * simulator do not. */
  collect(params: CollectParams): Promise<PaymentResult>;
  collectBooking?(params: BookingCollectParams): Promise<PaymentResult>;

  /** True if a lookup was attempted, even if the provider gave no answer. Never starts or cancels a charge. */
  checkPayment?(paymentRef: string, now: Date, owners: CollectionOwners): Promise<boolean>;

  /** Resolve uncertain rows owned by this box. Unresolved rows set `nextDueAt`; `forwarded` counts
   * captures and `declined` failures. An aborted pass leaves unasked rows for a later pass. */
  resolvePending(now: Date, owners: CollectionOwners, signal?: AbortSignal): Promise<ForwardResult>;

  /** Fill missing receipt details for recent captures, returning the next retry time, if any. */
  fillMissingCardDetails?(
    owners: CollectionOwners,
    onOutcome: (result: CardDetailFollowUp) => void,
    signal?: AbortSignal,
  ): Promise<Date | null>;

  /** Settle one `attempting` row that nothing in this process is still driving — the caller
   * guarantees that. A `captured` or `failed` outcome
   * records `audit`'s person on the payment in the same transaction that changes the row:
   * the order's next card payment reads that record to know the processor's payment is cancelled.
   * Throws `payment.not_found` when the row is missing or no longer `attempting`. Absent on an
   * adapter that never leaves such a row for a person to resolve. */
  resolveAbandonedAttempt?(
    paymentRef: string,
    now: Date,
    audit: AbandonedAttemptAudit,
  ): Promise<AbandonedAttemptOutcome>;

  /** Reverse a captured payment in full — a same-day void, distinct from a refund. Throws
   * `payment.not_voidable` if the payment is not `captured`. */
  void(ref: string): Promise<PaymentResult>;

  /** Return the full captured amount. */
  refund(ref: string): Promise<PaymentResult>;

  /** Return part of the captured amount. Throws `payment.refund_exceeds_capture` if the running
   * total of refunds would exceed what was captured. */
  partialRefund(ref: string, amount: Decimal): Promise<PaymentResult>;

  /** Ask the processor to refund, recording NOTHING: the caller has written its own record of the
   * attempt before the call and records the outcome after it. Absent on an adapter that offers no
   * such refund. */
  sendRefund?(req: RefundSend): Promise<RefundAnswer>;

  /** Read completed refunds without changing local payment facts or sending money. */
  lookupCompletedRefunds?(processorRef: string): Promise<CompletedRefunds>;

  /** Find a refund `sendRefund` asked for, reading the processor only. */
  lookupRefund?(query: RefundLookupQuery): Promise<RefundLookup>;

  /** The ids of every refund the processor holds against the payment, for the caller to read just
   * before a refund's first send; rejects when the processor cannot say. Present where a refund
   * cannot carry `RefundSend.refundId`, so `lookupRefund` needs it to tell an earlier refund from
   * the one sent. */
  existingRefundRefs?(processorRef: string): Promise<string[]>;

  /** How long after the first send a resend with the same key is still answered with the first
   * request's result rather than refunding again; null when a resend is never safe. Read only where
   * `sendRefund` exists. */
  readonly refundResendWindowMs?: number | null;
}

/**
 * For an OPEN working order. `paymentRef` is the caller's `(provider, payment_ref)` idempotency
 * anchor, so a retried initiate cannot double-insert.
 */
export interface InitiateParams {
  /** The device the payment is started on, written on the provider's `payments` row. */
  origin: DeviceOrigin;
  workingOrderId: WorkingOrderId;
  /** The box starting the payment, written on its `payments` row as the collection owner. */
  nodeId: NodeId;
  amount: Decimal;
  paymentRef: string;
}

/**
 * `ref` echoes the caller's `paymentRef`; `externalRef` is the hosted-payment id, the ONLY
 * identifier the inbound webhook carries and therefore the settle key; `url` is the hosted payment
 * page, however the app presents it.
 */
export interface InitiateResult {
  ref: string;
  externalRef: string;
  url: string;
}

/**
 * A VERIFIED, parsed inbound settlement event. `settled` advances the payment to `captured`,
 * `expired` to `failed`. `amount` is what actually settled.
 */
export interface InboundSettlement {
  provider: string;
  externalRef: string;
  outcome: "settled" | "expired";
  amount: Decimal;
  settledAt: Date;
}

/**
 * The signed-event hosted-payment contract, separate from `PaymentProvider` so synchronous adapters need no
 * `initiate`; an adapter may implement either or both. No method takes a caller transaction:
 * `initiate` does its own short-transaction bookkeeping around its network call, and
 * `verifyAndParse` is a pure verify+decode.
 */
export interface AsyncPaymentProvider {
  readonly provider: string;

  /** Mint a hosted payment and write an `initiated` `payments` row (external_ref = hosted id). */
  initiate(params: InitiateParams): Promise<InitiateResult>;

  /** Verify (signature) + parse a raw inbound event into a neutral settlement. `null` = an event
   * we do not act on; throws on a bad signature. */
  verifyAndParse(payload: string, signature: string): InboundSettlement | null;
}

export interface CheckoutRequest {
  paymentRef: string;
  amount: Decimal;
  currency: string;
}

/** Throw only for a definite refusal to create the current checkout. */
export class CheckoutCreationRefused extends Error {
  constructor(readonly status: number) {
    super("checkout creation refused: HTTP " + status);
    this.name = "CheckoutCreationRefused";
  }
}

/** A charge succeeded, including on recovery of a duplicate. Keep the hold and
 * save externalRef for reconciliation or refund. Never start a new payment. */
export class CheckoutAmountMismatch extends Error {
  constructor(
    readonly checkoutId: string,
    readonly externalRef: string,
    readonly amount: Decimal,
    readonly currency: string,
  ) {
    super("checkout amount mismatch");
    this.name = "CheckoutAmountMismatch";
  }
}

export type CheckoutResult = { checkoutId: string } & (
  | { state: "pending"; url?: string; declined: boolean }
  | { state: "expired" }
  | { state: "paid"; externalRef: string; transactionCode?: string }
);

/** The caller saves the reference before initiating. A lost reply can then be
 * recovered without a checkout ID or a signed event. A decline is still pending.
 * Release only on cancellation, expiry or CheckoutCreationRefused on the first attempt.
 * Keep the hold on all other errors and unresolved cancellations. A refusal during
 * recovery cannot rule out an earlier checkout. */
export interface PolledPaymentProvider {
  readonly provider: string;
  initiate(
    request: CheckoutRequest & { redirectUrl?: string; returnUrl?: string },
  ): Promise<CheckoutResult>;
  lookup(request: CheckoutRequest & { checkoutId?: string }): Promise<CheckoutResult | null>;
  cancel(checkoutId: string): Promise<"cancelled" | "unresolved">;
}
