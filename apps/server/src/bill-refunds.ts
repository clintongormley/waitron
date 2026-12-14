import { assertStillSignedIn } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { and, eq } from "drizzle-orm";
import { billAdvances, refunds, billPayments, withTransaction } from "@waitron/db";
import { refuseAdvanceRefund } from "./advance-taken-off.js";
import type { Transaction } from "@waitron/db";
import { authorize, type PinAttempts } from "@waitron/identity";
import type { Override } from "@waitron/identity";
import { MANUAL_PROVIDER, assertReversible, findPaymentByBillPayment } from "@waitron/payments";
import type { PaymentProvider, RefundRefusalReason } from "@waitron/payments";
import { AppError, centsToDecimal, decimal, decimalToCents, isAppError } from "@waitron/shared";
import { invalid, money, ZERO } from "./bill-allocation.js";
import { isCancelled } from "./cancelled-bill.js";
import type { CardProviderPool } from "./card-provider-pool.js";
import { excessOnIssuedSale } from "./bill-overpaid.js";
import { withIssuanceTransaction } from "@waitron/core";
import { findSubmission, requireRefundableBill } from "./bill-payments.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { readBillBalance, toRefundView } from "./bill-balance.js";
import { readBillExcess, readOnePaymentMoney } from "./bill-payment-rows.js";
import type { BillBalance, BillRefundView } from "./bill-balance.js";
import {
  claimTenderRefund,
  resolveClaimedRefund,
  resumeBillCardRefund,
} from "./tender-refund-sends.js";
import { withCheck } from "./pin-check-ahead.js";
import { withRefundPinCheck } from "./tender-refund-authorization.js";
import { admitsOwnRepeat, refundNeedsOf, type RefundPermission } from "./refund-permission.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import { completeRefundReservation, refuseUntilRefundable } from "./tender-refund-completion.js";
import { billCardRefundRemaining } from "./tender-refund-balance.js";
import {
  assertRefundReplay,
  insertRefundReservation,
  refundAmountsFit,
} from "./tender-refund-reservation.js";
import { enqueueRefundDrawer } from "./receipt-print.js";
import type { TenderKind } from "./device-session.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";
import { fingerprint } from "./parties.js";
import { movesMoney } from "./bill-payment-method.js";
import { OVERPAID_REFUND_REASON } from "./i18n/bill-refund.js";
import {
  refusePaymentInFlight,
  refusePendingPartPayment,
  refuseRefundInProgress,
} from "./working-order-edit-state.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
import "./errors.js";

export interface BillRefundRequest {
  submissionId: string;
  appliedAmount: string;
  tipAmount: string;
  reason: string;
  overpaid?: true;
  /** The PIN of a person holding the permission the refund needs, for an operator who lacks it. */
  override?: Override;
  /** Staff confirms the refund has already completed on the standalone card terminal. */
  manualConfirmed?: boolean;
  cashInstead?: boolean;
}

export interface BillRefundResult {
  refund: BillRefundView;
  balance: BillBalance;
}

/** The card provider a bill payment was charged through, by its `payments.provider`; undefined when
 * none is available here. */
export type RefundProviderFor = (providerName: string) => Promise<PaymentProvider | undefined>;

export type BillRefundDeps = Pick<TillSaleDeps, "db" | "backend" | "clock" | "admission"> & {
  cfg: TradingContext;
  refundProviderFor?: RefundProviderFor;
  attendance?: AttendanceRecorder;
  /** Once aborted, no provider lookup starts and the refund stays pending. */
  stopSignal?: AbortSignal;
  /** True while the start clock gate holds: a refund is then left pending, as in a clock stop. */
  clockUnconfirmed?: () => boolean;
  /** Whether invoice email can be sent now; absent, a corrective filed here is not emailed. */
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
};

/** The practice simulator by its name, else the pooled provider of that name; a name neither
 * serves (a hand-keyed card's `manual`) is undefined. */
export function refundProvidersOf(sources: {
  simulator?: PaymentProvider;
  pool?: CardProviderPool;
}): RefundProviderFor {
  return async (providerName) => {
    if (sources.simulator?.provider === providerName) return sources.simulator;
    if (sources.pool === undefined) return undefined;
    try {
      return await sources.pool.get(providerName);
    } catch (error) {
      if (isAppError(error) && error.code === "payment.provider_unknown") return undefined;
      throw error;
    }
  };
}

type RefundRow = typeof refunds.$inferSelect;

/** The retry fingerprint of a refund request (design §5.1). The override is left out, so a retry
 * authorised by another manager is the same refund, and no PIN is hashed into a stored value. */
export function refundFingerprint(
  paymentId: string,
  appliedAmount: string,
  tipAmount: string,
  reason: string,
  manualConfirmed = false,
  cashInstead = false,
  overpaid = false,
): string {
  return fingerprint({
    paymentId,
    appliedAmount: money(decimal(appliedAmount)),
    tipAmount: money(decimal(tipAmount)),
    reason,
    ...(manualConfirmed ? { manualConfirmed: true } : {}),
    ...(cashInstead ? { cashInstead: true } : {}),
    ...(overpaid ? { overpaid: true } : {}),
  });
}

async function resultOf(
  tx: Transaction,
  refund: RefundRow,
  workingOrderId: string,
  now: Date,
  originalMethod?: "cash" | "card",
) {
  return {
    refund: toRefundView(refund, originalMethod),
    balance: await readBillBalance(tx, workingOrderId, { now }),
  };
}

/** The bill payment a refund names, with the advance it paid if any, and its card's provider
 * record. */
export async function readRefundPayment(
  tx: Transaction,
  workingOrderId: string,
  paymentId: string,
): Promise<RefundPayment> {
  const [found] = await tx
    .select({ payment: billPayments, advanceSaleId: billAdvances.advanceSaleId })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .where(and(eq(billPayments.id, paymentId), eq(billPayments.workingOrderId, workingOrderId)));
  const provided =
    found?.payment.method === "card" ? await findPaymentByBillPayment(tx, paymentId) : undefined;
  return { found, provided };
}

export interface RefundPayment {
  found: { payment: typeof billPayments.$inferSelect; advanceSaleId: string | null } | undefined;
  provided: Awaited<ReturnType<typeof findPaymentByBillPayment>> | undefined;
}

/**
 * How the payment was taken, for the profile check a refund makes before its transaction: cash, a
 * card keyed on a separate terminal (a `manual` provider row), or a card on a connected reader.
 * `undefined` when the bill has no such payment, or for a booking payment, which moves no money: the
 * refund itself then refuses both. No update in the tree sets a payment's `method` or its provider
 * row's `provider`.
 */
export function refundTender({ found, provided }: RefundPayment): TenderKind | undefined {
  if (found === undefined) return undefined;
  const { method } = found.payment;
  if (method === "cash") return "cash";
  if (!movesMoney(method)) return undefined;
  return provided?.provider === MANUAL_PROVIDER ? "hand-keyed-card" : "reader-card";
}

/** The bill payment a refund names (`paid`, when read already), its card's provider record, the
 * request's fingerprint, any earlier request with its id, and the permission the one refund rule
 * names for it: at `now`, or for a resend of the same refund at its first request's time, so whoever
 * could make it can repeat it after the trading day changes. */
async function readRefundSubject(
  tx: Transaction,
  workingOrderId: string,
  paymentId: string,
  req: BillRefundRequest,
  now: Date,
  paid?: RefundPayment,
) {
  const cashInstead = req.cashInstead === true;
  const { found, provided } = paid ?? (await readRefundPayment(tx, workingOrderId, paymentId));
  const print = refundFingerprint(
    paymentId,
    req.appliedAmount,
    req.tipAmount,
    req.reason,
    provided?.provider === MANUAL_PROVIDER && req.manualConfirmed === true,
    cashInstead,
    req.overpaid,
  );
  const earlier = await findSubmission(tx, workingOrderId, req.submissionId);
  const payment = found?.payment;
  const at = earlier.refund?.fingerprint === print ? new Date(earlier.refund.createdAt) : now;
  const permission: RefundPermission | undefined =
    payment === undefined
      ? undefined
      : refundNeedsOf(
          payment.method === "cash" ? "cash" : "card",
          provided?.provider === MANUAL_PROVIDER,
          payment.receivedAt !== null && (await receivedOnEarlierDay(tx, payment.receivedAt, at)),
        )[cashInstead || payment.method === "cash" ? "inCash" : "toCard"];
  return { found, provided, print, earlier, permission };
}

/**
 * Give back a bill payment before invoicing, or the extra applied money on an issued, unsettled
 * bill, with its tip when the bill was cancelled, under {@link refundNeedsOf}'s answer. When a
 * refund leaves the bill exactly paid, issue it or settle its existing receipt.
 *
 * Keyed by `submissionId` across the whole bill (design §5.1): the same refund again answers the
 * first and writes nothing, except that a card refund still pending is resumed; the id with another
 * request, of another payment, or naming one of the bill's payments is `submission.id_reused`.
 *
 * Cash and staff-confirmed standalone-terminal refunds are completed in this transaction. A
 * connected card refund is written `pending` before its provider is asked (design §6b), and the
 * bill is locked until the evidence settles it.
 */
export async function refundBillPayment(
  deps: BillRefundDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  paymentId: string,
  req: BillRefundRequest,
  operator: { personId: string; sessionId: string; attempts: PinAttempts },
  /** The payment as read before the transaction, for checking an approver's PIN ahead of it. */
  paid?: RefundPayment,
): Promise<BillRefundResult> {
  const applied = decimalToCents(decimal(req.appliedAmount));
  const tip = decimalToCents(decimal(req.tipAmount));
  const cashInstead = req.cashInstead === true;
  if (req.overpaid && tip > 0 && !(await isCancelled(deps.db, workingOrderId)))
    throw invalid("overpaid");
  let release: (() => void) | undefined;
  try {
    const needed = async () =>
      (
        await readRefundSubject(
          deps.db,
          workingOrderId,
          paymentId,
          req,
          deps.clock.now().instant,
          paid,
        )
      ).permission;
    const begun = await withRefundPinCheck(deps.db, operator, req.override, needed, (checked) => {
      const override = withCheck(req.override, checked);
      return withIssuanceTransaction(deps.db, async (tx) => {
        await requireEconomicWrite(tx, cfg, deps.admission);
        await assertStillSignedIn(tx, {
          deviceId: cfg.origin.deviceId,
          personId: operator.personId,
          sessionId: operator.sessionId,
        });
        const reading = deps.clock.now();
        const { found, provided, print, earlier, permission } = await readRefundSubject(
          tx,
          workingOrderId,
          paymentId,
          req,
          reading.instant,
        );
        const cancelled = await isCancelled(tx, workingOrderId);
        const issuedExtra =
          earlier.refund === undefined
            ? await excessOnIssuedSale(tx, workingOrderId, cancelled)
            : undefined;
        if (found === undefined || permission === undefined)
          throw new AppError("bill.payment_not_found", { paymentId });
        const { payment, advanceSaleId } = found;
        const ownRepeat =
          earlier.refund?.fingerprint === print &&
          earlier.refund.requestedBy === operator.personId &&
          (await admitsOwnRepeat(tx, operator.personId, permission));
        const approver = ownRepeat
          ? undefined
          : await authorize(
              tx,
              { sessionId: operator.sessionId, permission, override },
              operator.attempts,
            );
        if (!movesMoney(payment.method))
          return refuseAdvanceRefund(tx, advanceSaleId!, "bill.refund_of_advance", { paymentId });
        if (advanceSaleId !== null)
          await refuseAdvanceRefund(tx, advanceSaleId, "bill.refund_of_advance", { paymentId });

        if (earlier.refund !== undefined) {
          assertRefundReplay(earlier.refund, print, req.submissionId);
          if (earlier.refund.state === "pending") {
            await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);
            return { kind: "resume" as const, refundId: earlier.refund.id };
          }
          return {
            kind: "done" as const,
            result: await resultOf(
              tx,
              earlier.refund,
              workingOrderId,
              reading.instant,
              payment.method,
            ),
          };
        }
        if (earlier.payment !== undefined) {
          throw new AppError("submission.id_reused", { submissionId: req.submissionId });
        }
        if (await isReopenedIn(tx, null, workingOrderId))
          throw new AppError("bill.reopened", { workingOrderId });
        if (cashInstead && (payment.method !== "card" || req.manualConfirmed === true))
          throw invalid("cashInstead");
        await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);

        if (
          issuedExtra !== undefined ||
          (await requireRefundableBill(tx, workingOrderId)) === "placed"
        ) {
          await refuseRefundInProgress(tx, [workingOrderId]);
          await refusePendingPartPayment(tx, [workingOrderId], "any");
        } else {
          await refusePaymentInFlight(tx, [workingOrderId]);
        }

        if (req.overpaid) {
          const excess = issuedExtra ?? (await readBillExcess(tx, workingOrderId)).excess;
          if (excess === undefined || applied > decimalToCents(excess))
            throw new AppError("bill.overpaid_changed", {
              workingOrderId,
              overpaid: money(excess ?? ZERO),
            });
        }

        const held = await readOnePaymentMoney(tx, payment);
        const [refundable, refundableTip] =
          payment.state !== "received"
            ? [ZERO, ZERO]
            : provided === undefined
              ? [held.netApplied, held.netTip]
              : await billCardRefundRemaining(tx, payment, provided, held.netApplied, held.netTip);
        const paymentLimit = decimalToCents(refundable);
        const appliedLimit =
          issuedExtra === undefined
            ? paymentLimit
            : Math.min(paymentLimit, decimalToCents(issuedExtra));
        const tipLimit = issuedExtra === undefined || cancelled ? decimalToCents(refundableTip) : 0;
        if (!refundAmountsFit(applied, tip, appliedLimit, tipLimit)) {
          throw new AppError("bill.refund_exceeds_payment", {
            paymentId,
            applied: centsToDecimal(appliedLimit),
            tip: centsToDecimal(tipLimit),
          });
        }

        const manual = provided?.provider === MANUAL_PROVIDER && req.manualConfirmed === true;
        const connected = payment.method === "card" && !manual && !cashInstead;
        const provider =
          connected && provided !== undefined
            ? await deps.refundProviderFor?.(provided.provider)
            : undefined;
        if (connected || cashInstead) {
          if (provided === undefined || (connected && provider?.sendRefund === undefined))
            throw new AppError("bill.refund_unsupported", { paymentId });
          await assertReversible(tx, {
            provider: provided.provider,
            paymentRef: provided.paymentRef,
            kind: "refund",
            amount: centsToDecimal(applied + tip),
          });
        }
        const reserved = await insertRefundReservation(tx, cfg, {
          billPaymentId: paymentId,
          method: cashInstead ? "cash" : payment.method,
          submissionId: req.submissionId,
          fingerprint: print,
          appliedAmount: applied,
          tipAmount: tip,
          reason: req.overpaid
            ? OVERPAID_REFUND_REASON[cfg.locale.startsWith("es") ? "es" : "en"]
            : req.reason,
          authorizedBy: approver!.authorizedBy,
          requestedBy: operator.personId,
          createdAt: reading.instant.toISOString(),
          manual,
          provider: connected ? provided!.provider : null,
          providerPaymentRef: connected ? provided!.paymentRef : null,
        });
        const refund = await completeRefundReservation(tx, deps, reading, reserved, {
          manualPaymentRef: async () => provided!.paymentRef,
          openDrawer: (done, printers) =>
            enqueueRefundDrawer(
              tx,
              cfg,
              done.id,
              operator.personId,
              {
                authorizedBy: approver!.authorizedBy,
                viaOverride: approver!.viaOverride,
              },
              printers,
              cashInstead,
            ),
        });
        if (refund.state === "completed") {
          await issueIfFullyPaid(tx, deps, cfg, workingOrderId, operator.personId, {
            unattended: true,
            refundCompletedAt: refund.completedAt!,
          });
          return {
            kind: "done" as const,
            result: await resultOf(tx, refund, workingOrderId, reading.instant, payment.method),
          };
        }

        // Inside the transaction, so no loop pass runs between the insert and the claim.
        release = claimTenderRefund(deps.db, refund.id);
        return { kind: "send" as const, refundId: refund.id, provider: provider! };
      });
    });
    if (begun.kind === "done") return begun.result;
    let refusalReason: RefundRefusalReason | undefined;
    if (begun.kind === "send") {
      const held = release!;
      release = undefined;
      const result = await resolveClaimedRefund(
        { ...deps, refundProviderFor: async () => begun.provider },
        begun.refundId,
        "retry",
        held,
        cfg.origin,
      );
      refusalReason = result.refusalReason;
    } else {
      const result = await resumeBillCardRefund(deps, begun.refundId, "retry", cfg.origin);
      if (result.claimed) refusalReason = result.refusalReason;
    }
    const refundId = begun.refundId;
    return await withTransaction(deps.db, async (tx) => {
      const [refund] = await tx.select().from(refunds).where(eq(refunds.id, refundId));
      const result = await resultOf(tx, refund!, workingOrderId, deps.clock.now().instant);
      if (result.refund.state === "failed" && refusalReason !== undefined) {
        result.refund.refusalReason = refusalReason;
      }
      return result;
    });
  } finally {
    release?.();
  }
}
