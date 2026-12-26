import { remainingKeptTip } from "./kept-tip-shares.js";
import { and, eq, or, sql } from "drizzle-orm";
import {
  linkRefundToCancels,
  readCancelsForRefund,
  readCancelsStillOwed,
} from "@waitron/adjustments";
import {
  admittedAsFullInvoice,
  correctionTargetNamesACustomer,
  readCorrectionAdmission,
} from "@waitron/core";
import {
  adjustmentRefunds,
  invoiceCorrectionRefunds,
  billAdvances,
  refunds,
  saleLines,
  sales,
  tenders,
  type Transaction,
} from "@waitron/db";
import { refuseUncorrectableAdvance } from "./advance-reopening.js";
import { refusePlainRefundOfAdvance } from "./advance-taken-off.js";
import type { FiscalBackend, TrustedReading } from "@waitron/fiscal";
import { authorizeApproval, type Authorization } from "@waitron/identity";
import { assertReversible, payments } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  isUuid,
  saleId as brandSaleId,
  type Decimal,
} from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import {
  AS_ADMITTED,
  checkCorrectionLeg,
  linkRefundToCorrection,
  readCorrectionRow,
  refuseWhileCorrectionOpen,
  type CorrectionRead,
} from "./invoice-correction-legs.js";
import { readCorrectableNow } from "./invoice-corrections.js";
import { fingerprint } from "./parties.js";
import {
  canRetryCollection,
  emergencyRefundTenders,
  returnedElsewhere,
} from "./closed-bill-money.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { matchTenderRefundCapture } from "./tender-refund-capture.js";
import { canonicaliseUuid } from "./till-session.js";
import type {
  CustomerRequestConfig,
  DeviceRequestConfig,
  SaleOriginConfig,
} from "./trading-context.js";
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

function cancellationIdsOf(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 100)
    throw invalid("cancellationIds");
  const ids = value.map((id: unknown) => {
    if (typeof id !== "string" || !isUuid(id)) throw invalid("cancellationIds");
    return canonicaliseUuid(id)!;
  });
  if (new Set(ids).size !== ids.length) throw invalid("cancellationIds");
  return ids;
}

async function cancelsForSale(tx: Transaction, saleId: string, ids: readonly string[]) {
  const [sale] = await tx
    .select({ workingOrderId: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, saleId));
  const found = new Map((await readCancelsForRefund(tx, ids)).map((row) => [row.id, row]));
  return ids.map((id) => {
    const cancel = found.get(id);
    if (
      cancel === undefined ||
      cancel.action !== "cancel" ||
      !cancel.refundHandoff ||
      cancel.refundValue === null ||
      cancel.workingOrderId !== sale?.workingOrderId
    )
      throw invalid("cancellationIds");
    return { ...cancel, refundValue: cancel.refundValue };
  });
}

/** The cancels' one authoriser, who stands in for a covered refund only while they still hold
 * `sale.refund`: their roles may have changed since they authorised the cancel. */
async function refundAuthoriserOf(
  tx: Transaction,
  authorisers: ReadonlySet<string>,
): Promise<string | undefined> {
  const [personId] = authorisers;
  if (authorisers.size !== 1 || personId === undefined) return undefined;
  try {
    await authorizeApproval(tx, { personId, permission: "sale.refund" });
    return personId;
  } catch (error) {
    if (error instanceof AppError && error.code === "authorization.not_permitted") return undefined;
    throw error;
  }
}

export async function allocateToCancels(
  tx: Transaction,
  saleId: string,
  ids: readonly string[],
  amount: number,
) {
  let left = amount;
  let canStillTake = 0;
  const links: { adjustmentId: string; amount: Decimal }[] = [];
  const authorisers = new Set<string>();
  for (const cancel of await cancelsForSale(tx, saleId, ids)) {
    const open = Math.max(0, decimalToCents(cancel.refundValue) - decimalToCents(cancel.linked));
    canStillTake += open;
    const share = Math.min(open, left);
    if (share > 0) {
      links.push({ adjustmentId: cancel.id, amount: centsToDecimal(share) });
      authorisers.add(cancel.approvedBy ?? cancel.requestedBy);
    }
    left -= share;
  }
  return {
    links,
    canStillTake,
    cancelledBy: await refundAuthoriserOf(tx, authorisers),
  };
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
  cancellationIds?: readonly string[];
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
    ...(fields.cancellationIds === undefined
      ? {}
      : { cancellationIds: [...fields.cancellationIds].sort() }),
    ...(fields.invoiceCorrectionId === undefined
      ? {}
      : { invoiceCorrectionId: fields.invoiceCorrectionId }),
    ...(fields.extraOf === undefined ? {} : { extraOf: centsToDecimal(fields.extraOf) }),
  });
}

/** Whether `refund` was asked for naming no cancels, whatever it was linked to. */
function namedNoCancels(refund: typeof refunds.$inferSelect): boolean {
  return [false, true].some(
    (manualConfirmed) =>
      refund.fingerprint ===
      refundPrint({
        saleId: refund.saleId!,
        tenderId: refund.tenderId!,
        appliedAmount: refund.appliedAmount,
        tipAmount: refund.tipAmount,
        reason: refund.reason,
        manualConfirmed,
      }),
  );
}

/**
 * Refuses a refund outside Correct invoice of `upTo` cents of payment money on the sale beyond what
 * it may give back now: what the cancels it pays for still owe (`owed`) plus what Correct invoice
 * could not give back. On a full invoice the cancels' money is the corrective's too, so `owed`
 * counts for nothing there; the regime's admission alone says whether it is one. While Correct
 * invoice waits, the refusal is why it waits.
 */
async function refuseBeyondPlainRoom(
  tx: Transaction,
  nodeId: DeviceRequestConfig["nodeId"],
  fiscal: RefundFiscal,
  saleId: string,
  tenderId: string,
  upTo: number,
  owed: number,
): Promise<void> {
  const sale = brandSaleId(saleId);
  if (upTo <= owed && !(await correctionTargetNamesACustomer(tx, sale))) return;
  const admission = await readCorrectionAdmission(tx, fiscal.backend, sale, nodeId);
  const fullInvoice = await admittedAsFullInvoice(tx, fiscal.backend, sale, nodeId, {
    ...AS_ADMITTED,
    admission,
  });
  const plainRoom = fullInvoice ? 0 : owed;
  if (upTo <= plainRoom) return;
  const room = (amounts: { refundable: number; correctable: number }) =>
    plainRoom + amounts.refundable - amounts.correctable;
  // The read runs its clock check only once `upTo` is past the room, so a refusal it throws is this
  // refund's.
  const read = await readCorrectableNow(
    tx,
    fiscal.backend,
    { nodeId },
    fiscal.reading,
    sale,
    (amounts) => upTo > room(amounts),
    admission,
  );
  if (read.waiting !== null) throw read.waiting;
  if (upTo > room(read.amounts)) throw new AppError("tender.refund_needs_correction", { tenderId });
}

/** The fiscal backend and the clock reading a refund outside Correct invoice is checked with. */
export interface RefundFiscal {
  collectionCancellation?: boolean;
  backend: FiscalBackend;
  reading: TrustedReading;
}

export async function cancelsStillOwedBy(tx: Transaction, saleId: string): Promise<string[]> {
  const [sale] = await tx
    .select({ workingOrderId: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, saleId));
  return sale?.workingOrderId == null ? [] : readCancelsStillOwed(tx, sale.workingOrderId);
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
  { authorizedBy: string } | { authorize: (cancelledBy?: string) => Promise<Authorization> }
);

export async function authorizeStoredTenderRefund(
  tx: Transaction,
  refund: typeof refunds.$inferSelect,
  authorize: (cancelledBy?: string) => Promise<Authorization> | void,
): Promise<void> {
  const links = await tx
    .select()
    .from(adjustmentRefunds)
    .where(eq(adjustmentRefunds.refundId, refund.id));
  // No cancel's approval covers a correction's leg.
  const cancels =
    links.length === 0 || (await correctionOfLeg(tx, refund.id)) !== undefined
      ? []
      : await cancelsForSale(
          tx,
          refund.saleId!,
          links.map((row) => row.adjustmentId),
        );
  const authorisers = new Set(cancels.map((row) => row.approvedBy ?? row.requestedBy));
  const covered =
    cancels.length > 0 &&
    !namedNoCancels(refund) &&
    refund.tipAmount === 0 &&
    links.reduce((total, row) => total + row.amount, 0) === refund.appliedAmount &&
    (await refundAuthoriserOf(tx, authorisers)) === refund.authorizedBy;
  await authorize(covered ? (refund.authorizedBy ?? undefined) : undefined);
}

export async function isPartPayment(tx: Transaction, saleId: string): Promise<boolean> {
  const [advance] = await tx
    .select({ saleId: billAdvances.advanceSaleId })
    .from(billAdvances)
    .where(eq(billAdvances.advanceSaleId, saleId));
  return advance !== undefined;
}

export function refundAmountsFit(applied: number, tip: number, left: number, tipLeft: number) {
  return applied <= left && (tip === 0 || (applied === left && tip === tipLeft));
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
  refund: { fingerprint: string },
  fingerprint: string,
  submissionId: string,
): void {
  if (refund.fingerprint !== fingerprint)
    throw new AppError("submission.id_reused", { submissionId });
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
  let paymentId = fields.billPaymentId;
  if (tip && fields.tenderId) {
    const [tender] = await tx
      .select({ paymentId: tenders.billPaymentId })
      .from(tenders)
      .where(eq(tenders.id, fields.tenderId));
    paymentId = tender?.paymentId;
  }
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
  }: { mayLeaveOwing?: boolean; reopenedAdvance?: boolean; backedOutExcess?: boolean } = {},
): Promise<{
  refund: typeof refunds.$inferSelect;
  replayed: boolean;
  /** What the named cancels could still take before this refund; only on a new refund naming
   * cancels. */
  cancelsCanStillTake?: string;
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
  const cancellationIds = cancellationIdsOf(request.cancellationIds);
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
    ...(cancellationIds === undefined ? {} : { cancellationIds }),
    ...(correctionLink === undefined ? {} : { invoiceCorrectionId: correctionLink.id }),
    ...(request.extraOf === undefined ? {} : { extraOf: moneyCents(request.extraOf, "extraOf") }),
  });
  await resolveTransactionScope(tx, saleId);
  const [earlier] = await tx
    .select()
    .from(refunds)
    .where(and(eq(refunds.saleId, saleId), eq(refunds.submissionId, submissionId)));
  if (earlier !== undefined) {
    assertRefundReplay(earlier, print, submissionId);
    if ("authorize" in actor) await authorizeStoredTenderRefund(tx, earlier, actor.authorize);
    return { refund: earlier, replayed: true };
  }
  if (
    emergencyRefundTenders(tx, [saleId]).has(tenderId) &&
    (request.cashInstead || !(await canRetryCollection(tx, tenderId)))
  )
    throw new AppError("tender.refunded_on_another_box", { tenderId });
  const money = request.cashInstead && returnedElsewhere(tx, sql`paid.id = ${tenderId}`);
  if (money) throw new AppError("tender.refunded_elsewhere", { money });
  // A correction's legs on its own invoice meet the refusal opening one would now; a leg on an
  // advance its invoice took off is checked by checkCorrectionLeg.
  if (correctionLink === undefined) await refuseWhileCorrectionOpen(tx, saleId);
  else if (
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

  const refundable = (await readRefundableTenders(tx, saleId)).find(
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
  // Only a booking's payment is stored as `other`.
  if (request.outside && refundable.method !== "other") throw invalid("outside");
  const method = request.outside
    ? "outside_waitron"
    : refundable.method === "card" && !request.cashInstead
      ? "card"
      : "cash";
  const manual = refundable.manual && !request.cashInstead;
  if (manual && request.manualConfirmed !== true) throw invalid("manualConfirmed");

  let provider: string | null = null;
  let providerPaymentRef: string | null = null;
  if (refundable.method === "card") {
    const originals = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
    const tender = originals.find((row) => row.id === tenderId)!;
    const captures = await tx
      .select()
      .from(payments)
      .where(
        or(
          eq(payments.saleId, saleId),
          tender.billPaymentId === null
            ? undefined
            : eq(payments.billPaymentId, tender.billPaymentId),
        ),
      );
    const capture = matchTenderRefundCapture(
      { ...tender, amount: centsToDecimal(tender.amount) },
      captures,
      originals.filter((row) => row.method === "card" && row.billPaymentId === null).length,
    );
    if (capture === undefined) throw new AppError("tender.refund_unavailable", { tenderId });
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
      if (!request.cashInstead) {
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
            cancellationIds,
          },
          correctionRead,
        );
  const allocation =
    cancellationIds === undefined
      ? undefined
      : await allocateToCancels(tx, saleId, cancellationIds, appliedAmount);
  // Unnamed cancels still owed are paid first and linked, but never cover the refund's authority.
  const owedIds =
    plain && cancellationIds === undefined ? await cancelsStillOwedBy(tx, saleId) : [];
  const unnamed =
    owedIds.length === 0 ? undefined : await allocateToCancels(tx, saleId, owedIds, appliedAmount);
  if (plain && !mayLeaveOwing)
    await refuseBeyondPlainRoom(
      tx,
      cfg.nodeId,
      fiscal,
      saleId,
      tenderId,
      appliedAmount,
      (allocation ?? unnamed)?.canStillTake ?? 0,
    );
  const covered =
    allocation !== undefined && tipAmount === 0 && appliedAmount <= allocation.canStillTake;
  let authorizedBy: string | null;
  if ("authorize" in actor) {
    try {
      authorizedBy = (await actor.authorize(covered ? allocation.cancelledBy : undefined))
        .authorizedBy;
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === "authorization.not_permitted" &&
        request.override === undefined &&
        allocation !== undefined &&
        appliedAmount > allocation.canStillTake
      )
        throw new AppError("tender.refund_exceeds_cancelled", {
          tenderId,
          cancelled: centsToDecimal(allocation.canStillTake),
        });
      throw error;
    }
  } else authorizedBy = actor.authorizedBy;
  const refund = await insertRefundReservation(tx, cfg, {
    saleId,
    tenderId,
    submissionId,
    fingerprint: print,
    appliedAmount,
    tipAmount,
    reason: correction?.reason ?? reason,
    requestedBy: actor.requestedBy,
    authorizedBy,
    method,
    manual,
    provider,
    providerPaymentRef,
    createdAt,
  });
  const links = (allocation ?? unnamed)?.links;
  if (links !== undefined) await linkRefundToCancels(tx, { tenderRefundId: refund.id, links });
  if (correctionLink !== undefined)
    await linkRefundToCorrection(tx, {
      invoiceCorrectionId: correctionLink.id,
      tenderRefundId: refund.id,
      requestId: correctionLink.requestId,
      createdAt,
    });
  return {
    refund,
    replayed: false,
    ...(allocation === undefined
      ? {}
      : { cancelsCanStillTake: centsToDecimal(allocation.canStillTake) }),
  };
}
