import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { tenders, type Transaction } from "@waitron/db";
import type { Authorization, AuthzInput } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  type Decimal,
} from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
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
  type InvoiceCorrectionDeps,
  type InvoiceCorrectionView,
} from "./invoice-corrections.js";
import { enqueueRefundDrawer } from "./receipt-print.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { carryNewTenderRefund } from "./tender-refund-completion.js";
import { reserveTenderRefund } from "./tender-refund-reservation.js";
import { toTenderRefundView } from "./tender-refunds.js";
import type { TenderRefundView } from "./tender-refund-types.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

const ZERO = decimal("0.00");

interface CorrectionCashRequest {
  submissionId: string;
  amount: Decimal;
  tenderId?: string;
}

export function parseCorrectionCash(request: {
  submissionId: unknown;
  amount: unknown;
  tenderId?: unknown;
}): CorrectionCashRequest {
  const submissionId = uuidOf(request.submissionId, "submissionId");
  const amount = moneyOf(request.amount, "amount");
  if (compareDecimal(amount, ZERO) === 0) throw invalid("amount");
  return {
    submissionId,
    amount,
    ...(request.tenderId === undefined ? {} : { tenderId: uuidOf(request.tenderId, "tenderId") }),
  };
}

async function cashSources(tx: Transaction, saleId: string, tenderId: string | undefined) {
  const payments = await readRefundableTenders(tx, saleId);
  if (tenderId === undefined)
    return payments.filter(
      (row) => row.method === "cash" && compareDecimal(decimal(row.appliedRemaining), ZERO) > 0,
    );
  const card = payments.find((row) => row.method === "card" && row.tenderId === tenderId);
  if (card === undefined) throw new AppError("tender.refund_unavailable", { tenderId });
  if (card.pendingRefundId !== null) throw new AppError("tender.refund_in_progress", { tenderId });
  return [card];
}

/**
 * Gives `request.amount` of the open correction `correctionId` back in cash, spread over the
 * invoice's cash payments oldest first with one drawer opening, and, once the money back reaches the
 * correction's gross, files its corrective in the same transaction: a refused filing undoes the cash and the
 * drawer job. A repeat of the same submission answers its first legs.
 */
export async function giveCorrectionCash(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: DeviceRequestConfig,
  correctionId: string,
  ask: CorrectionCashRequest,
  actor: { personId: string; authz: AuthzInput } & (
    { authorization: Authorization } | { authorize: (replayed: boolean) => Promise<Authorization> }
  ),
): Promise<{ correction: InvoiceCorrectionView; refunds: TenderRefundView[]; replayed: boolean }> {
  const correction = await readCorrectionRow(tx, correctionId);
  const legs = await readCorrectionLegs(tx, correctionId);
  // One request's links share one time, so these stay in payment order.
  const earlier = legs.refunds.filter((_, i) => legs.requestIds[i] === ask.submissionId);
  const authorization =
    "authorize" in actor ? await actor.authorize(earlier.length > 0) : actor.authorization;
  const cashInstead = ask.tenderId !== undefined;
  if (earlier.length > 0) {
    const given = earlier.reduce((sum, refund) => sum + refund.appliedAmount, 0);
    const originals = await tx
      .select({ id: tenders.id, method: tenders.method })
      .from(tenders)
      .where(eq(tenders.saleId, correction.originalSaleId));
    const samePayment = earlier.every(
      (refund) =>
        refund.method === "cash" &&
        originals.some(
          (original) =>
            original.id === refund.tenderId &&
            (cashInstead
              ? original.method === "card" && original.id === ask.tenderId
              : original.method === "cash"),
        ),
    );
    if (given !== decimalToCents(ask.amount) || !samePayment)
      throw new AppError("submission.id_reused", { submissionId: ask.submissionId });
    return {
      correction: await readInvoiceCorrection(tx, deps.backend, cfg, correctionId),
      refunds: earlier.map(toTenderRefundView),
      replayed: true,
    };
  }
  if (correction.state !== "open")
    throw new AppError("invoice_correction.not_open", { correctionId, state: correction.state });

  const amount = decimalToCents(ask.amount);
  const payments = await cashSources(tx, correction.originalSaleId, ask.tenderId);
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

  await checkLegFileable(
    tx,
    { backend: deps.backend, nodeId: cfg.nodeId },
    correction,
    correction.gross - unclaimed + amount,
  );

  const reading = deps.clock.now();
  const createdAt = reading.instant.toISOString();
  const refunds: TenderRefundView[] = [];
  let left = amount;
  for (const payment of payments) {
    if (left === 0) break;
    const leg = Math.min(left, decimalToCents(decimal(payment.appliedRemaining)));
    left -= leg;
    const { refund: reserved } = await reserveTenderRefund(
      tx,
      cfg,
      correction.originalSaleId,
      {
        submissionId: randomUUID(),
        tenderId: payment.tenderId,
        appliedAmount: centsToDecimal(leg),
        tipAmount: "0.00",
        reason: correction.reason,
        ...(cashInstead ? { cashInstead: true } : {}),
        invoiceCorrection: { id: correctionId, requestId: ask.submissionId, cashRoute: true },
      },
      {
        requestedBy: actor.personId,
        authorizedBy: authorization.authorizedBy,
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
            openDrawer: (done, printers) =>
              enqueueRefundDrawer(
                tx,
                cfg,
                done.id,
                actor.personId,
                authorization,
                printers,
                cashInstead,
              ),
          }
        : {},
    );
    refunds.push(toTenderRefundView(refund));
  }

  if ((await readCorrectionMoney(tx, correctionId)).completed === correction.gross)
    await fileCorrectionIn(tx, deps, cfg, correctionId, actor.authz, actor.personId, {
      print: true,
    });
  return {
    correction: await readInvoiceCorrection(tx, deps.backend, cfg, correctionId),
    refunds,
    replayed: false,
  };
}
