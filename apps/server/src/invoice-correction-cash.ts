import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { billPayments, tenders, type Transaction } from "@waitron/db";
import type { RecordCorrectionInput } from "@waitron/core";
import type { Authorization } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  type Decimal,
} from "@waitron/shared";
import { approvalOfRefunds } from "./advance-reopening.js";
import { invalid } from "./bill-allocation.js";
import { onCashWay, receiptCashSources } from "./give-back-read.js";
import { fillFrom, giveBackRefundOf } from "./give-back-plan.js";
import {
  checkLegFileable,
  correctionLeft,
  readCorrectionLegs,
  readCorrectionMoney,
  readCorrectionRow,
} from "./invoice-correction-legs.js";
import {
  appliedRemainingOf,
  fileCorrectionIn,
  moneyOf,
  readInvoiceCorrection,
  uuidOf,
  type InvoiceCorrectionEndDeps,
  type InvoiceCorrectionView,
} from "./invoice-corrections.js";
import { deviceDrawer, enqueueRefundDrawer } from "./receipt-print.js";
import { readCorrectionPayments } from "./correction-payments.js";
import {
  admitsOwnRepeat,
  refundPermission,
  type RefundOf,
  type RefundPermission,
} from "./refund-permission.js";
import { carryNewTenderRefund } from "./tender-refund-completion.js";
import { refundPrint, reserveTenderRefund } from "./tender-refund-reservation.js";
import { toTenderRefundView } from "./tender-refunds.js";
import type { TenderRefundView } from "./tender-refund-types.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

const ZERO = decimal("0.00");

interface CorrectionCashRequest {
  drawer?: string;
  requireDrawer?: boolean;
  submissionId: string;
  amount: Decimal;
  tenderId?: string;
  cashInstead?: true;
  /** Some means Waitron has no part in gives the money back; a booking's payment only. */
  outside?: true;
  outsideNote?: string;
}

export function parseCorrectionCash(request: {
  drawer?: unknown;
  requireDrawer?: boolean;
  submissionId: unknown;
  amount: unknown;
  tenderId?: unknown;
  cashInstead?: unknown;
}): CorrectionCashRequest {
  if (request.drawer !== undefined && typeof request.drawer !== "string") throw invalid("drawer");
  const submissionId = uuidOf(request.submissionId, "submissionId");
  const amount = moneyOf(request.amount, "amount");
  if (compareDecimal(amount, ZERO) === 0) throw invalid("amount");
  if (request.cashInstead !== undefined && typeof request.cashInstead !== "boolean")
    throw invalid("cashInstead");
  if (request.cashInstead && request.tenderId !== undefined) throw invalid("cashInstead");
  return {
    ...(request.drawer === undefined ? {} : { drawer: request.drawer }),
    ...(request.requireDrawer && { requireDrawer: true }),
    ...(request.cashInstead ? { cashInstead: true as const } : {}),
    submissionId,
    amount,
    ...(request.tenderId === undefined ? {} : { tenderId: uuidOf(request.tenderId, "tenderId") }),
  };
}

async function cashSources(
  tx: Transaction,
  saleId: string,
  { tenderId, cashInstead }: CorrectionCashRequest,
) {
  const { sales: paying, tenders: payments } = await readCorrectionPayments(tx, saleId);
  if (cashInstead)
    return {
      paying,
      payments: receiptCashSources(payments),
    };
  if (tenderId === undefined)
    return {
      paying,
      payments: payments.filter(
        (row) => onCashWay(row) && compareDecimal(decimal(row.appliedRemaining), ZERO) > 0,
      ),
    };
  const card = payments.find((row) => row.method === "card" && row.tenderId === tenderId);
  if (card === undefined) throw new AppError("tender.refund_unavailable", { tenderId });
  if (card.pendingRefundId !== null) throw new AppError("tender.refund_in_progress", { tenderId });
  return { paying, payments: [card] };
}

/** `amount` cents from `payments` in order, each up to its money left; short when they hold less. */
function takenFrom<T extends { tenderId: string; appliedRemaining: string }>(
  amount: number,
  payments: readonly T[],
) {
  const byTender = new Map(payments.map((payment) => [payment.tenderId, payment]));
  return fillFrom(amount, payments, (payment) =>
    decimalToCents(decimal(payment.appliedRemaining)),
  ).legs.map((leg) => ({ payment: byTender.get(leg.tenderId)!, cents: leg.cents }));
}

/** The correction, its legs, the legs a repeat of `ask` wrote, the payments a first request
 * would take from, and the one refund rule's facts for the payout: as of `now`, or for a repeat as
 * of its first request, so whoever could make it can repeat it after the trading day changes. */
async function readCashPayout(
  tx: Transaction,
  correctionId: string,
  ask: CorrectionCashRequest,
  now: Date,
) {
  const correction = await readCorrectionRow(tx, correctionId);
  const legs = await readCorrectionLegs(tx, correctionId);
  const earlier = legs.refunds.filter((_, i) => legs.requestIds[i] === ask.submissionId);
  const sources =
    ask.tenderId === undefined && earlier.length === 0
      ? await cashSources(tx, correction.originalSaleId, ask)
      : undefined;
  const drawnFrom =
    sources === undefined
      ? earlier.flatMap((refund) => (refund.tenderId === null ? [] : [refund.tenderId]))
      : takenFrom(decimalToCents(ask.amount), sources.payments).map(
          ({ payment }) => payment.tenderId,
        );
  const at = earlier.length > 0 ? new Date(earlier[0]!.createdAt) : now;
  return {
    correction,
    legs,
    earlier,
    sources,
    refundOf: () =>
      giveBackRefundOf(
        tx,
        {
          way: ask.tenderId ?? "cash",
          cashInstead: ask.cashInstead === true || ask.tenderId !== undefined,
        },
        false,
        false,
        drawnFrom,
        at,
      ),
  };
}

/** The permission {@link giveCorrectionCash} asks for `ask` at `now`, read ahead of its write so an
 * approver's PIN is checked outside the write lock; the write asks again. */
export async function correctionCashPermission(
  tx: Transaction,
  correctionId: string,
  ask: CorrectionCashRequest,
  now: Date,
): Promise<RefundPermission> {
  return refundPermission(await (await readCashPayout(tx, correctionId, ask, now)).refundOf());
}

/**
 * Gives `request.amount` of the open correction `correctionId` back in cash with one drawer
 * opening, or outside Waitron with none, and, once the money back reaches the correction's gross,
 * files its corrective in the same transaction, on its refunds' own approval where that is enough
 * ({@link approvalOfRefunds}), else on `actor.authz`: a refused filing undoes the cash and the
 * drawer job. A repeat of the same submission answers its first legs.
 */
export async function giveCorrectionCash(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: DeviceRequestConfig,
  correctionId: string,
  ask: CorrectionCashRequest,
  actor: { personId: string; authz: RecordCorrectionInput["authz"] } & (
    | { authorization: Authorization }
    | {
        authorize: (of: RefundOf) => Promise<Authorization>;
        /** What `authorize` checks besides the person's right. */
        admit: () => Promise<void>;
      }
  ),
): Promise<{ correction: InvoiceCorrectionView; refunds: TenderRefundView[]; replayed: boolean }> {
  const reading = deps.clock.now();
  const amount = decimalToCents(ask.amount);
  const { correction, legs, earlier, sources, refundOf } = await readCashPayout(
    tx,
    correctionId,
    ask,
    reading.instant,
  );
  let authorization: Authorization | undefined;
  if (!("authorize" in actor)) authorization = actor.authorization;
  else {
    const of = await refundOf();
    if (
      earlier.length > 0 &&
      earlier.every((refund) => refund.requestedBy === actor.personId) &&
      (await admitsOwnRepeat(tx, actor.personId, refundPermission(of)))
    )
      await actor.admit();
    else authorization = await actor.authorize(of);
  }

  if (earlier.length > 0) {
    const given = earlier.reduce((sum, refund) => sum + refund.appliedAmount, 0);
    const paying = await readCorrectionPayments(tx, correction.originalSaleId);
    const originals: { id: string; method: string; saleId: string }[] = await tx
      .select({ id: tenders.id, method: tenders.method, saleId: tenders.saleId })
      .from(tenders)
      .where(
        inArray(
          tenders.saleId,
          paying.sales.map((sale) => sale.saleId),
        ),
      );
    const later = earlier.flatMap((row) => (row.billPaymentId === null ? [] : [row.billPaymentId]));
    if (later.length) {
      const paid = await tx
        .select({ id: billPayments.id, method: billPayments.method })
        .from(billPayments)
        .where(inArray(billPayments.id, later));
      for (const payment of paid) originals.push({ ...payment, saleId: correction.originalSaleId });
    }
    const samePayment = earlier.every(
      (refund) =>
        refund.method === "cash" &&
        originals.some(
          (original) =>
            original.id === refund.tenderId &&
            refund.fingerprint ===
              refundPrint({
                saleId: original.saleId,
                tenderId: original.id,
                appliedAmount: refund.appliedAmount,
                tipAmount: refund.tipAmount,
                reason: refund.reason,
                manualConfirmed: false,
                invoiceCorrectionId: correctionId,
                ...(original.method === "card" && { cashInstead: true as const }),
                ...(ask.drawer === undefined ? {} : { drawer: ask.drawer }),
              }) &&
            (ask.cashInstead ||
              (ask.tenderId !== undefined
                ? original.method === "card" && original.id === ask.tenderId
                : onCashWay(original))),
        ),
    );
    if (given !== amount || !samePayment)
      throw new AppError("submission.id_reused", { submissionId: ask.submissionId });
    const ordered = ask.cashInstead
      ? paying.sales.flatMap(({ saleId }) =>
          [false, true].flatMap((card) =>
            earlier.filter((row) =>
              originals.some(
                (original) =>
                  original.id === row.tenderId &&
                  original.saleId === saleId &&
                  onCashWay(original) !== card,
              ),
            ),
          ),
        )
      : earlier;
    return {
      correction: await readInvoiceCorrection(tx, deps.backend, cfg, correctionId),
      refunds: ordered.map(toTenderRefundView),
      replayed: true,
    };
  }
  if (ask.drawer !== undefined && !ask.requireDrawer)
    throw new AppError("drawer.assignment_changed", {});
  if (correction.state !== "open")
    throw new AppError("invoice_correction.not_open", { correctionId, state: correction.state });

  const { paying, payments } = sources ?? (await cashSources(tx, correction.originalSaleId, ask));
  const cashLeft = decimalToCents(appliedRemainingOf(payments));
  if (cashLeft < amount)
    throw new AppError("invoice_correction.cash_short", {
      correctionId,
      cashLeft: centsToDecimal(cashLeft),
      amount: ask.amount,
    });
  let unclaimed = correctionLeft(correction, legs.money);
  if (amount > unclaimed)
    throw new AppError("invoice_correction.leg_too_large", {
      correctionId,
      left: centsToDecimal(unclaimed),
    });

  if (
    ask.requireDrawer &&
    ask.drawer === undefined &&
    !ask.tenderId &&
    !(await deviceDrawer(tx, cfg.origin.deviceId)).drawerPrinterId
  )
    throw new AppError("drawer.assignment_changed", {});
  const drawer = ask.drawer === undefined ? {} : { drawer: ask.drawer };
  const planned = takenFrom(amount, payments);
  await checkLegFileable(
    tx,
    { backend: deps.backend, nodeId: cfg.nodeId },
    correction,
    correction.gross - unclaimed + amount,
    planned.map(({ payment }) => payment.saleId),
    paying,
  );

  const createdAt = reading.instant.toISOString();
  const refunds: TenderRefundView[] = [];
  for (const { payment, cents: leg } of planned) {
    const { refund: reserved } = await reserveTenderRefund(
      tx,
      cfg,
      payment.saleId,
      {
        ...drawer,
        submissionId: randomUUID(),
        tenderId: payment.tenderId,
        appliedAmount: centsToDecimal(leg),
        tipAmount: "0.00",
        reason: correction.reason,
        ...(payment.method === "card" ? { cashInstead: true } : {}),
        ...(ask.outside ? { outside: true, outsideNote: ask.outsideNote } : {}),
        invoiceCorrection: { id: correctionId, requestId: ask.submissionId, cashRoute: true },
      },
      {
        requestedBy: actor.personId,
        authorizedBy: authorization!.authorizedBy,
      },
      createdAt,
      { backend: deps.backend, reading },
      { correction, left: unclaimed, fileableChecked: true },
    );
    unclaimed -= leg;
    const refund = await carryNewTenderRefund(
      tx,
      deps,
      cfg.nodeId,
      reading,
      reserved,
      refunds.length === 0
        ? {
            ...drawer,
            openDrawer: (done, printers) =>
              enqueueRefundDrawer(
                tx,
                cfg,
                done.id,
                actor.personId,
                authorization!,
                printers,
                ask.drawer === undefined &&
                  planned.some(({ payment }) => payment.method !== "cash"),
              ),
          }
        : drawer,
    );
    refunds.push(
      toTenderRefundView({ ...refund, saleId: payment.saleId, tenderId: payment.tenderId }),
    );
  }

  const money = await readCorrectionMoney(tx, correctionId);
  if (money.completed + money.covered === correction.gross)
    await fileCorrectionIn(
      tx,
      deps,
      cfg,
      correctionId,
      (await approvalOfRefunds(tx, correction)) ?? actor.authz,
      actor.personId,
      cfg.origin,
    );
  return {
    correction: await readInvoiceCorrection(tx, deps.backend, cfg, correctionId),
    refunds,
    replayed: false,
  };
}
