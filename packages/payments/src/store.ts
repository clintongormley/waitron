import { and, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  sumDecimals,
} from "@waitron/shared";
import type { Decimal, DeviceOrigin, NodeId, OrderOrigin } from "@waitron/shared";
import type { Database, Transaction } from "@waitron/db";
import { devices, nowIso, workingOrders } from "@waitron/db";
import "./errors.js";
import { payments } from "./schema/payments.js";
import { reconciliationRuns } from "./schema/reconciliation-runs.js";
import { paymentRefunds } from "./schema/payment-refunds.js";
import { readerHeldBy, readerPaymentInProgress } from "./device-readers.js";
import type { OtherCardMachineDestination } from "./settings.js";
import type { CardDetails, CollectionOwners, PaymentState } from "./provider.js";

/** `amount` is the exact decimal for the column's count of cents, never a float. */
export interface PaymentRow {
  id: string;
  state: PaymentState;
  amount: string;
  saleId: string | null;
  settledAt: string | null;
  externalRef: string | null;
  cardScheme: string | null;
  cardLast4: string | null;
  cardEntryMode: string | null;
  cardAuthCode: string | null;
}

interface Key {
  provider: string;
  paymentRef: string;
}

type ReaderOwner =
  | { workingOrderId: string; bookingId?: never; bookingDocument?: never; submissionId?: never }
  | {
      workingOrderId?: never;
      bookingId: string;
      bookingDocument: NonNullable<typeof payments.$inferSelect.bookingDocument>;
      submissionId: string;
      billPaymentId?: never;
    };

interface NewPayment {
  requestedBy?: string;
  /** The device the payment was started on. */
  origin: DeviceOrigin;
  workingOrderId: string;
  /** The box that started the payment: its collection owner. */
  nodeId: NodeId;
  provider: string;
  paymentRef: string;
  amount: Decimal;
  readerDispatchedAt?: Date;
  externalRef?: string;
  externalProvider?: OtherCardMachineDestination;
  externalMachine?: string;
  card?: CardDetails;
  /** The bill payment this attempt charges for; absent for a payment of a whole order. */
  billPaymentId?: string;
  /** Waitron's `card_readers.id` the payment runs on; absent when no reader is named. */
  readerId?: string;
}

/** The storage boundary: a money column counts whole cents, and nothing above this sees a count. */
function withDecimalAmount<T extends { amount: number }>(
  row: T,
): Omit<T, "amount"> & { amount: Decimal } {
  return { ...row, amount: centsToDecimal(row.amount) };
}

const PAYMENT_COLUMNS = {
  id: payments.id,
  state: payments.state,
  amount: payments.amount,
  saleId: payments.saleId,
  settledAt: payments.settledAt,
  externalRef: payments.externalRef,
  cardScheme: payments.cardScheme,
  cardLast4: payments.cardLast4,
  cardEntryMode: payments.cardEntryMode,
  cardAuthCode: payments.cardAuthCode,
};

type CustomerPayment = Pick<
  NewPayment,
  "workingOrderId" | "nodeId" | "provider" | "paymentRef" | "amount"
> & {
  origin: Extract<OrderOrigin, { source: "customer" }>;
  billPaymentId: string;
};

export type CapturedOrigin =
  DeviceOrigin | { readonly source: "demo_seed"; readonly deviceId: null };

async function insertPayment(
  tx: Transaction,
  params: Omit<NewPayment, "origin" | "workingOrderId"> &
    ReaderOwner & { origin: CapturedOrigin | CustomerPayment["origin"] },
  state: PaymentState,
  settledAt: string | null,
): Promise<void> {
  await tx.insert(payments).values({
    source: params.origin.source,
    deviceId: params.origin.deviceId,
    workingOrderId: params.workingOrderId,
    bookingId: params.bookingId,
    bookingSubmissionId: params.submissionId,
    bookingDocument: params.bookingDocument,
    requestedBy: params.requestedBy ?? null,
    nodeId: params.nodeId,
    provider: params.provider,
    paymentRef: params.paymentRef,
    amount: decimalToCents(params.amount),
    readerDispatchedAt: params.readerDispatchedAt?.toISOString(),
    externalRef: params.externalRef ?? null,
    externalProvider: params.externalProvider ?? null,
    externalMachine: params.externalMachine ?? null,
    cardScheme: params.card?.scheme ?? null,
    cardLast4: params.card?.last4 ?? null,
    cardEntryMode: params.card?.entryMode ?? null,
    cardAuthCode: params.card?.authCode ?? null,
    billPaymentId: params.billPaymentId ?? null,
    readerId: params.readerId ?? null,
    state,
    settledAt,
  });
}

export async function insertCapturedPayment(
  tx: Transaction,
  params: Omit<NewPayment, "origin"> & { origin: CapturedOrigin; settledAt: Date },
): Promise<void> {
  await insertPayment(tx, params, "captured", params.settledAt.toISOString());
}

/** Persisted so a declined attempt still leaves an audit record. The type forbids an
 * `externalRef`: a failed attempt never settled on a terminal. */
export async function insertFailedPayment(
  tx: Transaction,
  params: Omit<NewPayment, "externalRef">,
): Promise<void> {
  await insertPayment(tx, params, "failed", null);
}

/**
 * Refuses a payment start on `readerId` unless the origin device holds it and no other device has a
 * payment in progress on it.
 * No reader named passes. Run in the transaction that writes the
 * payment's first row, so a takeover and a start cannot both commit.
 */
export async function assertReaderStartable(
  tx: Transaction,
  origin: DeviceOrigin,
  readerId: string | undefined,
): Promise<void> {
  if (readerId === undefined) return;
  if ((await readerHeldBy(tx, readerId)) !== origin.deviceId) {
    throw new AppError("reader.not_held", { readerId });
  }
  if (await readerPaymentInProgress(tx, readerId, origin.deviceId)) {
    throw new AppError("reader.payment_in_progress", { readerId });
  }
}

/** Committed BEFORE a provider's network call, so a crash mid-network leaves a recoverable row and
 * the `payment_ref` is already claimed. Resolved by `captureAttempting`/`failAttempting`. A named
 * reader is checked by {@link assertReaderStartable}, after the profile. */
export async function insertAttempting(
  tx: Transaction,
  params: Omit<NewPayment, "workingOrderId"> &
    ReaderOwner & {
      /** The profile the route checked the request under; the attempt is refused
       * `device.profile_changed` if the device is no longer on it. */
      deviceProfileId?: string;
    },
): Promise<void> {
  if (params.deviceProfileId !== undefined) {
    const [device] = await tx
      .select({ deviceProfileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, params.origin.deviceId));
    if (device?.deviceProfileId !== params.deviceProfileId) {
      throw new AppError("device.profile_changed", {});
    }
  }
  await assertReaderStartable(tx, params.origin, params.readerId);
  await insertPayment(tx, params, "attempting", null);
}

/** Matches only a row still `attempting`; otherwise throws `payment.not_found`. */
export async function captureAttempting(
  tx: Transaction,
  params: Key & {
    settledAt: Date;
    externalRef: string;
    card?: CardDetails;
    amount?: Decimal;
    /** See `payments.provider_checkout_started_at`. */
    checkoutStartedAt?: Date;
  },
): Promise<PaymentRow> {
  return resolveAttempting(tx, params, "captured", {
    settledAt: params.settledAt.toISOString(),
    checkoutStartedAt: params.checkoutStartedAt?.toISOString(),
    externalRef: params.externalRef,
    card: params.card,
    amount: params.amount,
  });
}

/** Matches only a row still `attempting`; otherwise throws `payment.not_found`. */
export async function failAttempting(tx: Transaction, params: Key): Promise<PaymentRow> {
  return resolveAttempting(tx, params, "failed", {});
}

async function resolveAttempting(
  tx: Transaction,
  params: Key,
  state: "captured" | "failed",
  extra: {
    settledAt?: string;
    checkoutStartedAt?: string;
    externalRef?: string;
    card?: CardDetails;
    amount?: Decimal;
  },
): Promise<PaymentRow> {
  const [row] = await tx
    .update(payments)
    .set({
      state,
      amount: extra.amount === undefined ? undefined : decimalToCents(extra.amount),
      requestedAmount: sql`${payments.amount}`,
      settledAt: extra.settledAt ?? null,
      providerCheckoutStartedAt: extra.checkoutStartedAt ?? null,
      externalRef: extra.externalRef ?? null,
      cardScheme: extra.card?.scheme ?? null,
      cardLast4: extra.card?.last4 ?? null,
      cardEntryMode: extra.card?.entryMode ?? null,
      cardAuthCode: extra.card?.authCode ?? null,
      updatedAt: nowIso(),
    })
    .where(and(keyWhere(params), eq(payments.state, "attempting")))
    .returning(PAYMENT_COLUMNS);
  if (row === undefined) {
    throw new AppError("payment.not_found", {
      provider: params.provider,
      paymentRef: params.paymentRef,
    });
  }
  return withDecimalAmount(row);
}

/** Reverse a captured payment in full, recording no refund row. Only from `captured`; otherwise
 * throws `payment.not_voidable`. */
export async function recordVoid(tx: Transaction, params: Key): Promise<PaymentRow> {
  const row = await requireRow(tx, params);
  if (row.state !== "captured") {
    throw new AppError("payment.not_voidable", { paymentRef: params.paymentRef, state: row.state });
  }
  await tx.update(payments).set({ state: "voided", updatedAt: nowIso() }).where(keyWhere(params));
  return { ...row, state: "voided" };
}

/** Refundable from `captured` or `partially_refunded`, else `payment.not_refundable`; throws
 * `payment.refund_exceeds_capture` if the running total of refunds would exceed the capture. */
export async function recordRefund(
  tx: Transaction,
  params: Key & { amount: Decimal; authorizedBy?: string; providerRefundRef?: string; at?: Date },
): Promise<PaymentRow> {
  const row = await requireRow(tx, params);
  if (row.state !== "captured" && row.state !== "partially_refunded") {
    throw new AppError("payment.not_refundable", {
      paymentRef: params.paymentRef,
      state: row.state,
    });
  }
  const prior = await tx
    .select({ amount: paymentRefunds.amount })
    .from(paymentRefunds)
    .where(and(eq(paymentRefunds.paymentId, row.id), eq(paymentRefunds.state, "succeeded")));
  const alreadyRefunded = sumDecimals(prior.map((r) => centsToDecimal(r.amount)));
  const afterThis = addDecimal(alreadyRefunded, params.amount);
  const captured = decimal(row.amount);
  if (compareDecimal(afterThis, captured) > 0) {
    throw new AppError("payment.refund_exceeds_capture", {
      paymentRef: params.paymentRef,
      captured,
      requested: params.amount,
      alreadyRefunded,
    });
  }
  await tx.insert(paymentRefunds).values({
    paymentId: row.id,
    amount: decimalToCents(params.amount),
    state: "succeeded",
    authorizedBy: params.authorizedBy ?? null,
    providerRefundRef: params.providerRefundRef ?? null,
    ...(params.at === undefined ? {} : { createdAt: params.at.toISOString() }),
  });
  const state: PaymentState =
    compareDecimal(afterThis, captured) === 0 ? "refunded" : "partially_refunded";
  await tx.update(payments).set({ state, updatedAt: nowIso() }).where(keyWhere(params));
  return { ...row, state };
}

/** A refund the processor REFUSED. The payment's state is unchanged and `recordRefund`'s balance
 * sum excludes this row, so a later refund of the same amount is still allowed. */
export async function recordFailedRefund(
  tx: Transaction,
  params: Key & { amount: Decimal; authorizedBy?: string },
): Promise<void> {
  const row = await getPaymentByRef(tx, params);
  if (row === undefined) {
    throw new AppError("payment.not_found", {
      provider: params.provider,
      paymentRef: params.paymentRef,
    });
  }
  await tx.insert(paymentRefunds).values({
    paymentId: row.id,
    amount: decimalToCents(params.amount),
    state: "failed",
    authorizedBy: params.authorizedBy ?? null,
  });
}

/** Call inside the sale's own transaction, so the association commits with the sale. Write-once: a
 * payment that already has a `sale_id` throws `payment.already_associated` and is never re-pointed. */
export async function associatePaymentWithSale(
  tx: Transaction,
  params: Key & { saleId: string; readerId?: string },
): Promise<void> {
  const [row] = await tx
    .update(payments)
    .set({
      saleId: params.saleId,
      ...(params.readerId === undefined
        ? {}
        : { readerId: sql`coalesce(${payments.readerId}, ${params.readerId})` }),
      updatedAt: nowIso(),
    })
    .where(and(keyWhere(params), isNull(payments.saleId)))
    .returning({ id: payments.id });
  if (row === undefined) {
    const existing = await getPaymentByRef(tx, params);
    if (existing === undefined) {
      throw new AppError("payment.not_found", {
        provider: params.provider,
        paymentRef: params.paymentRef,
      });
    }
    throw new AppError("payment.already_associated", {
      paymentRef: params.paymentRef,
      saleId: existing.saleId,
    });
  }
}

export async function getPaymentByRef(
  tx: Transaction,
  params: Key,
): Promise<PaymentRow | undefined> {
  const [row] = await tx.select(PAYMENT_COLUMNS).from(payments).where(keyWhere(params));
  return row === undefined ? undefined : withDecimalAmount(row);
}

/** `saleId` null: the payment committed but the sale was never written (the recovery window).
 * Set: the sale is filed and this pay is a replay. */
export interface CapturedPaymentForOrder {
  id: string;
  paymentRef: string;
  provider: string;
  amount: string;
  saleId: string | null;
  externalRef: string | null;
  settledAt: string | null;
  state: "captured";
  cardScheme: string | null;
  cardLast4: string | null;
  cardEntryMode: string | null;
  cardAuthCode: string | null;
}

const PAYMENT_WITH_KEY_COLUMNS = {
  ...PAYMENT_COLUMNS,
  paymentRef: payments.paymentRef,
  provider: payments.provider,
};

export async function findCapturedPaymentForWorkingOrder(
  tx: Transaction,
  key: { provider: string; workingOrderId: string },
): Promise<CapturedPaymentForOrder | undefined> {
  return selectCapturedForWorkingOrder(tx, key);
}

/** `provider` omitted spans every provider: drizzle's `and()` drops an `undefined` clause. */
async function selectCapturedForWorkingOrder(
  tx: Transaction,
  key: { workingOrderId: string; provider?: string },
): Promise<CapturedPaymentForOrder | undefined> {
  // Without statistics SQLite prefers `payments_reconcile_idx`, which matches every payment the
  // provider has ever taken (A1469). Raw SQL because drizzle's `.from()` given the hinted table
  // refuses the selected columns: "the table "payments" is not part of the query".
  const columns = sql.join(
    Object.entries(PAYMENT_WITH_KEY_COLUMNS).map(
      ([name, column]) => sql`${column} as ${sql.identifier(name)}`,
    ),
    sql`, `,
  );
  const {
    rows: [row],
  } = await tx.execute<Omit<CapturedPaymentForOrder, "amount"> & { amount: number }>(sql`
    select ${columns} from ${payments} indexed by payments_working_order_idx
    where ${and(
      key.provider === undefined ? undefined : eq(payments.provider, key.provider),
      eq(payments.workingOrderId, key.workingOrderId),
      inArray(payments.state, ["captured"]),
    )}
    order by ${payments.settledAt} desc nulls last, ${payments}.rowid desc
    limit 1`);
  return row === undefined ? undefined : (withDecimalAmount(row) as CapturedPaymentForOrder);
}

export async function findCapturedPaymentForWorkingOrderAnyProvider(
  tx: Transaction,
  key: { workingOrderId: string },
): Promise<CapturedPaymentForOrder | null> {
  return (await selectCapturedForWorkingOrder(tx, key)) ?? null;
}

const BILL_PAYMENT_COLUMNS = {
  cancelRequestedAt: payments.cancelRequestedAt,
  readerDispatchedAt: payments.readerDispatchedAt,
  ...PAYMENT_WITH_KEY_COLUMNS,
  externalProvider: payments.externalProvider,
  externalMachine: payments.externalMachine,
  resolutionOutcome: payments.resolutionOutcome,
  resolvedBy: payments.resolvedBy,
  createdAt: payments.createdAt,
  providerCheckoutStartedAt: payments.providerCheckoutStartedAt,
};
type BillPaymentProviderRow = PaymentRow &
  Key &
  Pick<
    typeof payments.$inferSelect,
    | "externalProvider"
    | "externalMachine"
    | "resolutionOutcome"
    | "resolvedBy"
    | "readerDispatchedAt"
    | "cancelRequestedAt"
    | "createdAt"
    | "providerCheckoutStartedAt"
  >;

/** The provider's row for one bill payment, in whatever state it is; at most one exists
 * (`payments_bill_payment_key`). */
export async function findPaymentByBillPayment(
  tx: Transaction,
  billPaymentId: string,
): Promise<BillPaymentProviderRow | undefined> {
  const [row] = await tx
    .select(BILL_PAYMENT_COLUMNS)
    .from(payments)
    .where(eq(payments.billPaymentId, billPaymentId));
  return row === undefined ? undefined : withDecimalAmount(row);
}

/** {@link findPaymentByBillPayment} for several bill payments, by bill payment id. */
export async function findPaymentsByBillPayments(
  tx: Transaction,
  billPaymentIds: readonly string[],
): Promise<Map<string, BillPaymentProviderRow>> {
  if (billPaymentIds.length === 0) return new Map();
  const rows = await tx
    .select({
      ...BILL_PAYMENT_COLUMNS,
      billPaymentId: payments.billPaymentId,
    })
    .from(payments)
    .where(inArray(payments.billPaymentId, [...billPaymentIds]));
  return new Map(rows.map(({ billPaymentId, ...row }) => [billPaymentId!, withDecimalAmount(row)]));
}

/** The provider refund ids recorded against a bill payment's provider row, oldest first. */
export async function recordedRefundRefs(
  tx: Transaction,
  billPaymentId: string,
): Promise<string[]> {
  const rows = await tx
    .select({ ref: paymentRefunds.providerRefundRef })
    .from(paymentRefunds)
    .innerJoin(payments, eq(payments.id, paymentRefunds.paymentId))
    .where(
      and(eq(payments.billPaymentId, billPaymentId), isNotNull(paymentRefunds.providerRefundRef)),
    )
    .orderBy(paymentRefunds.createdAt, sql`${paymentRefunds}.rowid`);
  return rows.map((row) => row.ref!);
}

export async function findPaymentByRef(
  tx: Transaction,
  provider: string,
  paymentRef: string,
): Promise<PaymentRow | undefined> {
  const [row] = await tx
    .select(PAYMENT_COLUMNS)
    .from(payments)
    .where(and(eq(payments.provider, provider), eq(payments.paymentRef, paymentRef)))
    .limit(1);
  return row === undefined ? undefined : withDecimalAmount(row);
}

/** One in-flight payment as `resolvePending` reads it. `externalRef` is the processor's POLL key
 * (stamped by `stampAttemptingRef` after the create call), null when the adapter crashed before
 * stamping it; `createdAt` bounds how long a not-found row is still considered pending. */
export interface AttemptingPayment {
  paymentRef: string;
  billPaymentId: string | null;
  workingOrderId: string | null;
  bookingId: string | null;
  amount: string;
  externalRef: string | null;
  createdAt: string;
}

function ownedBy(owners: CollectionOwners) {
  return or(
    eq(payments.nodeId, owners.nodeId),
    owners.takenOverFrom.length > 0
      ? inArray(payments.nodeId, [...owners.takenOverFrom])
      : undefined,
    owners.unowned ? isNull(payments.nodeId) : undefined,
  );
}

function emptyCaptureCard() {
  return and(
    eq(payments.state, "captured"),
    isNull(payments.cardScheme),
    isNull(payments.cardLast4),
    isNull(payments.cardEntryMode),
    isNull(payments.cardAuthCode),
  );
}

function guestCheckout() {
  return and(eq(payments.source, "customer"), isNotNull(payments.checkoutId));
}

function readerCapture() {
  return and(ne(payments.source, "customer"), isNotNull(payments.readerId));
}

export async function listCapturesMissingCard(
  db: Database,
  provider: string,
  owners: CollectionOwners,
  since: Date,
) {
  const rows = await db
    .select({
      source: payments.source,
      paymentRef: payments.paymentRef,
      externalRef: sql<string>`${payments.externalRef}`,
      amount: payments.amount,
      settledAt: sql<string>`${payments.settledAt}`,
    })
    .from(payments)
    .where(
      and(
        eq(payments.provider, provider),
        gte(payments.settledAt, since.toISOString()),
        isNotNull(payments.externalRef),
        ownedBy(owners),
        emptyCaptureCard(),
        or(guestCheckout(), readerCapture()),
      ),
    );
  return rows.map(withDecimalAmount);
}

export async function fillCapturedCard(
  tx: Transaction,
  key: Key & { externalRef: string; guest?: boolean },
  card: CardDetails,
): Promise<boolean> {
  const [row] = await tx
    .update(payments)
    .set(
      key.guest
        ? { cardLast4: card.last4 }
        : {
            cardScheme: card.scheme,
            cardLast4: card.last4,
            cardEntryMode: card.entryMode,
            cardAuthCode: card.authCode,
          },
    )
    .where(
      and(
        keyWhere(key),
        eq(payments.externalRef, key.externalRef),
        emptyCaptureCard(),
        key.guest ? guestCheckout() : readerCapture(),
      ),
    )
    .returning({ id: payments.id });
  return row !== undefined;
}

/** Not a claim: `captureAttempting`/`failAttempting` each match only a
 * row still `attempting`, so two concurrent passes cannot resolve a row twice; the loser throws
 * `payment.not_found`. Lists only the rows `owners` covers. */
export async function listAttempting(
  tx: Transaction,
  provider: string,
  owners: CollectionOwners,
  paymentRef?: string,
): Promise<AttemptingPayment[]> {
  const rows = await tx
    .select({
      paymentRef: payments.paymentRef,
      billPaymentId: payments.billPaymentId,
      bookingId: payments.bookingId,
      workingOrderId: payments.workingOrderId,
      amount: payments.amount,
      externalRef: payments.externalRef,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(
      and(
        eq(payments.provider, provider),
        eq(payments.state, "attempting"),
        ownedBy(owners),
        paymentRef === undefined ? undefined : eq(payments.paymentRef, paymentRef),
      ),
    )
    .orderBy(payments.createdAt, sql`${payments}.rowid`);
  return rows.map(withDecimalAmount);
}

/** Matches only a row still `attempting`, so a late stamp never clobbers the refundable reference
 * `captureAttempting` wrote. Answers whether it stamped; false means it lost to a concurrent
 * resolution. */
export async function stampAttemptingRef(
  tx: Transaction,
  params: Key,
  externalRef: string | undefined,
  readerDispatchedAt?: Date,
): Promise<boolean> {
  const stamped = await tx
    .update(payments)
    .set({
      externalRef,
      readerDispatchedAt: readerDispatchedAt?.toISOString(),
      updatedAt: nowIso(),
    })
    .where(and(keyWhere(params), eq(payments.state, "attempting")))
    .returning({ id: payments.id });
  return stamped.length > 0;
}

export interface SettledInitiated {
  workingOrderId: string;
  amount: string;
  paymentRef: string;
}

/** Device webhooks identify the checkout by externalRef. A customer payment
 * reserves its reference before contacting the provider. */
export async function insertInitiated(
  tx: Transaction,
  params: (NewPayment & { externalRef: string }) | CustomerPayment,
): Promise<void> {
  await insertPayment(tx, params, "initiated", null);
}

/** Keyed by `(provider, external_ref)`, all the inbound webhook carries. Returns `null` when it
 * matched nothing (an at-least-once redelivery); the caller chains `recordSale` only on a non-null
 * return, so no second invoice number is allocated. */
export async function settleInitiated(
  tx: Transaction,
  params: { provider: string; externalRef: string; settledAt: Date },
): Promise<SettledInitiated | null> {
  const [row] = await tx
    .update(payments)
    .set({ state: "captured", settledAt: params.settledAt.toISOString(), updatedAt: nowIso() })
    .where(
      and(
        eq(payments.provider, params.provider),
        eq(payments.externalRef, params.externalRef),
        eq(payments.state, "initiated"),
      ),
    )
    .returning({
      workingOrderId: payments.workingOrderId,
      amount: payments.amount,
      paymentRef: payments.paymentRef,
    });
  return row === undefined
    ? null
    : withDecimalAmount({ ...row, workingOrderId: row.workingOrderId! });
}

export async function expireInitiated(
  tx: Transaction,
  params: { provider: string; externalRef: string },
): Promise<void> {
  await tx
    .update(payments)
    .set({ state: "failed", updatedAt: nowIso() })
    .where(
      and(
        eq(payments.provider, params.provider),
        eq(payments.externalRef, params.externalRef),
        eq(payments.state, "initiated"),
      ),
    );
}

/** Any state counts: for a row already past `initiated`, `true` is a webhook redelivery. */
export async function hasPaymentWithExternalRef(
  db: Database,
  provider: string,
  externalRef: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.provider, provider), eq(payments.externalRef, externalRef)))
    .limit(1);
  return row !== undefined;
}

function keyWhere(params: Key) {
  return and(eq(payments.provider, params.provider), eq(payments.paymentRef, params.paymentRef));
}

/** The checks `recordVoid`/`recordRefund` make, run BEFORE the processor's irreversible refund so
 * an invalid local state fails without moving money; those two stay authoritative. Nothing closes
 * the window between this read and the reversal's write: the processor call runs outside every
 * transaction. Reconcile audits it. */
export async function assertReversible(
  tx: Transaction,
  params: Key & { kind: "void" | "refund"; amount?: Decimal },
): Promise<void> {
  const row = await getPaymentByRef(tx, params);
  if (row === undefined) {
    throw new AppError("payment.not_found", {
      provider: params.provider,
      paymentRef: params.paymentRef,
    });
  }
  if (params.kind === "void") {
    if (row.state !== "captured") {
      throw new AppError("payment.not_voidable", {
        paymentRef: params.paymentRef,
        state: row.state,
      });
    }
    return;
  }
  if (row.state !== "captured" && row.state !== "partially_refunded") {
    throw new AppError("payment.not_refundable", {
      paymentRef: params.paymentRef,
      state: row.state,
    });
  }
  const prior = await tx
    .select({ amount: paymentRefunds.amount })
    .from(paymentRefunds)
    .where(and(eq(paymentRefunds.paymentId, row.id), eq(paymentRefunds.state, "succeeded")));
  const alreadyRefunded = sumDecimals(prior.map((r) => centsToDecimal(r.amount)));
  const requested = params.amount ?? decimal(row.amount);
  if (compareDecimal(addDecimal(alreadyRefunded, requested), decimal(row.amount)) > 0) {
    throw new AppError("payment.refund_exceeds_capture", {
      paymentRef: params.paymentRef,
      captured: decimal(row.amount),
      requested,
      alreadyRefunded,
    });
  }
}

/**
 * `auditedAt` is the non-null tolerance anchor: `settled_at`, or `created_at` for an `initiated`
 * row. `createdAt` is the key `listReconcilable` merges its two queries on.
 */
export interface ReconcilableRow {
  paymentId: string;
  paymentRef: string;
  state: PaymentState;
  amount: string;
  externalRef: string | null;
  saleId: string | null;
  settledAt: string | null;
  createdAt: string;
  auditedAt: string;
  workingOrderId: string | null;
  workingOrderStatus: "open" | "placed" | "settled" | "abandoned" | null;
  reconcileRemediatedAt: string | null;
  /** The payment has a hold, with or without an outcome. */
  held: boolean;
  /** The payment has a hold with a recorded outcome. */
  holdResolved: boolean;
}

/**
 * Auditable: money we believe we hold (`captured`, by `settled_at`) or believe is pending
 * (`initiated`, by `created_at`).
 * `failed`/`voided`/`refunded`/`partially_refunded` are absent, and `existingReferences` still
 * sees them, so a settlement for one never reads as missingLocal.
 */
export async function listReconcilable(
  tx: Transaction,
  provider: string,
  period: { from: Date; to: Date },
): Promise<ReconcilableRow[]> {
  const from = period.from.toISOString();
  const to = period.to.toISOString();
  const auditable = () =>
    tx
      .select({
        paymentId: payments.id,
        paymentRef: payments.paymentRef,
        state: payments.state,
        amount: payments.amount,
        externalRef: payments.externalRef,
        saleId: payments.saleId,
        settledAt: payments.settledAt,
        createdAt: payments.createdAt,
        auditedAt: sql<string>`coalesce(${payments.settledAt}, ${payments.createdAt})`,
        workingOrderId: workingOrders.id,
        workingOrderStatus: workingOrders.status,
        reconcileRemediatedAt: payments.reconcileRemediatedAt,
        held: sql<boolean>`${payments.heldAt} is not null`.mapWith(Boolean),
        holdResolved: sql<boolean>`${payments.holdOutcome} is not null`.mapWith(Boolean),
      })
      .from(payments)
      .leftJoin(workingOrders, eq(workingOrders.id, payments.workingOrderId));

  const captured = (
    await auditable().where(
      and(
        eq(payments.provider, provider),
        eq(payments.state, "captured"),
        or(ne(payments.source, "customer"), isNull(payments.reconcileRemediatedAt)),
        gte(payments.settledAt, from),
        lt(payments.settledAt, to),
      ),
    )
  ).map(withDecimalAmount);
  const pending = (
    await auditable().where(
      and(
        eq(payments.provider, provider),
        eq(payments.state, "initiated"),
        gte(payments.createdAt, from),
        lt(payments.createdAt, to),
      ),
    )
  ).map(withDecimalAmount);

  // Code-unit comparison of `${created_at}|${payment_ref}` — no locale collation, no branch on the
  // three-way result. `payment_ref` is unique per provider, so the key is total.
  const orderKey = (row: ReconcilableRow): string => `${row.createdAt}|${row.paymentRef}`;
  return [...captured, ...pending].sort((a, b) => {
    const left = orderKey(a);
    const right = orderKey(b);
    return Number(left > right) - Number(left < right);
  });
}

export async function listAbandonedRefundOutcomes(
  tx: Transaction,
  provider: string,
  paymentRef?: string,
  openOnly = false,
  scope?: "orders",
) {
  const rows = await tx
    .selectDistinct({
      paymentId: payments.id,
      hasFailedRefund: sql<boolean>`${paymentRefunds.id} is not null`.mapWith(Boolean),
      paymentRef: payments.paymentRef,
      workingOrderId: payments.workingOrderId,
      externalRef: payments.externalRef,
      amount: payments.amount,
      claimedAt: payments.reconcileRemediatedAt,
      settledAt: payments.settledAt,
      state: payments.state,
    })
    .from(payments)
    .leftJoin(
      paymentRefunds,
      and(eq(paymentRefunds.paymentId, payments.id), eq(paymentRefunds.state, "failed")),
    )
    .where(
      and(
        eq(payments.provider, provider),
        isNotNull(payments.reconcileRemediatedAt),
        scope === "orders" ? ne(payments.source, "customer") : undefined,
        paymentRef === undefined ? undefined : eq(payments.paymentRef, paymentRef),
        openOnly ? and(ne(payments.state, "refunded"), isNull(paymentRefunds.id)) : undefined,
      ),
    )
    .orderBy(payments.reconcileRemediatedAt, payments.paymentRef);
  return rows.map(({ state, ...row }) => ({
    ...withDecimalAmount(row),
    workingOrderId: row.workingOrderId!,
    outcome: state === "refunded" ? ("confirmed" as const) : ("unconfirmed" as const),
  }));
}

export async function listAuditCandidates(
  tx: Transaction,
  provider: string,
  period: { from: Date; to: Date },
) {
  return tx
    .select({
      paymentRef: payments.paymentRef,
      externalRef: payments.externalRef,
      workingOrderId: payments.workingOrderId,
      state: payments.state,
    })
    .from(payments)
    .where(
      and(
        eq(payments.provider, provider),
        inArray(payments.state, ["failed", "attempting"]),
        gte(payments.createdAt, period.from.toISOString()),
        lt(payments.createdAt, period.to.toISOString()),
      ),
    )
    .orderBy(payments.paymentRef);
}

export async function listBackupPayments(tx: Transaction, period: { from: Date; to: Date }) {
  const rows = await tx
    .select({
      paymentRef: payments.paymentRef,
      workingOrderId: payments.workingOrderId,
      amount: payments.amount,
      settledAt: payments.settledAt,
      externalMachine: payments.externalMachine,
      externalRef: payments.externalRef,
    })
    .from(payments)
    .where(
      and(
        eq(payments.provider, "manual"),
        eq(payments.externalProvider, "connected_account"),
        inArray(payments.state, ["captured", "partially_refunded", "refunded"]),
        gte(payments.settledAt, period.from.toISOString()),
        lt(payments.settledAt, period.to.toISOString()),
      ),
    );
  return rows.map((row) => ({ ...row, amount: centsToDecimal(row.amount) }));
}

export async function listPaymentAuditRuns(
  tx: Transaction,
  provider: string,
  starts: readonly string[],
) {
  const latest = new Map<string, typeof reconciliationRuns.$inferSelect>();
  const dates = [...new Set(starts)];
  for (let i = 0; i < dates.length; i += CHUNK_SIZE) {
    const rows = await tx
      .select()
      .from(reconciliationRuns)
      .where(
        and(
          eq(reconciliationRuns.duty, `payments.reconcile.${provider}`),
          eq(reconciliationRuns.state, "succeeded"),
          inArray(reconciliationRuns.periodFrom, dates.slice(i, i + CHUNK_SIZE)),
        ),
      );
    for (const row of rows)
      if (!latest.has(row.periodFrom) || row.generation > latest.get(row.periodFrom)!.generation)
        latest.set(row.periodFrom, row);
  }
  return [...latest.values()];
}

export async function listRefundAuditRows(
  tx: Transaction,
  provider: string,
  period: { from: Date; to: Date },
  processorRefs: readonly string[] = [],
  paymentRefs: readonly string[] = [],
) {
  const successful = tx
    .select({ paymentId: paymentRefunds.paymentId })
    .from(paymentRefunds)
    .where(
      and(
        eq(paymentRefunds.state, "succeeded"),
        gte(paymentRefunds.createdAt, period.from.toISOString()),
        lt(paymentRefunds.createdAt, period.to.toISOString()),
      ),
    );
  const eligible = or(eq(payments.provider, provider), eq(payments.provider, "manual"));
  const select = () => tx.select().from(payments);
  const rows = await select().where(
    and(
      eligible,
      or(
        inArray(payments.id, successful),
        and(
          eq(payments.state, "voided"),
          gte(payments.updatedAt, period.from.toISOString()),
          lt(payments.updatedAt, period.to.toISOString()),
        ),
      ),
    ),
  );
  for (let i = 0; i < Math.max(processorRefs.length, paymentRefs.length); i += CHUNK_SIZE) {
    rows.push(
      ...(await select().where(
        or(
          and(
            eq(payments.provider, provider),
            inArray(payments.externalRef, [...processorRefs.slice(i, i + CHUNK_SIZE)]),
          ),
          and(
            eq(payments.provider, "manual"),
            inArray(payments.paymentRef, [...paymentRefs.slice(i, i + CHUNK_SIZE)]),
          ),
        ),
      )),
    );
  }
  const parents = [...new Map(rows.map((row) => [row.id, row])).values()];
  const refunds: (typeof paymentRefunds.$inferSelect)[] = [];
  for (let i = 0; i < parents.length; i += CHUNK_SIZE) {
    refunds.push(
      ...(await tx
        .select()
        .from(paymentRefunds)
        .where(
          and(
            eq(paymentRefunds.state, "succeeded"),
            inArray(
              paymentRefunds.paymentId,
              parents.slice(i, i + CHUNK_SIZE).map((row) => row.id),
            ),
          ),
        )
        .orderBy(paymentRefunds.createdAt, paymentRefunds.id)),
    );
  }
  return parents.map((row) => ({
    paymentRef: row.paymentRef,
    provider: row.provider,
    workingOrderId: row.workingOrderId,
    externalRef: row.externalRef,
    externalProvider: row.externalProvider,
    externalMachine: row.externalMachine,
    state: row.state,
    settledAt: row.settledAt,
    updatedAt: row.updatedAt,
    refunds: refunds
      .filter((refund) => refund.paymentId === row.id)
      .map((refund) => ({
        id: refund.id,
        providerRefundRef: refund.providerRefundRef,
        amount: centsToDecimal(refund.amount),
        createdAt: refund.createdAt,
      })),
  }));
}
export type RefundAuditRow = Awaited<ReturnType<typeof listRefundAuditRows>>[number];

/** Keeps an `IN` list under the engine's bind-parameter ceiling however large the input. */
export const CHUNK_SIZE = 1000;

/**
 * Which of these references belongs to ANY payment of this provider? Deliberately unbounded by
 * period and state: the report is fetched over a WIDER window than the local rows (settlement lags
 * capture), so a bounded check would report payments outside the audited period as missingLocal.
 */
export async function existingReferences(
  tx: Transaction,
  provider: string,
  references: string[],
): Promise<Set<string>> {
  if (references.length === 0) return new Set();
  const found = new Set<string>();
  for (let i = 0; i < references.length; i += CHUNK_SIZE) {
    const chunk = references.slice(i, i + CHUNK_SIZE);
    const rows = await tx
      .select({ externalRef: payments.externalRef })
      .from(payments)
      .where(and(eq(payments.provider, provider), inArray(payments.externalRef, chunk)));
    // Never null: the WHERE matched it against `chunk`.
    for (const row of rows) found.add(row.externalRef as string);
  }
  return found;
}

function claimableAbandonedCapture(
  params: Key & { amount: Decimal },
  hosted?: { checkoutId: string; externalRef: string },
) {
  // A released checkout can be charged after a different payment settled the order.
  const released = hosted
    ? and(
        eq(payments.source, "customer"),
        eq(payments.state, "failed"),
        eq(payments.resolutionOutcome, "failed"),
        or(
          eq(payments.resolutionCancelledAtProvider, true),
          eq(payments.resolutionProviderStatus, "EXPIRED"),
        ),
        eq(payments.checkoutId, hosted.checkoutId),
        or(isNull(payments.externalRef), eq(payments.externalRef, hosted.externalRef)),
      )
    : and(
        inArray(payments.state, ["failed", "captured"]),
        isNull(payments.billPaymentId),
        sql`exists (select 1 from ${workingOrders} where ${workingOrders.id} = ${payments.workingOrderId} and ${workingOrders.status} = 'abandoned')`,
      );
  return and(
    keyWhere(params),
    released,
    eq(payments.amount, decimalToCents(params.amount)),
    isNull(payments.saleId),
    isNull(payments.reconcileRemediatedAt),
    sql`not exists (select 1 from ${paymentRefunds} where ${paymentRefunds.paymentId} = ${payments.id})`,
    isNull(payments.heldAt),
  );
}

export async function isAbandonedCaptureClaimable(
  tx: Transaction,
  params: Key & { amount: Decimal },
): Promise<boolean> {
  const [row] = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(claimableAbandonedCapture(params));
  return row !== undefined;
}

export async function claimAbandonedCapture(
  tx: Transaction,
  params: Key & {
    amount: Decimal;
    checkoutId?: string;
    externalRef: string;
    settledAt: Date;
    at: Date;
  },
): Promise<ReconcilableRow | undefined> {
  const [row] = await tx
    .update(payments)
    .set({
      state: "captured",
      externalRef: params.externalRef,
      settledAt: params.settledAt.toISOString(),
      reconcileRemediatedAt: params.at.toISOString(),
      updatedAt: nowIso(),
    })
    .where(
      claimableAbandonedCapture(
        params,
        params.checkoutId === undefined
          ? undefined
          : { checkoutId: params.checkoutId, externalRef: params.externalRef },
      ),
    )
    .returning({
      paymentId: payments.id,
      paymentRef: payments.paymentRef,
      state: payments.state,
      amount: payments.amount,
      externalRef: payments.externalRef,
      saleId: payments.saleId,
      settledAt: payments.settledAt,
      createdAt: payments.createdAt,
      workingOrderId: sql<string>`${payments.workingOrderId}`,
      reconcileRemediatedAt: payments.reconcileRemediatedAt,
    });
  if (!row) return undefined;
  const [order] = await tx
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, row.workingOrderId));
  return {
    ...withDecimalAmount(row),
    auditedAt: row.settledAt!,
    workingOrderStatus: order!.status,
    held: false,
    holdResolved: false,
  };
}

/**
 * Stamp the orphan-remediation marker, matching only a row whose marker is still null and that has
 * no hold, and returning whether it stamped. That row-or-nothing return is the concurrency guard:
 * two sweeps racing over one orphan produce exactly one reversal, because only one of them sees
 * `true`, and a payment a racing sweep has held is never claimed.
 */
export async function markReconcileRemediated(
  tx: Transaction,
  params: Key & { at: Date },
): Promise<boolean> {
  const [row] = await tx
    .update(payments)
    .set({ reconcileRemediatedAt: params.at.toISOString(), updatedAt: nowIso() })
    .where(and(keyWhere(params), isNull(payments.reconcileRemediatedAt), isNull(payments.heldAt)))
    .returning({ id: payments.id });
  return row !== undefined;
}

/**
 * The read `recordVoid` and `recordRefund` decide on. It takes no lock: inside `withTransaction`,
 * which holds the venue file's write lock, the read is still true when the caller writes — the
 * pattern is stated on `assertExtraListForWrite` (`packages/menu/src/extras.ts`).
 */
async function requireRow(tx: Transaction, params: Key): Promise<PaymentRow> {
  const [row] = await tx.select(PAYMENT_COLUMNS).from(payments).where(keyWhere(params));
  if (row === undefined) {
    throw new AppError("payment.not_found", {
      provider: params.provider,
      paymentRef: params.paymentRef,
    });
  }
  return withDecimalAmount(row);
}
