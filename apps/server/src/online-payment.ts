import { approvedCheckout } from "./guest-approved-checkout.js";
import { tablePaymentOffered, tableReceiptEmailAvailable } from "./table-payment.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
import { earlierItemsBill } from "./pay-for-items.js";
import { reopenedColumn } from "./reopened-party-guard.js";
import { CANCELLED } from "./cancelled-bill.js";
import { refusePendingPartPayment, refusePaymentInFlight } from "./working-order-edit-state.js";
import { storeSentReceiptLanguage } from "./till-sale.js";
import type { KeyRing } from "@waitron/credentials";
import { verifyVisit } from "./guest-visit.js";
import { authenticateOrderKey } from "./collection-key.js";
import { answer } from "./collection-send.js";
import type { OnboardingIntent } from "./trading-config.js";
import type { PaymentPress, PaymentReply, PaymentStatus } from "./customer-menu-public.js";
import { clockUnconfirmedRefusal } from "./bill-payment-failures.js";
import {
  checkCheckout,
  checkoutDeclined,
  checkoutUrl,
  checkoutFailure,
  recoverCheckout,
  whileCreating,
  requestCheckoutCancellation,
  requestStaffCancellation,
  releaseCheckout,
  leaveCollection,
  matchingPayment,
  linkApprovedPayment,
  stopTime,
  onlinePaymentDue,
  saveCheckoutResult,
} from "./online-payment-result.js";
import { randomUUID } from "node:crypto";
import { type BillPaymentsLoopDeps, settleFromProviderRow } from "./bill-payments-loop.js";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  type Database,
  type Transaction,
  billPayments,
  tableExists,
  workingOrders,
  withTransaction,
} from "@waitron/db";
import { ONLINE_PAYMENT_PROVIDER } from "@waitron/composition";
import type { PolledPaymentProvider } from "@waitron/payments";
import {
  CheckoutCreationRefused,
  insertInitiated,
  payments,
  readPaymentsSettings,
} from "@waitron/payments";
import {
  AppError,
  type ErrorCode,
  matchLanguage,
  hasCode,
  decimal,
  centsToDecimal,
  addDecimal,
  subtractDecimal,
  compareDecimal,
  decimalToCents,
  isValidEmail,
} from "@waitron/shared";
import {
  checkTradingFor,
  checkIssuable,
  diskFullBeforePayment,
  checkCoveringPayment,
  findSubmission,
  requireOpenBill,
  checkPayingOffPrintedBill,
} from "./bill-payments.js";
import {
  GuestPaymentRefusal,
  paymentTarget,
  payingPhone,
  printedBillForPayment,
  refusePendingPhonePayment,
  type OnlinePayment,
} from "./guest-payment.js";
import { money, ZERO, confirmAllocation, invalid, MONEY } from "./bill-allocation.js";
import {
  billPaymentTotal,
  fundsOf,
  readBillFigures,
  readHeld,
  refuseBillHoldingMoney,
} from "./bill-payment-rows.js";
import { paidOnOldBox, refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { fingerprint } from "./parties.js";
import { withIssuanceTransaction } from "@waitron/core";
import { prepareIssueClock } from "@waitron/fiscal";
import { pinnedAt } from "./issue-moment.js";
import { withTransactionUndone } from "./undone-write.js";
import type { BillPaymentDeps } from "./bill-payment-types.js";
import type { TradingContext } from "./trading-context.js";
import { moveGuestDishes } from "./guest-payment-items.js";
import { checkGuestShare, saveGuestShare } from "./guest-split.js";
import { withdrawChangedOrder, reserveApprovedOrder } from "./guest-send.js";

const QUESTION_MS = 3000;

/** Carries a question's answer out of the payment's own steps. */
class Answered extends Error {
  constructor(readonly reply: { toBill: string } | { busy: true }) {
    super("answered");
  }
}

/** What `request` would charge for its dishes, from the payment's own steps, all undone. */
async function quoteDishes(...args: Parameters<typeof reserveOnlinePayment>) {
  const [deps, cfg, request] = args;
  try {
    await reserveOnlinePayment(deps, cfg, request, true);
  } catch (error) {
    if (error instanceof Answered) return error.reply;
    refuseGuest(request, error);
  }
  throw new Error("A question about dishes reached the payment");
}

export async function reserveOnlinePayment(
  deps: BillPaymentDeps,
  cfg: TradingContext,
  request: OnlinePayment,
  asking = false,
) {
  const began = performance.now();
  const prior = request.approvedOrder
    ? undefined
    : await findSubmission(deps.db, request.workingOrderId, request.submissionId);
  const emailAvailable =
    !prior?.payment &&
    !prior?.refund &&
    (request.visit
      ? await tableReceiptEmailAvailable(deps.db, deps)
      : request.receiptEmail !== null && (await deps.invoiceEmailAvailable?.(deps.db)) === true);
  const full = !asking && (await diskFullBeforePayment(deps));
  return (asking ? withTransactionUndone : withIssuanceTransaction)(
    deps.db,
    async (tx) => {
      if (asking && performance.now() - began > QUESTION_MS) throw new Answered({ busy: true });
      const { nodeId } = cfg;
      const { approvedOrder } = request;
      let workingOrderId = approvedOrder
        ? await reserveApprovedOrder(
            tx,
            { ...approvedOrder.deps, now: () => deps.clock.now().instant },
            request.visit.pass,
            approvedOrder.id,
          )
        : request.workingOrderId;
      const { submissionId, applied, tip, receiptEmail } = request;
      // The collection email belongs to the order and is erased on abandonment.
      const { visit } = request;
      const ownReceipt = !!visit && receiptEmail !== null;
      const print = fingerprint({
        applied,
        tip,
        ...(visit && {
          receiptEmail,
          pass: visit.pass,
          ...(approvedOrder && { approvedOrder: approvedOrder.id }),
          ...(typeof request.what === "object" && { workingOrderId }),
          language: visit.language,
          what:
            typeof request.what === "object"
              ? request.what.lines.map((line) => `${line.lineId} ${line.quantity}`).sort()
              : (request.what ?? "everything"),
          people: request.people,
        }),
      });
      if (visit && typeof request.what === "object") {
        const earlier = await earlierItemsBill(tx, workingOrderId, submissionId);
        if (earlier) workingOrderId = earlier.billId;
      }
      const previous = await findSubmission(tx, workingOrderId, submissionId);
      if (previous.payment || previous.refund) {
        const row = matchingPayment(previous, workingOrderId, print);
        if (!row) throw new AppError("submission.id_reused", { submissionId });
        const [saved] = await tx
          .select({ paymentRef: payments.paymentRef })
          .from(payments)
          .where(eq(payments.billPaymentId, row.id));
        return { paymentRef: saved!.paymentRef, created: false };
      }
      // Guest submission ids belong to one press across all order keys.
      const [used] = await tx
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(
          and(eq(billPayments.source, "customer"), eq(billPayments.submissionId, submissionId)),
        )
        .limit(1);
      if (used) throw new AppError("submission.id_reused", { submissionId });
      const reading = deps.clock.now();
      await checkTradingFor(tx, deps, cfg, reading);
      const phoneId = visit ? await payingPhone(tx, visit, reading.instant, workingOrderId) : null;
      if (
        deps.paymentsEnabled === false ||
        (visit &&
          ((!emailAvailable && receiptEmail === null) ||
            !(await tablePaymentOffered(tx, deps.paymentsEnabled))))
      )
        throw new GuestPaymentRefusal(409, "payment.not_offered");
      const readOrder = async (id: string) =>
        (
          await tx
            .select({
              source: workingOrders.source,
              reopened: reopenedColumn,
              status: workingOrders.status,
              cancelled: CANCELLED,
              revision: workingOrders.revision,
              receiptLocale: workingOrders.receiptLocale,
            })
            .from(workingOrders)
            .where(eq(workingOrders.id, id))
        )[0];
      let order = await readOrder(workingOrderId);
      if (!visit && order?.source !== "customer")
        throw new AppError("working_order.not_found", { workingOrderId });
      const printed =
        !!visit &&
        order?.status === "placed" &&
        !order.cancelled &&
        !ownReceipt &&
        !asking &&
        (request.what ?? "everything") === "everything" &&
        (await printedBillForPayment(tx, workingOrderId));
      if (!printed) await requireOpenBill(tx, workingOrderId);
      const payable = printed ? ({ invoiced: true, status: "placed" } as const) : {};
      if (visit && order?.reopened)
        throw new GuestPaymentRefusal(409, "bill.closed", { billId: workingOrderId });
      await refuseUnansweredCopiedBill(tx, [workingOrderId]);
      if (await onlinePaymentDue(tx, workingOrderId, reading.instant))
        throw new AppError("working_order.not_open", { workingOrderId });
      if (!visit) await refuseBillHoldingMoney(tx, [workingOrderId]);
      if (receiptEmail === null ? !visit : !isValidEmail(receiptEmail))
        throw invalid("delivery.recipient");
      if (receiptEmail !== null && !emailAvailable)
        throw new AppError("invoice_delivery.email_unavailable", {});
      if (!MONEY.test(applied)) throw invalid("applied");
      if (!MONEY.test(tip)) throw invalid("tip");
      const { held, advances } = await readHeld(tx, [workingOrderId]);
      let figures = await readBillFigures(tx, workingOrderId, advances);
      let funds = fundsOf(workingOrderId, figures.meal, held);
      let amount = figures.meal;
      if (phoneId) {
        await refusePendingPhonePayment(tx, phoneId);
        const covered = addDecimal(funds.received, funds.reserved);
        const owed = money(subtractDecimal(funds.total, covered));
        amount = owed;
        if (asking && !figures.discounts?.worked.takes)
          throw new GuestPaymentRefusal(409, "bill.no_discount");
        if (typeof request.what === "object") {
          if (!ownReceipt && !asking) throw new GuestPaymentRefusal(409, "payment.receipt_needed");
          workingOrderId = await moveGuestDishes(
            tx,
            cfg,
            deps.admission,
            workingOrderId,
            request.what,
            reading.instant,
            visit?.language,
          ).catch((error: unknown) => {
            if (!(error instanceof AppError) || !hasCode(error, "bill.below_advances")) throw error;
            const { advances: credited, excess } = error.params;
            const remaining = subtractDecimal(decimal(credited), decimal(excess));
            throw new GuestPaymentRefusal(409, "payment.amount_changed", {
              owed,
              toBill: money(subtractDecimal(figures.meal, remaining)),
            });
          });
          if (workingOrderId !== request.workingOrderId) {
            order = await readOrder(workingOrderId);
            const remaining = await billPaymentTotal(tx, request.workingOrderId, advances);
            figures = await readBillFigures(tx, workingOrderId, advances);
            amount = money(figures.meal);
            if (
              compareDecimal(remaining, covered) < 0 ||
              (!asking && compareDecimal(amount, applied) !== 0)
            )
              throw new GuestPaymentRefusal(409, "payment.amount_changed", {
                owed,
                toBill: amount,
              });
            funds = fundsOf(workingOrderId, amount, []);
          }
        }
        if (asking) throw new Answered({ toBill: amount });
        if (request.people)
          await checkGuestShare(tx, workingOrderId, request.people, request, reading.instant);
        if (
          (request.what === "amount" || request.what === "share") &&
          compareDecimal(applied, ZERO) > 0 &&
          compareDecimal(applied, amount) < 0
        ) {
          amount = applied;
        } else if (compareDecimal(amount, ZERO) <= 0 || compareDecimal(amount, applied) !== 0)
          throw new GuestPaymentRefusal(409, "payment.amount_changed", {
            owed: amount,
            toBill: amount,
          });
        else if (!ownReceipt && !printed)
          throw new GuestPaymentRefusal(409, "payment.receipt_needed");
      }
      if (visit) {
        await refusePaymentInFlight(tx, [workingOrderId], "fixed-online-allowed");
        if (printed) {
          await refusePendingPartPayment(tx, [workingOrderId], "any", "fixed-online-allowed");
          await checkPayingOffPrintedBill(
            tx,
            workingOrderId,
            { status: "placed", invoiced: true },
            funds,
            applied,
          );
        } else if (visit.language)
          await storeSentReceiptLanguage(
            tx,
            workingOrderId,
            order!,
            matchLanguage([visit.language], await readOfferedReceiptLanguages(tx)),
          );
      }
      await checkIssuable(
        tx,
        deps,
        cfg,
        workingOrderId,
        { payable, total: figures.meal, reading },
        {
          diskFull: () => full || (deps.disk?.noted() ?? false),
          ...(deps.log && { log: deps.log }),
        },
      );
      confirmAllocation(
        funds,
        { kind: "contribution", amount, payment: { method: "card", addedTip: tip } },
        (await readPaymentsSettings(tx)).doc,
        { applied, tip },
      );
      const origin = { source: "customer", deviceId: null } as const;
      await checkCoveringPayment(tx, deps, { ...cfg, origin }, workingOrderId, {
        payable,
        advances,
        figures,
      });
      await prepareIssueClock(tx, cfg, pinnedAt(deps.clock, reading));
      const [hold] = await tx
        .insert(billPayments)
        .values({
          ...origin,
          workingOrderId,
          submissionId,
          fingerprint: print,
          phoneId,
          kind: "contribution",
          method: "card",
          applied: decimalToCents(applied),
          tip: decimalToCents(tip),
          receiptEmail,
          ...(ownReceipt && { ownReceipt, invoiceType: "F2" as const }),
          state: "pending",
        })
        .returning({ id: billPayments.id });
      if (approvedOrder) await linkApprovedPayment(tx, approvedOrder.id, hold!.id);
      if (request.people)
        await saveGuestShare(tx, workingOrderId, submissionId, print, request.people);
      const paymentRef = randomUUID();
      await insertInitiated(tx, {
        origin,
        workingOrderId,
        nodeId,
        provider: ONLINE_PAYMENT_PROVIDER,
        paymentRef,
        amount: addDecimal(applied, tip),
        billPaymentId: hold!.id,
      });
      return { paymentRef, created: true };
    },
    deps.log,
  );
}

// A late charge belongs to refund recovery, even while its provider state is captured.
function released(row: Pick<typeof payments.$inferSelect, "state" | "resolutionOutcome">) {
  return row.state === "failed" || row.resolutionOutcome === "failed";
}

async function captureStatus(db: BillPaymentDeps["db"], id: string) {
  const [bill] = await db
    .select({ state: billPayments.state })
    .from(billPayments)
    .where(eq(billPayments.id, id));
  return bill?.state === "received" ? ("paid" as const) : ("waiting" as const);
}

const tablePaymentRefusals = new Set<ErrorCode>([
  "clock.unconfirmed",
  "clock.unusable",
  "storage.disk_full",
  "bill.reopened",
  "adjustment.no_longer_applies",
  "advance.correction_open",
  "sale.total_exceeds_simplified_limit",
]);

// Only a refusal before checkout can free the phone to submit a new payment.
function refuseGuest(request: OnlinePayment, error: unknown): never {
  if (
    typeof request.what === "object" &&
    error instanceof AppError &&
    error.code === "bill.reopened"
  )
    throw new GuestPaymentRefusal(409, "bill.closed", { billId: request.workingOrderId });
  if (request.visit && error instanceof AppError && tablePaymentRefusals.has(error.code))
    throw new GuestPaymentRefusal(409, error.code);
  throw error;
}

// A timed-out write may still commit. Only a saved request can answer "waiting".
const SAVE_MS = 4000;

export async function startOnlinePayment(...args: Parameters<typeof startCheckout>) {
  return (await startCheckout(...args))?.result ?? null;
}

async function startCheckout(
  deps: BillPaymentDeps,
  cfg: TradingContext,
  request: OnlinePayment,
  provider: PolledPaymentProvider,
  publicOrigin: string,
) {
  const reservation = await answerWithin(
    reserveOnlinePayment(deps, cfg, request),
    SAVE_MS,
    null,
  ).catch((error: unknown) => refuseGuest(request, error));
  if (!reservation) return null;
  const { paymentRef, created } = reservation;
  const redirectUrl = publicOrigin && new URL("/_order/back/" + paymentRef, publicOrigin).href;
  const waiting = { state: "waiting" } as const;

  async function checkout() {
    const key = and(
      eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
      eq(payments.paymentRef, paymentRef),
    );
    const [saved] = await deps.db.select().from(payments).where(key);
    if (released(saved!)) return { state: "cancelled" } as const;
    if (saved!.state === "captured")
      return { state: await captureStatus(deps.db, saved!.billPaymentId!) };
    if (saved!.state !== "initiated" || saved!.externalRef !== null || saved!.cancelRequestedAt)
      return waiting;
    const due = () =>
      onlinePaymentDue(deps.db, saved!.workingOrderId, deps.clock.now().instant, saved!.id);
    if (await due()) return waiting;
    const input = { paymentRef, amount: addDecimal(request.applied, request.tip), currency: "EUR" };
    const result = await (
      created
        ? provider.initiate({ ...input, redirectUrl })
        : recoverCheckout(
            deps.db,
            provider,
            input,
            saved!.checkoutId,
            () => !!redirectUrl && deps.admission.snapshot().state === "ready",
            redirectUrl,
          )
    ).catch(async (error: unknown) => {
      await checkoutFailure(deps, saved!, error);
      if (!created || !(error instanceof CheckoutCreationRefused)) return null;
      const now = deps.clock.now().instant;
      return withIssuanceTransaction(
        deps.db,
        async (tx) => {
          if (
            !(await releaseCheckout(tx, { id: saved!.id, checkoutId: null, cancelled: false }, now))
          )
            return null;
          await settleFromProviderRow(tx, { ...deps, cfg }, saved!.billPaymentId!, now);
          return { state: "cancelled" } as const;
        },
        deps.log,
      ).catch((failure: unknown) => {
        deps.log?.("warn", "payment.checkout_release_failed", {
          paymentRef,
          error: failure instanceof Error ? failure.name : "unknown",
        });
        return null;
      });
    });
    if (result?.state === "cancelled") return result;
    if (!result) return waiting;

    const now = deps.clock.now().instant;
    const changed = await saveCheckoutResult(deps.db, paymentRef, result, now);
    if (!changed) return waiting;
    if (result.state === "paid") {
      try {
        await withIssuanceTransaction(
          deps.db,
          (tx) => settleFromProviderRow(tx, { ...deps, cfg }, changed.id!, now),
          deps.log,
        );
      } catch (error) {
        if (clockUnconfirmedRefusal(error)) return waiting;
        throw error;
      }
      return { state: "paid" } as const;
    }
    if (result.state === "pending" && result.url && !changed.stopping && !(await due()))
      return { state: "pending", url: result.url, declined: result.declined } as const;
    return waiting;
  }

  const work = created ? whileCreating(deps.db, paymentRef, checkout) : checkout();
  return { paymentRef, result: (await answerWithin(work, 500, waiting)) ?? waiting };
}

async function answerWithin<T, W>(work: Promise<T>, ms: number, waiting: W) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof waiting>((resolve) => {
    timer = setTimeout(() => resolve(waiting), Math.max(0, ms));
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

export async function stopPhonePayment(
  deps: BillPaymentsLoopDeps,
  billId: string,
  paymentId: string,
) {
  deps.admission.require();
  const work = requestStaffCancellation(deps.db, billId, paymentId, deps.clock.now().instant);
  return (await answerWithin(work, SAVE_MS, false)) ? "requested" : "unavailable";
}

export async function refreshOnlinePayment(
  deps: BillPaymentsLoopDeps,
  provider: PolledPaymentProvider | undefined,
  workingOrderId: string,
  paymentRef: string,
  action: "back" | "return",
) {
  deps.admission.require();
  const key = and(
    eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
    eq(payments.source, "customer"),
    eq(payments.workingOrderId, workingOrderId),
    eq(payments.paymentRef, paymentRef),
  );
  const [row] = await deps.db.select().from(payments).where(key);
  if (!row?.billPaymentId) throw new AppError("working_order.not_found", { workingOrderId });
  if (released(row)) {
    if (
      provider &&
      action === "return" &&
      row.checkoutId &&
      !row.externalRef &&
      !deps.clockUnconfirmed?.()
    )
      await checkCheckout(
        deps,
        row,
        async () => provider,
        deps.clock.now().instant,
        () => deps.admission.snapshot().state !== "ready",
      );
    return "cancelled";
  }
  if (row.state === "captured") return captureStatus(deps.db, row.billPaymentId);
  if (row.state !== "initiated") return "waiting";
  const now = deps.clock.now().instant;
  if (action === "back" && !row.cancelRequestedAt) {
    if (
      (await answerWithin(requestCheckoutCancellation(deps.db, row.id, now), SAVE_MS, null)) ===
      null
    )
      return null;
    row.cancelRequestedAt = now.toISOString();
  }
  // The till leaves the saved cancellation for the payment worker, which has the venue credentials.
  if (!provider || deps.clockUnconfirmed?.()) return "waiting";
  const work = refresh(row, provider);
  return action === "back" ? answerWithin(work, 500, "waiting" as const) : work;

  async function refresh(row: typeof payments.$inferSelect, client: PolledPaymentProvider) {
    const release = await checkCheckout(
      deps,
      row,
      async () => client,
      now,
      () => deps.admission.snapshot().state !== "ready",
    );
    if (deps.clockUnconfirmed?.()) return "waiting";
    return withIssuanceTransaction(
      deps.db,
      async (tx) => {
        const at = deps.clock.now().instant;
        if (release) await releaseCheckout(tx, release, at);
        await settleFromProviderRow(tx, deps, row.billPaymentId!, at);
        const [saved] = await tx
          .select({ state: payments.state, resolutionOutcome: payments.resolutionOutcome })
          .from(payments)
          .where(key);
        if (released(saved!)) return "cancelled";
        return saved!.state === "captured" ? "paid" : "waiting";
      },
      deps.log,
    );
  }
}

/**
 * The online payment dependencies of a box in `mode`. Only a live box starts a checkout, because
 * practice has no pretend one; a checkout already started is still looked up and cancelled.
 */
export function onlinePaymentsIn(
  mode: OnboardingIntent | undefined,
  paymentsEnabled: boolean,
  provider: () => Promise<PolledPaymentProvider>,
) {
  if (mode === "live") return { paymentsEnabled, onlineProvider: provider };
  return {
    paymentsEnabled: false,
    onlineProvider: async (): Promise<PolledPaymentProvider> => ({
      ...(await provider()),
      initiate: async () => {
        throw new AppError("module.disabled", { module: "payments" });
      },
    }),
  };
}

export function guestPaymentRoutes(
  deps: Parameters<typeof collectionPaymentRoutes>[0],
  ring: KeyRing | undefined,
) {
  return ring && collectionPaymentRoutes(deps, ring);
}

export function collectionPaymentRoutes(
  deps: BillPaymentsLoopDeps & { onlineProvider: () => Promise<PolledPaymentProvider> },
  ring: KeyRing,
) {
  // A venue without SumUp credentials must still be able to start and serve its menu.
  const provider: PolledPaymentProvider = {
    provider: ONLINE_PAYMENT_PROVIDER,
    initiate: async (request) => (await deps.onlineProvider()).initiate(request),
    lookup: async (request) => (await deps.onlineProvider()).lookup(request),
    cancel: async (id) => (await deps.onlineProvider()).cancel(id),
  };
  return {
    writePayment: collectionPaymentWriter(deps, ring, provider),
    readPayment: collectionPaymentReader(deps.db),
    returnPayment: collectionPaymentReturn(deps, provider),
  };
}

export function collectionPaymentReturn(
  deps: BillPaymentsLoopDeps,
  provider: PolledPaymentProvider,
) {
  const refreshing = new Map<string, Promise<unknown>>();
  return async (paymentRef: string) => {
    const [row] = await deps.db
      .select({ workingOrderId: payments.workingOrderId })
      .from(payments)
      .where(
        and(
          eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
          eq(payments.source, "customer"),
          eq(payments.paymentRef, paymentRef),
        ),
      );
    if (!row?.workingOrderId) return null;
    let work = refreshing.get(paymentRef);
    if (!work) {
      work = refreshOnlinePayment(deps, provider, row.workingOrderId, paymentRef, "return")
        .catch((error: unknown) => {
          deps.log?.("warn", "payment.checkout_failed", {
            paymentRef,
            error: error instanceof Error ? error.name : "unknown",
          });
        })
        .finally(() => {
          setTimeout(() => refreshing.delete(paymentRef), 2000).unref();
        });
      refreshing.set(paymentRef, work);
    }
    await answerWithin(work, 500, null);
    return collectionPaymentReader(deps.db)(paymentRef);
  };
}

const paymentAmounts = {
  amount: payments.amount,
  applied: billPayments.applied,
  tip: billPayments.tip,
};

function paymentMoney(row: { amount: number; applied: number; tip: number }) {
  return {
    amount: centsToDecimal(row.amount),
    toBill: centsToDecimal(row.applied),
    tip: centsToDecimal(row.tip),
  };
}

const paymentFields = {
  approvedCheckout,
  state: payments.state,
  resolutionOutcome: payments.resolutionOutcome,
  checkoutId: payments.checkoutId,
  externalRef: payments.externalRef,
  stopping: payments.cancelRequestedAt,
  bill: billPayments.state,
  paymentRef: payments.paymentRef,
  ...paymentAmounts,
  createdAt: payments.createdAt,
  // Only an email to the guest's own address has their payment's id as its key and no staff member.
  emailQueued: sql<number>`${billPayments.phoneId} is not null and exists (
    select 1 from tenders t join invoice_deliveries d on d.sale_id = t.sale_id
    where t.bill_payment_id = ${billPayments.id} and d.request_key = ${billPayments.id}
      and d.medium = 'email' and d.person_id is null)`,
};

function publicPayments(tx: Transaction) {
  return tx
    .select(paymentFields)
    .from(payments)
    .innerJoin(billPayments, eq(payments.billPaymentId, billPayments.id));
}

function paymentStatus(
  db: Database,
  row: Awaited<ReturnType<typeof publicPayments>>[number],
): PaymentStatus {
  if (row.state === "refunded") return { state: "refunded", declined: false };
  if (released(row)) return { state: row.externalRef ? "waiting" : "stopped", declined: false };
  if (row.bill === "received")
    return { state: "paid", declined: false, ...(row.emailQueued && { emailQueued: true }) };
  if (row.state !== "initiated" || row.externalRef) return { state: "waiting", declined: false };
  return {
    state: row.checkoutId || row.stopping ? "waiting" : "starting",
    declined: checkoutDeclined(db, row.paymentRef),
  };
}

export async function phonePayments(
  tx: Transaction,
  db: Database,
  billId: string,
  phoneId: string,
  now: Date,
) {
  if (!(await tableExists(tx, "payments"))) return [];
  const rows = await publicPayments(tx).where(
    and(
      eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
      eq(payments.source, "customer"),
      or(
        eq(payments.workingOrderId, billId),
        inArray(
          payments.workingOrderId,
          tx
            .select({ id: workingOrders.id })
            .from(workingOrders)
            .where(eq(workingOrders.itemsPaidFrom, billId)),
        ),
      ),
      eq(billPayments.phoneId, phoneId),
    ),
  );
  return rows.map((row) => {
    const status = paymentStatus(db, row);
    const stopsAt = stopTime(row);
    const canPay =
      status.state === "waiting" &&
      row.state === "initiated" &&
      !row.externalRef &&
      !row.stopping &&
      (stopsAt === null || now.getTime() < Date.parse(stopsAt));
    return {
      paymentId: row.paymentRef,
      ...status,
      ...paymentMoney(row),
      stopsAt,
      payUrl: canPay ? checkoutUrl(db, row.paymentRef) : null,
    };
  });
}

export function collectionPaymentReader(db: BillPaymentDeps["db"]) {
  return async (paymentRef: string): Promise<PaymentStatus | null> => {
    const [row] = await publicPayments(db).where(
      and(
        eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
        eq(payments.source, "customer"),
        eq(payments.paymentRef, paymentRef),
      ),
    );
    if (!row) return null;
    return paymentStatus(db, row);
  };
}

export function collectionPaymentWriter(
  deps: BillPaymentsLoopDeps,
  ring: KeyRing,
  provider: PolledPaymentProvider,
) {
  // One question at a time for the whole box, because each holds the write lock.
  let questionOpen = false;
  return async (key: string, press: PaymentPress, origin: string): Promise<PaymentReply | null> => {
    const table = "table" in press ? press.table : undefined;
    const order = table
      ? {
          workingOrderId: table.billId,
          receiptEmail: table.receipt.kind === "email" ? table.receipt.email : null,
          payBy: null,
          expired: false,
          copied: false,
        }
      : await withTransaction(deps.db, async (tx) => {
          const now = deps.clock.now().instant.getTime();
          const collection = await authenticateOrderKey(tx, ring, key, now);
          if (!("paymentId" in press) || !("error" in collection) || collection.status !== 401)
            return collection;
          const visit = await verifyVisit(tx, ring, key, now);
          if ("error" in visit) return visit;
          const [own] = await tx
            .select({ workingOrderId: billPayments.workingOrderId })
            .from(billPayments)
            .innerJoin(payments, eq(payments.billPaymentId, billPayments.id))
            .where(
              and(
                eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
                eq(payments.source, "customer"),
                eq(payments.paymentRef, press.paymentId),
                eq(billPayments.phoneId, visit.phoneId),
              ),
            );
          if (!own) return collection;
          return { ...own, receiptEmail: "", payBy: null, expired: false, copied: false };
        });
    if ("error" in order) return { status: order.status, error: { code: order.error, params: {} } };
    const { workingOrderId, receiptEmail, payBy } = order;
    const start = "submissionId" in press;
    const saved = (condition: ReturnType<typeof eq>, paymentRef?: string) =>
      deps.db
        .select({
          paymentId: payments.paymentRef,
          billId: payments.workingOrderId,
          ...paymentAmounts,
          createdAt: payments.createdAt,
          phoneId: billPayments.phoneId,
          approvedCheckout,
        })
        .from(payments)
        .innerJoin(billPayments, eq(payments.billPaymentId, billPayments.id))
        .where(
          and(
            eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
            eq(payments.source, "customer"),
            paymentRef
              ? eq(payments.paymentRef, paymentRef)
              : eq(payments.workingOrderId, workingOrderId!),
            condition,
          ),
        )
        .limit(1);
    const savedOnly = order.expired || order.copied;
    if (!start && order.expired)
      return { status: 410, error: { code: "order.closed", params: {} } };
    let checkout;
    try {
      if (start) {
        const request: OnlinePayment = {
          receiptEmail,
          submissionId: press.submissionId,
          applied: decimal("table" in press ? press.table.toBill : press.expectedTotal),
          tip: decimal(table?.tip ?? "0"),
          ...paymentTarget(deps, ring, key, table, workingOrderId),
        };
        if ("asking" in press) {
          if (questionOpen || deps.disk?.noted()) return { busy: true };
          questionOpen = true;
          return await quoteDishes(deps, deps.cfg, request).finally(() => (questionOpen = false));
        }
        if (savedOnly && workingOrderId) {
          const previous = await findSubmission(deps.db, workingOrderId, press.submissionId);
          if (!previous.payment && !previous.refund) {
            if (order.expired) return { status: 410, error: { code: "order.closed", params: {} } };
            return { status: 409, error: { code: "copied_bill.unanswered", params: {} } };
          }
          const { applied, tip } = request;
          if (!matchingPayment(previous, workingOrderId, fingerprint({ applied, tip })))
            return { status: 409, error: { code: "submission.id_reused", params: {} } };
        } else {
          const begin = () => startCheckout(deps, deps.cfg, request, provider, origin);
          const result = request.approvedOrder ? await answer(begin) : await begin();
          if (result && "error" in result) {
            // Checkout rolled back. Withdraw separately unless another Pay has reserved the order.
            if (request.approvedOrder && result.error.code === "order.changed")
              await withdrawChangedOrder(request.approvedOrder.deps, key, request.approvedOrder.id);
            return result;
          }
          checkout = result;
        }
      }
    } catch (error) {
      if (error instanceof GuestPaymentRefusal)
        return { status: error.status, error: { code: error.code, params: error.params } };
      if (!(error instanceof AppError)) throw error;
      if (
        table &&
        (error.code === "bill.payments_received" || error.code === "working_order.not_open")
      )
        return { status: 409, error: { code: "bill.closed", params: { billId: workingOrderId } } };
      if (table && hasCode(error, "set_menu.moves_with_set_menu"))
        return { status: 409, error: { code: error.code, params: error.params } };
      if (table?.what.kind === "dishes" && error.code === "order.payment_in_flight")
        return { status: 409, error: { code: "bill.payment_in_progress", params: {} } };
      if (table && ["bill.refund_in_progress", "order.payment_in_flight"].includes(error.code))
        return { status: 409, error: { code: error.code, params: { billId: workingOrderId } } };
      if (hasCode(error, "bill.allocation_changed")) {
        const toBill = error.params.preview.applied;
        return {
          status: 409,
          error: { code: "payment.amount_changed", params: { toBill, owed: toBill } },
        };
      }
      if (error.code === "copied_bill.unanswered" || error.code === "bill.tip_not_allowed")
        return { status: 409, error: { code: error.code, params: {} } };
      if (error.code === "bill.payments_received" || error.code === "working_order.not_open") {
        const [current] = await deps.db
          .select({ status: workingOrders.status, paidOnOldBox })
          .from(workingOrders)
          .where(eq(workingOrders.id, workingOrderId!));
        if (current?.status === "settled" || current?.paidOnOldBox)
          return {
            status: 409,
            error: { code: "order.not_payable", params: { state: "paid" } },
          };
        const [pending] = await saved(inArray(billPayments.state, ["pending", "received"]));
        if (pending)
          return {
            status: 409,
            error: { code: "payment.in_progress", params: { paymentId: pending.paymentId } },
          };
        if (
          (current?.status === "open" || current?.status === "abandoned") &&
          payBy &&
          Date.parse(payBy) <= deps.clock.now().instant.getTime()
        )
          return {
            status: 409,
            error: { code: "order.not_payable", params: { state: "expired" } },
          };
        if (current?.status === "abandoned")
          return {
            status: 409,
            error: { code: "order.not_payable", params: { state: "cancelled" } },
          };
      }
      if (
        [
          "submission.id_reused",
          "invoice_delivery.email_unavailable",
          "working_order.not_open",
          "bill.payments_received",
        ].includes(error.code)
      )
        return { status: 409, error: { code: error.code, params: {} } };
      throw error;
    }
    if (checkout === null) return null;
    const [row] = await saved(
      start
        ? eq(billPayments.submissionId, press.submissionId)
        : eq(payments.paymentRef, press.paymentId),
      checkout?.paymentRef,
    );
    if (!row) return { status: 401, error: { code: "pass.invalid", params: {} } };
    if (
      !start &&
      (await refreshOnlinePayment(deps, provider, row.billId, row.paymentId, "back")) === null
    )
      return null;
    const status = await collectionPaymentReader(deps.db)(row.paymentId);
    if (!status) return null;
    if (!start && press.leave && status.state === "stopped")
      await withTransaction(deps.db, (tx) =>
        leaveCollection(tx, row.billId, deps.clock.now().instant),
      );
    const pending = checkout?.result.state === "pending" ? checkout.result : null;
    return {
      payment: {
        paymentId: row.paymentId,
        ...status,
        payUrl: status.state === "waiting" ? (pending?.url ?? null) : null,
        ...paymentMoney(row),
        stopsAt: row.phoneId ? stopTime(row) : payBy,
      },
    };
  };
}
