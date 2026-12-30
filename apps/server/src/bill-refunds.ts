import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { checkBeforeRefund } from "./counted-refunds.js";
import { checkGuestRefund } from "./guest-advance-refund.js";
import { randomUUID } from "node:crypto";
import { correctionPaymentSales } from "./correction-payments.js";
import { type CorrectionRead, refuseWhileCorrectionOpen } from "./invoice-correction-legs.js";
import { openReopenedAdvanceCorrection } from "./reopened-advance-correction.js";
import { failedRefundReturned, paymentReturned, usedByPayment } from "./closed-bill-money.js";
import { advanceExcessesOnce } from "./closed-money-counted-once.js";
import type { Logger } from "@waitron/server-kit";
import { holdCorrectionFiling } from "./correction-filing-hold.js";
import { fileAfterRefund } from "./invoice-correction-alerts.js";
import { fileCorrectionIn } from "./invoice-corrections.js";
import { remainingKeptTip } from "./kept-tip-shares.js";
import {
  checkBillActor,
  requireDashboardRefundBill,
  requireDashboardPermission,
  type ActingConfig,
  type ActingPerson,
} from "./acting-person.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { and, eq } from "drizzle-orm";
import { billAdvances, refunds, billPayments, sales, withTransaction } from "@waitron/db";
import { refuseAdvanceRefund } from "./advance-taken-off.js";
import type { Transaction } from "@waitron/db";
import { authorize, type PinAttempts, type SecretCheck } from "@waitron/identity";
import type { Override } from "@waitron/identity";
import { MANUAL_PROVIDER, assertReversible, findPaymentByBillPayment } from "@waitron/payments";
import type { PaymentProvider, RefundRefusalReason } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  isAppError,
  saleId,
} from "@waitron/shared";
import { invalid, money, ZERO } from "./bill-allocation.js";
import { isCancelled } from "./cancelled-bill.js";
import type { CardProviderPool } from "./card-provider-pool.js";
import { excessOnIssuedSale } from "./bill-overpaid.js";
import { withIssuanceTransaction } from "@waitron/core";
import { findSubmission, requireRefundableBill } from "./bill-payments.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { wasReopened } from "./receipt-version.js";
import { refuseStoppingPendingPayment } from "./bill-reopen-close.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import { reopenedOverpaid } from "./reopened-bill-money.js";
import { readTillBalance } from "./guest-split.js";
import { ownOverpaid, readBillBalance, refundableOverpaid, toRefundView } from "./bill-balance.js";
import { readBillExcess, readOnePaymentMoney } from "./bill-payment-rows.js";
import type { BillBalance, BillRefundView } from "./bill-balance.js";
import {
  claimTenderRefund,
  resolveClaimedRefund,
  resumeBillCardRefund,
  resumeTenderRefund,
} from "./tender-refund-sends.js";
import { readRefundReceipt, type RefundReceipt } from "./refund-receipt-way.js";
import { refundParentOf, type RefundParent } from "./refund-parent.js";
import { asBillRefundRefusal } from "./settled-bill-payable.js";
import { carryNewTenderRefund } from "./tender-refund-completion.js";
import { captureFor, refuseUnlessProviderRefunds } from "./tender-refunds.js";
import { overrideToCheck, withCheck } from "./pin-check-ahead.js";
import { withRefundPinCheck } from "./tender-refund-authorization.js";
import { admitsOwnRepeat, refundNeedsOf, type RefundPermission } from "./refund-permission.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import { completeRefundReservation, refuseUntilRefundable } from "./tender-refund-completion.js";
import { billCardRefundRemaining } from "./tender-refund-balance.js";
import {
  assertRefundReplay,
  correctionOfLeg,
  insertRefundReservation,
  refundAmountsFit,
  refundPrint,
  reserveTenderRefund,
} from "./tender-refund-reservation.js";
import { deviceDrawer, enqueueRefundDrawer } from "./receipt-print.js";
import type { TenderKind } from "./device-session.js";
import { isDeviceConfig, type TradingContext } from "./trading-context.js";
import { fingerprint } from "./parties.js";
import { keptOfPaymentSql, tookLessThanPaid } from "./bill-advances.js";
import type { BillPaymentMethod } from "./bill-payment-method.js";
import { OVERPAID_REFUND_REASON, overpaidRefundReason } from "./i18n/bill-refund.js";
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
  keptTip?: true;
  override?: Override;
  manualConfirmed?: boolean;
  drawer?: string;
  requireDrawer?: true;
  balanceSeen?: string;
  split?: true;
  splitTotal?: number;
  skipOpening?: true;
  cashInstead?: boolean;
  outside?: true;
  outsideNote?: string;
}

export interface BillRefundResult {
  refund: BillRefundView;
  balance: BillBalance;
  /** How the document this refund issued went; absent while the till is still to print it. */
  receipt?: RefundReceipt;
  /** This refund had already ended, completed or failed, before this send of the same press; false
   * when this send carried on a pending one. */
  replayed: boolean;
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
  log?: Logger;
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
  drawer?: string,
  splitTotal?: number,
  outside?: true,
): string {
  return fingerprint({
    paymentId,
    appliedAmount: money(decimal(appliedAmount)),
    tipAmount: money(decimal(tipAmount)),
    reason,
    ...(manualConfirmed ? { manualConfirmed: true } : {}),
    ...(cashInstead ? { cashInstead: true } : {}),
    ...(outside ? { outside: true } : {}),
    ...(splitTotal === undefined ? {} : { splitTotal }),
    ...(drawer === undefined ? {} : { drawer }),
    ...(overpaid ? { overpaid: true } : {}),
  });
}

async function resultOf(
  tx: Transaction,
  refund: RefundRow,
  { workingOrderId, paymentId }: { workingOrderId: string; paymentId: string },
  now: Date,
  replayed: boolean,
  originalMethod?: BillPaymentMethod,
): Promise<BillRefundResult> {
  const receipt = await readRefundReceipt(tx, workingOrderId, refund, originalMethod);
  return {
    refund: {
      ...toRefundView({ ...refund, paymentId }, originalMethod),
      ...failedRefundReturned(tx, refund),
    },
    balance: await readTillBalance(tx, workingOrderId, { now }),
    ...(receipt === undefined ? {} : { receipt }),
    replayed,
  };
}

export function parseRefundSource(body: Record<string, unknown>, req: BillRefundRequest) {
  if (body.drawer !== undefined) {
    if (typeof body.drawer !== "string") throw invalid("drawer");
    req.drawer = body.drawer;
  }
  if (body.split !== undefined) {
    if (
      body.split !== true ||
      (!req.outside && (req.drawer === undefined || req.manualConfirmed)) ||
      (req.keptTip
        ? req.overpaid || Number(req.appliedAmount)
        : !req.overpaid || Number(req.tipAmount))
    )
      throw invalid("split");
    req.split = true;
  }
  return req;
}

/** The bill payment a refund names, with the advance it paid if any, and its card's provider
 * record. */
export async function readRefundPayment(
  tx: Transaction,
  workingOrderId: string,
  paymentId: string,
): Promise<RefundPayment> {
  const [found] = await tx
    .select({
      payment: billPayments,
      advanceSaleId: billAdvances.advanceSaleId,
      advanceTotal: sales.total,
      kept: keptOfPaymentSql,
    })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .leftJoin(sales, eq(sales.id, billAdvances.advanceSaleId))
    .where(and(eq(billPayments.id, paymentId), eq(billPayments.workingOrderId, workingOrderId)));
  const provided =
    found?.payment.method === "card" ? await findPaymentByBillPayment(tx, paymentId) : undefined;
  return { found, provided };
}

export interface RefundPayment {
  found:
    | {
        payment: typeof billPayments.$inferSelect;
        advanceSaleId: string | null;
        /** What the advance it paid was issued for, in cents. */
        advanceTotal: number | null;
        kept: number;
      }
    | undefined;
  provided: Awaited<ReturnType<typeof findPaymentByBillPayment>> | undefined;
}

/**
 * How the payment goes back, for the profile check a refund makes before its transaction: in cash
 * (a booking's payment too; a refund going outside Waitron skips this check), to a card keyed on a
 * separate terminal (a `manual` provider row), or to a card on a connected reader. `undefined` when
 * the bill has no such payment, which the refund itself then refuses. No update in the tree sets a
 * payment's `method` or its provider row's `provider`.
 */
export function refundTender({ found, provided }: RefundPayment): TenderKind | undefined {
  if (found === undefined) return undefined;
  if (found.payment.method !== "card") return "cash";
  return provided?.provider === MANUAL_PROVIDER ? "hand-keyed-card" : "reader-card";
}

/** The reason a refund is stored with: the request's, or the fixed one for an overpaid refund. */
function tenderRefundReason(req: BillRefundRequest, locale: string): string {
  return req.overpaid ? overpaidRefundReason(locale) : req.reason;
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
  cfgLocale: string,
  paid?: RefundPayment,
) {
  const cashInstead = req.cashInstead === true;
  const { found, provided } = paid ?? (await readRefundPayment(tx, workingOrderId, paymentId));
  let print = refundFingerprint(
    paymentId,
    req.appliedAmount,
    req.tipAmount,
    req.reason,
    provided?.provider === MANUAL_PROVIDER && req.manualConfirmed === true,
    cashInstead,
    req.overpaid,
    req.drawer,
    req.splitTotal,
    req.outside,
  );
  const earlier = await findSubmission(tx, workingOrderId, req.submissionId);
  const parent = earlier.refund?.tenderId == null ? undefined : await refundParentOf(tx, paymentId);
  const advanceCorrectionId =
    req.overpaid && found?.advanceSaleId != null && earlier.refund?.saleId === found.advanceSaleId
      ? await correctionOfLeg(tx, earlier.refund.id)
      : undefined;
  if (parent?.kind === "tender") {
    const printWith = (reason: string) =>
      refundPrint({
        saleId: parent.saleId,
        tenderId: parent.tenderId,
        appliedAmount: decimalToCents(decimal(req.appliedAmount)),
        tipAmount: decimalToCents(decimal(req.tipAmount)),
        reason: reason.trim(),
        ...(advanceCorrectionId === undefined ? {} : { invoiceCorrectionId: advanceCorrectionId }),
        manualConfirmed: req.manualConfirmed === true,
        ...(cashInstead ? { cashInstead: true as const } : {}),
        ...(req.outside ? { outside: true as const } : {}),
        ...(req.splitTotal === undefined ? {} : { extraOf: req.splitTotal }),
        ...(req.drawer === undefined ? {} : { drawer: req.drawer }),
      });
    // The overpaid reason is in the box's language when the refund was made, which may since have
    // changed.
    const prints = (req.overpaid ? Object.values(OVERPAID_REFUND_REASON) : [req.reason]).map(
      printWith,
    );
    print =
      prints.find((candidate) => candidate === earlier.refund!.fingerprint) ??
      printWith(tenderRefundReason(req, cfgLocale));
  }
  const payment = found?.payment;
  const at = earlier.refund?.fingerprint === print ? new Date(earlier.refund.createdAt) : now;
  const permission: RefundPermission | undefined =
    payment === undefined
      ? undefined
      : refundNeedsOf(
          // A booking may have paid by any means, so its cash back needs what a card's does; so
          // does money given back outside Waitron.
          payment.method === "cash" && !req.outside ? "cash" : "card",
          provided?.provider === MANUAL_PROVIDER,
          payment.receivedAt !== null && (await receivedOnEarlierDay(tx, payment.receivedAt, at)),
          decimalToCents(decimal(req.tipAmount)) > 0,
        )[cashInstead || req.outside || payment.method !== "card" ? "inCash" : "toCard"];
  return { found, provided, print, earlier, permission, advanceCorrectionId };
}

/**
 * Cash and staff-confirmed standalone-terminal refunds are completed in this transaction. A
 * connected card refund is written `pending` before its provider is asked (design §6b), and the
 * bill is locked until the evidence settles it.
 */
export async function refundPayment(
  deps: BillRefundDeps,
  cfg: ActingConfig,
  workingOrderId: string,
  paymentId: string,
  req: BillRefundRequest,
  operator: ActingPerson & { attempts?: PinAttempts },
  /** The payment as read before the transaction, for checking an approver's PIN ahead of it. */
  paid?: RefundPayment,
): Promise<BillRefundResult> {
  if (
    req.overpaid &&
    decimalToCents(decimal(req.tipAmount)) > 0 &&
    !(await isCancelled(deps.db, workingOrderId))
  )
    throw invalid("overpaid");
  let release: (() => void) | undefined;
  let releaseFiling: (() => void) | undefined;
  /** The correction to file once a reader card's refund toward it is answered. */
  let toFile: string | undefined;
  try {
    const needed = async (): Promise<RefundPermission | undefined> => {
      // A split can need both permissions, whichever payment comes first.
      if (req.split)
        return (await overrideToCheck(
          deps.db,
          { sessionId: operator.sessionId, permission: "sale.refund" },
          req.override,
        ))
          ? "sale.refund"
          : "payment.take";
      return (
        await readRefundSubject(
          deps.db,
          workingOrderId,
          paymentId,
          req,
          deps.clock.now().instant,
          cfg.locale,
          paid,
        )
      ).permission;
    };
    const begin = (checked: SecretCheck | undefined) => {
      const override =
        operator.attempts === undefined ? undefined : withCheck(req.override, checked);
      let bookingRefunded = false;
      const processPayment = async (tx: Transaction, paymentId: string, req: BillRefundRequest) => {
        const applied = decimalToCents(decimal(req.appliedAmount));
        const tip = decimalToCents(decimal(req.tipAmount));
        const cashInstead = req.cashInstead === true;
        await requireEconomicWrite(tx, cfg, deps.admission);
        const dashboard = await checkBillActor(tx, cfg, operator);
        const reading = deps.clock.now();
        const { found, provided, print, earlier, permission, advanceCorrectionId } =
          await readRefundSubject(tx, workingOrderId, paymentId, req, reading.instant, cfg.locale);
        if (found === undefined || permission === undefined)
          throw new AppError("bill.payment_not_found", { paymentId });
        const { payment, advanceSaleId, advanceTotal, kept } = found;
        if (dashboard) {
          requireDashboardPermission(dashboard, permission);
          const allowed = req.keptTip ? !req.overpaid && applied === 0 : req.overpaid && tip === 0;
          const cash = !req.outside && (payment.method !== "card" || cashInstead);
          if (!allowed || cash !== (req.drawer !== undefined) || (cash && req.manualConfirmed))
            throw new AppError("bill.refund_unsupported", { paymentId });
        }
        const ownRepeat =
          earlier.refund?.fingerprint === print &&
          earlier.refund.requestedBy === operator.personId &&
          (await admitsOwnRepeat(tx, operator.personId, permission));
        const approver = ownRepeat
          ? undefined
          : dashboard
            ? { authorizedBy: operator.personId, permission, viaOverride: false }
            : await authorize(
                tx,
                { sessionId: operator.sessionId, permission, override },
                operator.attempts,
              );
        if (advanceTotal !== null && tookLessThanPaid({ ...payment, kept, total: advanceTotal }))
          return refuseAdvanceRefund(tx, advanceSaleId!, "bill.refund_of_advance", { paymentId });
        const advanceExcess = advanceSaleId !== null && req.overpaid && !req.keptTip && tip === 0;
        const advanceBalance =
          advanceExcess && (await wasReopened(tx, workingOrderId))
            ? await readBillBalance(tx, workingOrderId, { now: reading.instant })
            : undefined;
        // Once the deduction has been reversed, the advance's remaining money pays the bill.
        const finalSale = advanceBalance?.saleId;
        const backedOutExcess =
          finalSale !== undefined &&
          (await correctionPaymentSales(tx, finalSale)).some(
            (sale) => sale.saleId === advanceSaleId && sale.advance?.standing === false,
          );
        const guestAdvance =
          earlier.refund === undefined &&
          !advanceBalance &&
          (await checkGuestRefund(tx, workingOrderId, advanceSaleId)) &&
          advanceExcess &&
          !dashboard;
        const reopenedAdvance =
          advanceExcess && !backedOutExcess && (await isReopenedIn(tx, null, workingOrderId));
        // Giving back no more than this leaves the closed bill's own receipt right.
        const closedExcess =
          advanceExcess && earlier.refund === undefined
            ? (await advanceExcessesOnce(tx, workingOrderId)).find(
                (one) => one.paymentId === paymentId,
              )?.held
            : 0;
        if (
          advanceSaleId !== null &&
          !req.keptTip &&
          advanceCorrectionId === undefined &&
          !guestAdvance &&
          !reopenedAdvance &&
          !closedExcess &&
          !backedOutExcess
        ) {
          // Another till gave the excess back, which closed the bill.
          if (advanceBalance !== undefined && applied > decimalToCents(advanceBalance.overpaid))
            throw new AppError("bill.overpaid_changed", {
              workingOrderId,
              overpaid: advanceBalance.overpaid,
            });
          await refuseAdvanceRefund(tx, advanceSaleId, "bill.refund_of_advance", { paymentId });
        }

        if (earlier.refund !== undefined) {
          assertRefundReplay(earlier.refund, print, req.submissionId, req.outsideNote);
          if (earlier.refund.state === "pending") {
            await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);
            toFile = advanceCorrectionId;
            if (toFile !== undefined) releaseFiling = holdCorrectionFiling(deps.db, toFile);
            return {
              kind: "resume" as const,
              refundId: earlier.refund.id,
              tender: earlier.refund.tenderId !== null,
            };
          }
          return {
            kind: "done" as const,
            result: await resultOf(
              tx,
              earlier.refund,
              { workingOrderId, paymentId },
              reading.instant,
              true,
              payment.method,
            ),
          };
        }
        const reopened = await isReopenedIn(tx, null, workingOrderId);
        if (reopened) await refuseUnansweredCopiedBill(tx, [workingOrderId]);
        if (dashboard) await requireDashboardRefundBill(tx, workingOrderId, !!req.overpaid);
        else if (req.drawer !== undefined && !req.requireDrawer)
          throw new AppError("drawer.assignment_changed", {});
        if (
          req.requireDrawer &&
          req.drawer === undefined &&
          cfg.origin.source === "device" &&
          !(await deviceDrawer(tx, cfg.origin.deviceId)).drawerPrinterId
        )
          throw new AppError("drawer.assignment_changed", {});
        if (earlier.payment !== undefined) {
          throw new AppError("submission.id_reused", { submissionId: req.submissionId });
        }
        if (
          cashInstead &&
          (payment.method !== "card" || req.manualConfirmed === true || req.outside)
        )
          throw invalid("cashInstead");
        if (req.outside && req.manualConfirmed === true) throw invalid("outside");
        await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);

        const status = await requireRefundableBill(tx, workingOrderId, { closed: true });
        if (status !== "open") {
          await refuseRefundInProgress(tx, [workingOrderId]);
          await refusePendingPartPayment(tx, [workingOrderId], "any");
        } else {
          await refusePaymentInFlight(tx, [workingOrderId]);
          // Its close could not file the money once it has gone.
          if (reopened) await refuseGoodwillGivenAway(tx, deps, cfg, workingOrderId);
        }

        if (backedOutExcess) await refuseWhileCorrectionOpen(tx, finalSale);
        // A later share already sees the payout of the first.
        const checkBalance = req.balanceSeen !== undefined && !req.skipOpening;
        const balance =
          advanceBalance ??
          (dashboard || checkBalance || (req.overpaid && (status === "settled" || payment.held > 0))
            ? await readBillBalance(tx, workingOrderId, { now: reading.instant })
            : undefined);
        if (checkBalance) {
          const current = req.keptTip
            ? balance!.refundDestinations?.keptTip.find((choice) => choice.method === "cash")
                ?.maximum
            : refundableOverpaid(balance!);
          if (
            current === undefined ||
            decimalToCents(current) !== decimalToCents(decimal(req.balanceSeen!))
          )
            throw new AppError("bill.overpaid_changed", {
              workingOrderId,
              overpaid: money(refundableOverpaid(balance!)),
            });
        }
        let heldLimit: number | undefined;
        if (req.overpaid) {
          const excess = balance
            ? overpaidOf(balance, closedExcess)
            : status === "open" && reopened
              ? await reopenedOverpaid(tx, workingOrderId)
              : ((await excessOnIssuedSale(
                  tx,
                  workingOrderId,
                  await isCancelled(tx, workingOrderId),
                )) ?? (await readBillExcess(tx, workingOrderId)).excess);
          if (payment.held > 0) {
            const view = balance!.payments.find((p) => p.id === paymentId)!;
            heldLimit =
              decimalToCents(view.refundableWithoutOwing) - decimalToCents(view.refundable.tip);
          }
          // A different card may cover the meal while this bill still holds excess.
          const cashOrCard = req.drawer === undefined ? "card" : "cash";
          const limit = dashboard
            ? balance?.refundDestinations?.overpaid.find(
                (choice) =>
                  choice.method === (req.outside ? "outside_waitron" : cashOrCard) &&
                  choice.paymentId === paymentId &&
                  choice.available,
              )?.maximum
            : undefined;
          if (
            excess === undefined ||
            applied > decimalToCents(excess) ||
            (dashboard && !req.split && (limit === undefined || applied > decimalToCents(limit)))
          )
            throw new AppError("bill.overpaid_changed", {
              workingOrderId,
              overpaid: money(excess ?? ZERO),
            });
        }

        // A second till can still show the old Keep after a payout. The
        // payment's ordinary tip must never cover that second request.
        if (req.keptTip) {
          const remaining = await remainingKeptTip(tx, paymentId);
          if (applied !== 0 || tip > remaining)
            throw new AppError("bill.refund_exceeds_payment", {
              paymentId,
              applied: ZERO,
              tip: centsToDecimal(remaining),
            });
        }
        const parent =
          heldLimit !== undefined
            ? { kind: "payment" as const }
            : await refundParentOf(tx, paymentId, req.keptTip);
        if (parent.kind === "tender") {
          const booking = guestAdvance && payment.method === "booking_advance";
          const choice = cfg.receiptWay?.billId === workingOrderId ? cfg.receiptWay : null;
          if (booking && choice && bookingRefunded) throw invalid("receipt");
          if (booking) bookingRefunded = true;
          const correction =
            (guestAdvance || reopenedAdvance || closedExcess) && parent.saleId === advanceSaleId
              ? await openReopenedAdvanceCorrection(
                  tx,
                  deps,
                  cfg,
                  saleId(parent.saleId),
                  {
                    submissionId: guestAdvance ? req.submissionId : randomUUID(),
                    ...(booking && { bookingReceipt: choice }),
                    gross: decimal(req.appliedAmount),
                    reason: tenderRefundReason(req, cfg.locale),
                  },
                  { personId: operator.personId, authorization: approver! },
                )
              : undefined;
          const { refund, replayed } = await refundThroughTender(
            tx,
            deps,
            cfg,
            parent,
            { workingOrderId, paymentId },
            req,
            {
              requestedBy: operator.personId,
              authorizedBy: approver!.authorizedBy,
              viaOverride: approver!.viaOverride,
              reading,
            },
            backedOutExcess,
            // A booking may have paid by any means, so as with a card this till's drawer never held it.
            cashInstead || payment.method === "booking_advance",
            correction,
          );
          const correctionId = guestAdvance || closedExcess ? correction?.correction.id : undefined;
          if (refund.state === "completed") {
            if (correctionId !== undefined)
              await fileCorrectionIn(
                tx,
                deps,
                cfg,
                correctionId,
                { advanceCorrectionId: correctionId, billPaymentId: paymentId },
                operator.personId,
                isDeviceConfig(cfg) ? cfg.origin : null,
              );
            if (booking && isDeviceConfig(cfg))
              await releaseWhenNothingOwed(tx, deps, cfg, workingOrderId);
            if (isDeviceConfig(cfg) && (await isReopenedIn(tx, null, workingOrderId)))
              await issueIfFullyPaid(tx, deps, cfg, workingOrderId, operator.personId, {
                unattended: true,
                refundCompletedAt: refund.completedAt!,
              });
            return {
              kind: "done" as const,
              result: await resultOf(
                tx,
                refund,
                { workingOrderId, paymentId },
                reading.instant,
                replayed,
                payment.method,
              ),
            };
          }
          await refuseStoppingPendingPayment(tx, deps, cfg, workingOrderId);
          release = claimTenderRefund(deps.db, refund.id);
          toFile = correctionId;
          if (toFile !== undefined) releaseFiling = holdCorrectionFiling(deps.db, toFile);
          return { kind: "send" as const, refundId: refund.id, provider: undefined };
        }

        const held = await readOnePaymentMoney(tx, payment);
        const available =
          heldLimit !== undefined
            ? centsToDecimal(heldLimit)
            : payment.held > 0 && !req.keptTip
              ? centsToDecimal(usedByPayment(tx, [payment]).get(payment.id) ?? 0)
              : held.netApplied;
        const [refundable, refundableTip] =
          payment.state !== "received"
            ? [ZERO, ZERO]
            : provided === undefined
              ? [available, held.netTip]
              : await billCardRefundRemaining(tx, payment, provided, available, held.netTip);
        const appliedLimit = decimalToCents(refundable);
        const tipLimit = decimalToCents(refundableTip);
        // The same card may also have an ordinary tip. Return just the
        // remaining Keep without touching that tip or the meal.
        const returnsKeptTip =
          applied === 0 &&
          tip > 0 &&
          (req.keptTip
            ? tip <= tipLimit
            : tip < tipLimit && tip === (await remainingKeptTip(tx, paymentId)));
        if (!returnsKeptTip && !refundAmountsFit(applied, tip, appliedLimit, tipLimit)) {
          throw new AppError("bill.refund_exceeds_payment", {
            paymentId,
            applied: centsToDecimal(appliedLimit),
            tip: centsToDecimal(tipLimit),
          });
        }

        const manual = provided?.provider === MANUAL_PROVIDER && req.manualConfirmed === true;
        const notToCard = cashInstead || (req.outside === true && payment.method === "card");
        const connected = payment.method === "card" && !manual && !notToCard;
        const provider =
          connected && provided !== undefined
            ? await deps.refundProviderFor?.(provided.provider)
            : undefined;
        if (connected || notToCard) {
          if (provided === undefined || (connected && provider?.sendRefund === undefined))
            throw new AppError("bill.refund_unsupported", { paymentId });
          const money = notToCard && paymentReturned(tx, provided.provider, provided.paymentRef);
          if (money) throw new AppError("tender.refunded_elsewhere", { money });
          await assertReversible(tx, {
            provider: provided.provider,
            paymentRef: provided.paymentRef,
            kind: "refund",
            amount: centsToDecimal(applied + tip),
          });
        }
        const reserved = await insertRefundReservation(tx, cfg, {
          billPaymentId: paymentId,
          method: req.outside
            ? "outside_waitron"
            : payment.method === "card" && !cashInstead
              ? "card"
              : "cash",
          submissionId: req.submissionId,
          fingerprint: print,
          appliedAmount: applied,
          tipAmount: tip,
          reason: tenderRefundReason(req, cfg.locale),
          note: req.outsideNote,
          authorizedBy: approver!.authorizedBy,
          requestedBy: operator.personId,
          createdAt: reading.instant.toISOString(),
          manual,
          provider: connected ? provided!.provider : null,
          providerPaymentRef: connected ? provided!.paymentRef : null,
        });
        const refund = await completeRefundReservation(tx, deps, reading, reserved, {
          ...(req.drawer === undefined ? {} : { drawer: req.drawer }),
          manualPaymentRef: async () => provided!.paymentRef,
          openDrawer: (done, printers) =>
            req.skipOpening
              ? Promise.resolve()
              : enqueueRefundDrawer(
                  tx,
                  cfg,
                  done.id,
                  operator.personId,
                  {
                    authorizedBy: approver!.authorizedBy,
                    viaOverride: approver!.viaOverride,
                  },
                  printers,
                  cashInstead && req.drawer === undefined,
                ),
        });
        if (refund.state === "completed") {
          if (isDeviceConfig(cfg))
            await issueIfFullyPaid(tx, deps, cfg, workingOrderId, operator.personId, {
              unattended: true,
              refundCompletedAt: refund.completedAt!,
            });
          return {
            kind: "done" as const,
            result: await resultOf(
              tx,
              refund,
              { workingOrderId, paymentId },
              reading.instant,
              false,
              payment.method,
            ),
          };
        }

        await refuseStoppingPendingPayment(tx, deps, cfg, workingOrderId);
        // Inside the transaction, so no loop pass runs between the insert and the claim.
        release = claimTenderRefund(deps.db, refund.id);
        return { kind: "send" as const, refundId: refund.id, provider: provider! };
      };
      return withIssuanceTransaction(deps.db, async (tx) => {
        if (!req.split) return processPayment(tx, paymentId, req);
        const total = decimalToCents(decimal(req.keptTip ? req.tipAmount : req.appliedAmount));
        const { refund } = await findSubmission(tx, workingOrderId, req.submissionId);
        // The first payment holds the request id and whole amount. A retry must
        // still work when the completed refund has removed the cash offer.
        if (refund)
          return processPayment(tx, paymentId, {
            ...req,
            splitTotal: total,
            appliedAmount: centsToDecimal(refund.appliedAmount),
            tipAmount: centsToDecimal(refund.tipAmount),
          });
        const balance = await readBillBalance(tx, workingOrderId, {
          now: deps.clock.now().instant,
        });
        const offer = balance.refundDestinations?.[req.keptTip ? "keptTip" : "overpaid"].find(
          (choice) =>
            choice.method === (req.outside ? "outside_waitron" : "cash") && choice.available,
        );
        if (
          !offer?.shares ||
          offer.shares[0]?.paymentId !== paymentId ||
          total > decimalToCents(offer.maximum)
        )
          throw new AppError("bill.overpaid_changed", {
            workingOrderId,
            overpaid: money(refundableOverpaid(balance)),
          });
        let left = total;
        let first: BillRefundResult | undefined;
        for (const share of offer.shares) {
          const amount = Math.min(left, decimalToCents(share.amount));
          const payment = balance.payments.find((p) => p.id === share.paymentId)!;
          const part = await processPayment(tx, share.paymentId, {
            ...req,
            ...(first
              ? {
                  submissionId: randomUUID(),
                  skipOpening: true,
                  cashInstead: !req.outside && payment.method === "card",
                }
              : { splitTotal: total }),
            appliedAmount: centsToDecimal(req.keptTip ? 0 : amount),
            tipAmount: centsToDecimal(req.keptTip ? amount : 0),
          });
          if (part.kind !== "done") throw invalid("split");
          first ??= part.result;
          if (first.receipt?.way !== "listed" && part.result.receipt?.way === "listed")
            first.receipt = part.result.receipt;
          left -= amount;
          if (!left)
            return { kind: "done" as const, result: { ...first, balance: part.result.balance } };
        }
        throw invalid("split");
      });
    };
    const card = !req.cashInstead && !req.outside && paymentId;
    if (!(await findSubmission(deps.db, workingOrderId, req.submissionId)).refund)
      await checkBeforeRefund(deps, workingOrderId, card);
    const begun =
      operator.attempts === undefined
        ? await begin(undefined)
        : await withRefundPinCheck(
            deps.db,
            { sessionId: operator.sessionId, attempts: operator.attempts },
            req.override,
            needed,
            begin,
          );
    if (begun.kind === "done") return begun.result;
    let refusalReason: RefundRefusalReason | undefined;
    if (begun.kind === "send") {
      const held = release!;
      release = undefined;
      const provider = begun.provider;
      const result = await resolveClaimedRefund(
        provider === undefined ? deps : { ...deps, refundProviderFor: async () => provider },
        begun.refundId,
        "retry",
        held,
        cfg.origin,
      );
      refusalReason = result.refusalReason;
    } else if (begun.tender) {
      refusalReason = (await resumeTenderRefund(deps, begun.refundId, "retry")).refusalReason;
    } else {
      const result = await resumeBillCardRefund(deps, begun.refundId, "retry", cfg.origin);
      if (result.claimed) refusalReason = result.refusalReason;
    }
    const refundId = begun.refundId;
    if (toFile !== undefined) await fileAfterRefund(deps, cfg, toFile, refundId);
    return await withTransaction(deps.db, async (tx) => {
      const [refund] = await tx.select().from(refunds).where(eq(refunds.id, refundId));
      const result = await resultOf(
        tx,
        refund!,
        { workingOrderId, paymentId },
        deps.clock.now().instant,
        false,
      );
      if (result.refund.state === "failed" && refusalReason !== undefined) {
        result.refund.refusalReason = refusalReason;
      }
      return result;
    });
  } finally {
    release?.();
    releaseFiling?.();
  }
}

function overpaidOf(balance: BillBalance, inAdvance?: number) {
  const overpaid = inAdvance ? centsToDecimal(inAdvance) : ownOverpaid(balance);
  return decimalToCents(overpaid) > 0 ? overpaid : undefined;
}

/**
 * Reserves a refund of a settled bill's payment against the tender it became, as the receipt's
 * refund does, except that it may leave the bill owing (O14); a cash or hand-keyed one is completed
 * here. Answers the reservation, pending for a connected card, and whether an earlier send made it.
 */
async function refundThroughTender(
  tx: Transaction,
  deps: BillRefundDeps,
  cfg: ActingConfig,
  parent: Extract<RefundParent, { kind: "tender" }>,
  bill: { workingOrderId: string; paymentId: string },
  req: BillRefundRequest,
  by: {
    requestedBy: string;
    authorizedBy: string;
    viaOverride: boolean;
    reading: ReturnType<BillRefundDeps["clock"]["now"]>;
  },
  backedOutExcess: boolean,
  needsDrawer: boolean,
  correction?: CorrectionRead,
): Promise<{ refund: RefundRow; replayed: boolean }> {
  const cashInstead = req.cashInstead === true;
  const begun = await reserveTenderRefund(
    tx,
    cfg,
    parent.saleId,
    {
      submissionId: req.submissionId,
      tenderId: parent.tenderId,
      ...(req.splitTotal === undefined ? {} : { extraOf: centsToDecimal(req.splitTotal) }),
      ...(correction === undefined
        ? {}
        : {
            invoiceCorrection: {
              id: correction.correction.id,
              requestId: randomUUID(),
              cashRoute: true as const,
            },
          }),
      appliedAmount: req.appliedAmount,
      tipAmount: req.tipAmount,
      reason: tenderRefundReason(req, cfg.locale),
      ...(req.manualConfirmed === undefined ? {} : { manualConfirmed: req.manualConfirmed }),
      ...(cashInstead ? { cashInstead: true as const } : {}),
      ...(req.outside ? { outside: true as const, outsideNote: req.outsideNote } : {}),
      ...(req.drawer === undefined ? {} : { drawer: req.drawer }),
    },
    { requestedBy: by.requestedBy, authorizedBy: by.authorizedBy },
    by.reading.instant.toISOString(),
    { backend: deps.backend, reading: by.reading },
    correction,
    { mayLeaveOwing: true, backedOutExcess, reopenedAdvance: correction !== undefined },
  ).catch((error: unknown) => {
    throw asBillRefundRefusal(error, bill);
  });
  if (begun.replayed) return { refund: begun.refund, replayed: true };
  const refund = await carryNewTenderRefund(tx, deps, cfg.nodeId, by.reading, begun.refund, {
    ...(req.drawer === undefined ? {} : { drawer: req.drawer }),
    manualPaymentRef: async (reserved) => (await captureFor(tx, reserved))!.paymentRef,
    beforeCompletion: (reserved) => refuseUnlessProviderRefunds(tx, deps, reserved),
    openDrawer: (reserved, printers) =>
      req.skipOpening
        ? Promise.resolve()
        : enqueueRefundDrawer(
            tx,
            cfg,
            reserved.id,
            by.requestedBy,
            { authorizedBy: by.authorizedBy, viaOverride: by.viaOverride },
            printers,
            needsDrawer && req.drawer === undefined,
          ),
  });
  return { refund, replayed: false };
}
