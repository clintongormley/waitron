import { correctionFunds } from "./correction-payments.js";
import { capturesFor } from "./tender-refunds.js";
import { remainingKeptTip } from "./kept-tip-shares.js";
import { and, eq, or, sql } from "drizzle-orm";
import {
  invoiceCorrectionRefunds,
  billAdvances,
  refunds,
  saleLines,
  tenders,
  type Transaction,
} from "@waitron/db";
import { refuseUncorrectableAdvance } from "./advance-reopening.js";
import { advancesTakenOff, refusePlainRefundOfAdvance } from "./advance-taken-off.js";
import type { FiscalBackend, TrustedReading } from "@waitron/fiscal";
import type { Authorization } from "@waitron/identity";
import { assertReversible } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  isUuid,
  saleId as brandSaleId,
} from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import {
  checkCorrectionLeg,
  linkRefundToCorrection,
  readCorrectionRow,
  openCorrectionOf,
  correctionOpenRefusal,
  type CorrectionRead,
} from "./invoice-correction-legs.js";
import { readCorrectableNow } from "./invoice-corrections.js";
import { fingerprint } from "./parties.js";
import {
  canRetryCollection,
  emergencyRefundTenders,
  returnedElsewhere,
  paymentReturned,
} from "./closed-bill-money.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { canonicaliseUuid } from "./till-session.js";
import type { CustomerRequestConfig, SaleOriginConfig } from "./trading-context.js";
import type { TenderRefundReservationRequest } from "./tender-refund-types.js";
import "./errors.js";

export function moneyCents(value: unknown, field: string): number {
  if (typeof value !== "string" || !/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw invalid(field);
  return decimalToCents(decimal(value.replace(/^0+(?=\d)/, "")));
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !isUuid(value)) throw invalid(field);
  return canonicaliseUuid(value)!;
}

/** What a refund request is checked against on a repeat of its submission id. */
export function refundPrint(fields: {
  saleId: string;
  tenderId: string;
  appliedAmount: number;
  tipAmount: number;
  reason: string;
  manualConfirmed: boolean;
  drawer?: string;
  cashInstead?: true;
  outside?: true;
  invoiceCorrectionId?: string;
  extraOf?: number;
}): string {
  return fingerprint({
    saleId: fields.saleId,
    tenderId: fields.tenderId,
    appliedAmount: centsToDecimal(fields.appliedAmount),
    tipAmount: centsToDecimal(fields.tipAmount),
    reason: fields.reason,
    manualConfirmed: fields.manualConfirmed,
    ...(fields.drawer === undefined ? {} : { drawer: fields.drawer }),
    ...(fields.cashInstead ? { cashInstead: true } : {}),
    ...(fields.outside ? { outside: true } : {}),
    ...(fields.invoiceCorrectionId === undefined
      ? {}
      : { invoiceCorrectionId: fields.invoiceCorrectionId }),
    ...(fields.extraOf === undefined ? {} : { extraOf: centsToDecimal(fields.extraOf) }),
  });
}

/** The fiscal backend and the clock reading a refund outside Correct invoice is checked with. */
export interface RefundFiscal {
  collectionCancellation?: boolean;
  backend: FiscalBackend;
  reading: TrustedReading;
}

/** The correction the refund `refundId` is a leg of, if any. */
export async function correctionOfLeg(
  tx: Transaction,
  refundId: string,
): Promise<string | undefined> {
  const [leg] = await tx
    .select({ id: invoiceCorrectionRefunds.invoiceCorrectionId })
    .from(invoiceCorrectionRefunds)
    .where(eq(invoiceCorrectionRefunds.tenderRefundId, refundId));
  return leg?.id;
}

type RefundActor = { requestedBy: string } & (
  { authorizedBy: string } | { authorize: () => Promise<Authorization> }
);

/** Whether `saleId` is an advance's own receipt. One the old box took after the copy a takeover used
 * comes back with no `bill_advances` row; the invoice that took it off still says so. */
export async function isPartPayment(tx: Transaction, saleId: string): Promise<boolean> {
  const [advance] = await tx
    .select({ saleId: billAdvances.advanceSaleId })
    .from(billAdvances)
    .where(eq(billAdvances.advanceSaleId, saleId));
  return advance !== undefined || (await advancesTakenOff(tx, [saleId])).has(saleId);
}

export function refundAmountsFit(applied: number, tip: number, left: number, tipLeft: number) {
  return applied <= left && (tip === 0 || (applied === left && tip <= tipLeft));
}

/** A tip is not on the invoice, so a payment's tip may come back on its own, up to what is left of
 * it; with payment money, as {@link refundAmountsFit}. */
export function tenderRefundAmountsFit(
  applied: number,
  tip: number,
  left: number,
  tipLeft: number,
) {
  return applied === 0 ? tip <= tipLeft : refundAmountsFit(applied, tip, left, tipLeft);
}

export function assertRefundReplay(
  refund: { fingerprint: string; note: string | null },
  fingerprint: string,
  submissionId: string,
  note: string | null = null,
): void {
  if (refund.fingerprint !== fingerprint || refund.note !== note)
    throw new AppError("submission.id_reused", { submissionId });
}

async function billPaymentOf(tx: Transaction, tenderId: string) {
  const [tender] = await tx
    .select({ paymentId: tenders.billPaymentId })
    .from(tenders)
    .where(eq(tenders.id, tenderId));
  return tender?.paymentId;
}

export async function insertRefundReservation(
  tx: Transaction,
  cfg: SaleOriginConfig | CustomerRequestConfig,
  fields: Omit<
    typeof refunds.$inferInsert,
    "state" | "source" | "deviceId" | "nodeId" | "keptTipAmount"
  >,
) {
  const tip = fields.tipAmount ?? 0;
  const paymentId =
    tip && fields.tenderId ? await billPaymentOf(tx, fields.tenderId) : fields.billPaymentId;
  const keptTipAmount = tip && paymentId ? Math.min(tip, await remainingKeptTip(tx, paymentId)) : 0;
  const [refund] = await tx
    .insert(refunds)
    .values({ ...fields, keptTipAmount, ...cfg.origin, nodeId: cfg.nodeId, state: "pending" })
    .returning();
  return refund!;
}

export async function reserveTenderRefund(
  tx: Transaction,
  cfg: SaleOriginConfig | CustomerRequestConfig,
  saleId: string,
  request: TenderRefundReservationRequest,
  actor: RefundActor | { requestedBy: null; authorizedBy: null },
  createdAt: string,
  fiscal: RefundFiscal,
  /** The correction `request.invoiceCorrection` names, as the caller read it in this transaction;
   * set only by server code, never from a request body. */
  correctionRead?: CorrectionRead,
  /** O14: a refund of a settled bill's payment may leave the bill owing, so it is not held to what
   * the sale could give back without a correction. */
  {
    mayLeaveOwing = false,
    reopenedAdvance = false,
    backedOutExcess = false,
    tipUsedPrint,
  }: {
    mayLeaveOwing?: boolean;
    reopenedAdvance?: boolean;
    backedOutExcess?: boolean;
    /** A tip used to pay its bill, stored with this in place of the refund's own {@link refundPrint};
     * the caller answers a repeat. It pays no money out, so another box's refund does not stop it. */
    tipUsedPrint?: string;
  } = {},
): Promise<{
  refund: typeof refunds.$inferSelect;
  replayed: boolean;
}> {
  const submissionId = uuid(request.submissionId, "submissionId");
  const tenderId = uuid(request.tenderId, "tenderId");
  const appliedAmount = moneyCents(request.appliedAmount, "appliedAmount");
  const tipAmount = moneyCents(request.tipAmount, "tipAmount");
  if (appliedAmount + tipAmount === 0 || appliedAmount + tipAmount > 99999999999999) {
    throw invalid("appliedAmount");
  }
  if (
    typeof request.reason !== "string" ||
    request.reason.trim() === "" ||
    request.reason.length > 500
  ) {
    throw invalid("reason");
  }
  if (request.manualConfirmed !== undefined && typeof request.manualConfirmed !== "boolean")
    throw invalid("manualConfirmed");
  const correctionLink =
    request.invoiceCorrection === undefined
      ? undefined
      : {
          id: uuid(request.invoiceCorrection.id, "invoiceCorrection"),
          requestId: uuid(request.invoiceCorrection.requestId, "invoiceCorrection"),
          ...(request.invoiceCorrection.cashRoute === true ? { cashRoute: true as const } : {}),
        };
  const reason = request.reason.trim();
  const print = refundPrint({
    saleId,
    tenderId,
    appliedAmount,
    tipAmount,
    reason,
    manualConfirmed: request.manualConfirmed === true,
    ...(request.drawer === undefined ? {} : { drawer: request.drawer }),
    ...(request.cashInstead ? { cashInstead: true } : {}),
    ...(request.outside ? { outside: true } : {}),
    ...(correctionLink === undefined ? {} : { invoiceCorrectionId: correctionLink.id }),
    ...(request.extraOf === undefined ? {} : { extraOf: moneyCents(request.extraOf, "extraOf") }),
  });
  await resolveTransactionScope(tx, saleId);
  const [earlier] = await tx
    .select()
    .from(refunds)
    .where(
      and(
        or(
          eq(refunds.saleId, saleId),
          correctionLink ? eq(refunds.billPaymentId, tenderId) : undefined,
        ),
        eq(refunds.submissionId, submissionId),
      ),
    );
  if (earlier !== undefined) {
    assertRefundReplay(earlier, print, submissionId, request.outsideNote);
    if ("authorize" in actor) await actor.authorize();
    return { refund: earlier, replayed: true };
  }
  const notToCard = request.cashInstead || request.outside;
  if (
    tipUsedPrint === undefined &&
    emergencyRefundTenders(tx, [saleId]).has(tenderId) &&
    (notToCard || !(await canRetryCollection(tx, tenderId)))
  )
    throw new AppError("tender.refunded_on_another_box", { tenderId });
  const money = notToCard && returnedElsewhere(tx, sql`paid.id = ${tenderId}`);
  if (money) throw new AppError("tender.refunded_elsewhere", { money });
  // A correction's legs on its own invoice meet the refusal opening one would now; a leg on an
  // advance its invoice took off is checked by checkCorrectionLeg.
  if (correctionLink === undefined) {
    const open = await openCorrectionOf(tx, saleId);
    // `tipUseRefusal` decides whether an open correction stops a tip being used.
    if (open !== undefined && tipUsedPrint === undefined) {
      // A kept tip can predate the waiting correction. A tip added at payment cannot go back here.
      const payment =
        appliedAmount === 0 && tipAmount > 0 ? await billPaymentOf(tx, tenderId) : undefined;
      if (!payment || tipAmount > (await remainingKeptTip(tx, payment)))
        throw correctionOpenRefusal(saleId, open);
    }
  } else if (
    !reopenedAdvance &&
    (correctionRead?.correction ?? (await readCorrectionRow(tx, correctionLink.id)))
      .originalSaleId === saleId
  )
    await refuseUncorrectableAdvance(tx, saleId);
  const returnsPayment = correctionLink === undefined && appliedAmount > 0;
  // The bill has checked its own excess when returning money from a reversed deduction.
  const partPayment = returnsPayment && (await isPartPayment(tx, saleId));
  if (partPayment && !backedOutExcess) await refusePlainRefundOfAdvance(tx, saleId, { tenderId });
  const plain = returnsPayment && !partPayment;
  // A return omits the dishes. Zero correctable money then says nothing about what was owed.
  if (plain && fiscal.backend.hasReturnedInvoices) {
    const [line] = await tx
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .limit(1);
    if (!line && (await fiscal.backend.hasReturnedInvoices(tx, brandSaleId(saleId))))
      throw new AppError("sale.correction_not_admitted", { reason: "missing_lines" });
  }

  const funds =
    correctionLink && !fiscal.collectionCancellation ? correctionFunds : readRefundableTenders;
  const refundable = (await funds(tx, saleId, { tipUsed: tipUsedPrint !== undefined })).find(
    (row) => row.tenderId === tenderId,
  );
  if (refundable === undefined) throw new AppError("tender.refund_unavailable", { tenderId });
  if (refundable.pendingRefundId !== null)
    throw new AppError("tender.refund_in_progress", { tenderId });
  const appliedRemaining = decimalToCents(decimal(refundable.appliedRemaining));
  const tipRemaining = decimalToCents(decimal(refundable.tipRemaining));
  if (!tenderRefundAmountsFit(appliedAmount, tipAmount, appliedRemaining, tipRemaining)) {
    throw new AppError("tender.refund_exceeds_payment", {
      tenderId,
      applied: refundable.appliedRemaining,
      tip: refundable.tipRemaining,
    });
  }
  if (request.cashInstead && (refundable.method !== "card" || request.manualConfirmed === true))
    throw invalid("cashInstead");
  const method = request.outside
    ? "outside_waitron"
    : refundable.method === "card" && !request.cashInstead
      ? "card"
      : "cash";
  const manual = refundable.manual && !notToCard;
  if (manual && request.manualConfirmed !== true) throw invalid("manualConfirmed");

  let provider: string | null = null;
  let providerPaymentRef: string | null = null;
  if (refundable.method === "card") {
    const capture = (await capturesFor(tx, saleId, [tenderId])).get(tenderId);
    if (capture === undefined) throw new AppError("tender.refund_unavailable", { tenderId });
    if (notToCard && refundable.billPaymentId) {
      const returned = paymentReturned(tx, capture.provider, capture.paymentRef);
      if (returned) throw new AppError("tender.refunded_elsewhere", { money: returned });
    }
    if (capture.billPaymentId !== null) {
      const [pending] = await tx
        .select({ id: refunds.id })
        .from(refunds)
        .where(and(eq(refunds.billPaymentId, capture.billPaymentId), eq(refunds.state, "pending")));
      if (pending !== undefined) throw new AppError("tender.refund_in_progress", { tenderId });
    }
    if (!refundable.manual) {
      const [pending] = await tx
        .select({ id: refunds.id })
        .from(refunds)
        .where(
          and(
            eq(refunds.provider, capture.provider),
            eq(refunds.providerPaymentRef, capture.paymentRef),
            eq(refunds.state, "pending"),
          ),
        );
      if (pending !== undefined) throw new AppError("tender.refund_in_progress", { tenderId });
      await assertReversible(tx, {
        provider: capture.provider,
        paymentRef: capture.paymentRef,
        kind: "refund",
        amount: centsToDecimal(appliedAmount + tipAmount),
      });
      if (!notToCard) {
        provider = capture.provider;
        providerPaymentRef = capture.paymentRef;
      }
    }
  }
  const correction =
    correctionLink === undefined
      ? undefined
      : await checkCorrectionLeg(
          tx,
          { backend: fiscal.backend, nodeId: cfg.nodeId },
          saleId,
          correctionLink,
          {
            method,
            appliedCents: appliedAmount,
            tipCents: tipAmount,
            collectionCancellation: fiscal.collectionCancellation === true,
          },
          correctionRead,
        );
  if (plain && !mayLeaveOwing) {
    const exceedsUncorrectable = (amounts: { refundable: number; correctable: number }) =>
      appliedAmount > amounts.refundable - amounts.correctable;
    const read = await readCorrectableNow(
      tx,
      fiscal.backend,
      cfg,
      fiscal.reading,
      brandSaleId(saleId),
      exceedsUncorrectable,
    );
    if (read.waiting !== null) throw read.waiting;
    if (exceedsUncorrectable(read.amounts))
      throw new AppError("tender.refund_needs_correction", { tenderId });
  }
  const authorizedBy =
    "authorize" in actor ? (await actor.authorize()).authorizedBy : actor.authorizedBy;
  const refund = await insertRefundReservation(tx, cfg, {
    ...(refundable.billPaymentId
      ? { billPaymentId: refundable.billPaymentId }
      : { saleId, tenderId }),
    submissionId,
    fingerprint: tipUsedPrint ?? print,
    appliedAmount,
    tipAmount,
    reason: correction?.reason ?? reason,
    note: request.outsideNote,
    requestedBy: actor.requestedBy,
    authorizedBy,
    method,
    manual,
    provider,
    providerPaymentRef,
    createdAt,
  });
  if (correctionLink !== undefined)
    await linkRefundToCorrection(tx, {
      invoiceCorrectionId: correctionLink.id,
      tenderRefundId: refund.id,
      requestId: correctionLink.requestId,
      createdAt,
    });
  return { refund, replayed: false };
}
