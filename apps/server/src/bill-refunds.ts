import { assertStillSignedIn } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { and, eq, isNull } from "drizzle-orm";
import {
  billAdvances,
  refunds,
  billPayments,
  sales,
  saleSettlements,
  saleVoids,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { refuseAdvanceRefund } from "./advance-taken-off.js";
import type { Database, Transaction } from "@waitron/db";
import { authorize, type PinAttempts } from "@waitron/identity";
import type { Override } from "@waitron/identity";
import { MANUAL_PROVIDER, assertReversible, findPaymentByBillPayment } from "@waitron/payments";
import type { PaymentProvider, RefundRefusalReason } from "@waitron/payments";
import { AppError, centsToDecimal, decimal, decimalToCents, isAppError } from "@waitron/shared";
import { invalid, money, ZERO } from "./bill-allocation.js";
import type { CardProviderPool } from "./card-provider-pool.js";
import { refundPermission } from "./bill-overpaid.js";
import { withIssuanceTransaction } from "@waitron/core";
import { findSubmission, requireRefundableBill } from "./bill-payments.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { readBillBalance, toRefundView } from "./bill-balance.js";
import { readBillExcess, readOnePaymentMoney, stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { overpaidBy } from "./bill-payment-money.js";
import type { BillBalance, BillRefundView } from "./bill-balance.js";
import {
  claimTenderRefund,
  resolveClaimedRefund,
  resumeBillCardRefund,
} from "./tender-refund-sends.js";
import { withCheck } from "./pin-check-ahead.js";
import {
  authorizeCashForCard,
  confirmManualRefundAuthority,
  withRefundPinCheck,
} from "./tender-refund-authorization.js";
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
  /** The PIN of a person holding the permission the refund needs, for an operator who lacks it; a
   * confirmed standalone-terminal refund that needs `sale.refund` requires one even from an
   * operator who holds it. */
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
  originalMethod?: "cash" | "card",
) {
  return {
    refund: toRefundView(refund, originalMethod),
    balance: await readBillBalance(tx, workingOrderId),
  };
}

async function excessOnDayCloseSale(tx: Transaction, workingOrderId: string) {
  const [sale] = await tx
    .select({ total: sales.total })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
    .where(
      and(
        eq(sales.workingOrderId, workingOrderId),
        eq(sales.source, "business_day_close"),
        eq(workingOrders.status, "placed"),
        isNull(saleSettlements.saleId),
        isNull(saleVoids.id),
      ),
    );
  if (sale === undefined) return undefined;
  return overpaidBy(await stillOwedOnIssuedBill(tx, workingOrderId, centsToDecimal(sale.total)));
}

/**
 * How the payment was taken, for the profile check a refund makes before its transaction: cash, a
 * card keyed on a separate terminal (a `manual` provider row), or a card on a connected reader.
 * `undefined` when the bill has no such payment, which the refund itself then refuses. No update in
 * the tree sets a payment's `method` or its provider row's `provider`.
 */
export async function refundTender(
  db: Database,
  workingOrderId: string,
  paymentId: string,
): Promise<TenderKind | undefined> {
  const [payment] = await db
    .select({ method: billPayments.method })
    .from(billPayments)
    .where(and(eq(billPayments.id, paymentId), eq(billPayments.workingOrderId, workingOrderId)));
  if (payment === undefined) return undefined;
  if (payment.method === "cash") return "cash";
  return (await findPaymentByBillPayment(db, paymentId))?.provider === MANUAL_PROVIDER
    ? "hand-keyed-card"
    : "reader-card";
}

/**
 * Give back a bill payment before invoicing under {@link refundPermission}, or the extra applied
 * money on an unpaid day-close receipt under `sale.refund`. When a refund leaves the bill exactly
 * paid, issue it or settle its existing receipt.
 *
 * Keyed by `submissionId` across the whole bill (design §5.1): the same refund again answers the
 * first and writes nothing, except that a card refund still pending is resumed; the id with another
 * request, of another payment, or naming one of the bill's payments is `submission.id_reused`.
 *
 * Cash and staff-confirmed standalone-terminal refunds are completed in this transaction. A
 * connected card refund is written `pending` before its provider is asked (design §6b), and the
 * bill is locked until the evidence settles it. `tender` is what {@link refundTender} answered for
 * the payment.
 */
export async function refundBillPayment(
  deps: BillRefundDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  paymentId: string,
  req: BillRefundRequest,
  operator: { personId: string; sessionId: string; attempts: PinAttempts },
  tender: TenderKind | undefined,
): Promise<BillRefundResult> {
  const applied = decimalToCents(decimal(req.appliedAmount));
  const tip = decimalToCents(decimal(req.tipAmount));
  const cashInstead = req.cashInstead === true;
  const confirmsManual = req.manualConfirmed === true && tender === "hand-keyed-card";
  let release: (() => void) | undefined;
  try {
    const begun = await withRefundPinCheck(
      deps.db,
      operator,
      req.override,
      confirmsManual || cashInstead,
      (checked) => {
        const override = withCheck(req.override, checked);
        return withIssuanceTransaction(deps.db, async (tx) => {
          await requireEconomicWrite(tx, cfg, deps.admission);
          await assertStillSignedIn(tx, {
            deviceId: cfg.origin.deviceId,
            personId: operator.personId,
            sessionId: operator.sessionId,
          });
          const [found] = await tx
            .select({ payment: billPayments, advanceSaleId: billAdvances.advanceSaleId })
            .from(billPayments)
            .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
            .where(
              and(eq(billPayments.id, paymentId), eq(billPayments.workingOrderId, workingOrderId)),
            );
          const provided =
            found?.payment.method === "card"
              ? await findPaymentByBillPayment(tx, paymentId)
              : undefined;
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
          const dayCloseExtra =
            earlier.refund === undefined
              ? await excessOnDayCloseSale(tx, workingOrderId)
              : undefined;
          // A resend repeats a refund its first request was already authorised for, and what the
          // bill is overpaid by may have changed since, so it needs only what every give-back
          // needs.
          const permission =
            earlier.refund?.fingerprint === print
              ? "payment.take"
              : dayCloseExtra === undefined
                ? await refundPermission(tx, workingOrderId, centsToDecimal(applied + tip))
                : "sale.refund";
          const authorization =
            cashInstead && earlier.refund === undefined && earlier.payment === undefined
              ? await authorizeCashForCard(tx, operator, override)
              : await authorize(
                  tx,
                  { sessionId: operator.sessionId, permission, override },
                  operator.attempts,
                );
          if (found === undefined) throw new AppError("bill.payment_not_found", { paymentId });
          const { payment, advanceSaleId } = found;
          if (advanceSaleId !== null)
            await refuseAdvanceRefund(tx, advanceSaleId, "bill.refund_of_advance", { paymentId });

          if (earlier.refund !== undefined) {
            assertRefundReplay(earlier.refund, print, req.submissionId);
            if (earlier.refund.state === "pending") {
              await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, deps.clock.now());
              return { kind: "resume" as const, refundId: earlier.refund.id };
            }
            return {
              kind: "done" as const,
              result: await resultOf(tx, earlier.refund, workingOrderId, payment.method),
            };
          }
          if (earlier.payment !== undefined) {
            throw new AppError("submission.id_reused", { submissionId: req.submissionId });
          }
          if (cashInstead && (payment.method !== "card" || req.manualConfirmed === true))
            throw invalid("cashInstead");
          const reading = deps.clock.now();
          await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);

          if (
            dayCloseExtra !== undefined ||
            (await requireRefundableBill(tx, workingOrderId)) === "placed"
          ) {
            await refuseRefundInProgress(tx, [workingOrderId]);
            await refusePendingPartPayment(tx, [workingOrderId], "any");
          } else {
            await refusePaymentInFlight(tx, [workingOrderId]);
          }

          if (req.overpaid) {
            const excess = dayCloseExtra ?? (await readBillExcess(tx, workingOrderId)).excess;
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
                : await billCardRefundRemaining(
                    tx,
                    payment,
                    provided,
                    held.netApplied,
                    held.netTip,
                  );
          const paymentLimit = decimalToCents(refundable);
          const appliedLimit =
            dayCloseExtra === undefined
              ? paymentLimit
              : Math.min(paymentLimit, decimalToCents(dayCloseExtra));
          const tipLimit = dayCloseExtra === undefined ? decimalToCents(refundableTip) : 0;
          if (!refundAmountsFit(applied, tip, appliedLimit, tipLimit)) {
            throw new AppError("bill.refund_exceeds_payment", {
              paymentId,
              applied: centsToDecimal(appliedLimit),
              tip: centsToDecimal(tipLimit),
            });
          }

          const manual = provided?.provider === MANUAL_PROVIDER && req.manualConfirmed === true;
          const approver =
            manual && permission === "sale.refund"
              ? await confirmManualRefundAuthority(
                  tx,
                  authorization,
                  override,
                  operator.attempts,
                  () => new AppError("bill.manual_refund_pin_required", { paymentId }),
                )
              : authorization;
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
            authorizedBy: approver.authorizedBy,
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
                  authorizedBy: approver.authorizedBy,
                  viaOverride: approver.viaOverride,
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
              result: await resultOf(tx, refund, workingOrderId, payment.method),
            };
          }

          // Inside the transaction, so no loop pass runs between the insert and the claim.
          release = claimTenderRefund(deps.db, refund.id);
          return { kind: "send" as const, refundId: refund.id, provider: provider! };
        });
      },
    );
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
      const result = await resultOf(tx, refund!, workingOrderId);
      if (result.refund.state === "failed" && refusalReason !== undefined) {
        result.refund.refusalReason = refusalReason;
      }
      return result;
    });
  } finally {
    release?.();
  }
}
