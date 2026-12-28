import { shareByMenuPrice } from "@waitron/core";
import { inArray } from "drizzle-orm";
import { tenders } from "@waitron/db";
import type { InvoiceCorrectionAllocation, Transaction } from "@waitron/db";
import type { TrustedReading } from "@waitron/fiscal";
import { holds, type PersonAuthority } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  compareDecimal,
  divideDecimal,
  isUuid,
  multiplyDecimal,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { refundApprovesCorrection } from "./advance-reopening.js";
import { refusePlainRefundOfAdvance } from "./advance-taken-off.js";
import { checkCollectionCancellation } from "./collection-cancel.js";
import { invalid } from "./bill-allocation.js";
import {
  checkCorrectiveDelivery,
  parseCorrectiveDelivery,
  readCorrectiveChoice,
  type CorrectiveChoice,
  type CorrectiveDelivery,
} from "./corrective-delivery.js";
import { wouldCancel } from "./corrective-to-zero.js";
import { assertTakesTender, type DeviceBinding } from "./device-session.js";
import {
  overpaidFirstReason,
  readFacts,
  isCardWay,
  onCashWay,
  OUTSIDE_WAITRON,
  tenderKind,
  waitsForEarlierPayments,
  type Availability,
  type GiveBackDeps,
  type GiveBackLine,
  type GiveBackPurpose,
  type GiveBackWay,
  type PaymentTender,
  type WaitReason,
} from "./give-back-read.js";
import {
  allocateToCancels,
  cancelsStillOwedBy,
  isPartPayment,
  moneyCents,
} from "./tender-refund-reservation.js";
import { refundPermission, type RefundOf, type RefundPermission } from "./refund-permission.js";
import type { RefundableTender } from "./tender-refund-types.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { anyReceivedOnEarlierDay } from "./trading-day.js";
import "./errors.js";

export interface GiveBackRequest {
  cancelCollectionId?: string;
  purpose: GiveBackPurpose;
  /** The ticked lines, for `dishes`. */
  lineIds?: string[];
  portionCounts?: Record<string, number>;
  /** A correction left unstarted by an earlier press keeps its approved row amounts. */
  allocation?: InvoiceCorrectionAllocation;
  /** The money to give back; for `extra`, the extra itself. */
  amount: string;
  /** The extra given back beside dishes or goodwill; "0.00" for `extra`. */
  extra: string;
  /** `"cash"`, `"outside_waitron"` or a card's tender id, as the read's `ways` name them. */
  way: string;
  cashInstead?: true;
  /** Cash payable now out of amount, excluding any separate extra. Omit for the full amount. */
  cashAmount?: string;
  /** The cancels the window filled in after Cancel and refund was opened with. */
  fromCancel?: string[];
  /** Where the corrective full invoice goes, as staff chose it or, `byDefault`, kept the form's;
   * only for a give-back that files one. */
  correctiveDelivery?: CorrectiveDelivery;
}

export type GiveBackPart =
  | { kind: "refund"; amount: string; way: string; cancellationIds?: string[] }
  | { kind: "extra"; amount: string; way: string }
  | {
      kind: "correction";
      amount: string;
      way: string;
      lineIds: string[];
      allocation?: InvoiceCorrectionAllocation;
    };

/** A right a give-back needs: the one refund rule's answer for its money, and `sale.rectify`. */
export type NeededRight = RefundPermission | "sale.rectify";

export interface GiveBackPlan {
  parts: GiveBackPart[];
  /** What the chosen way cannot hold of the correction, left on it for the other payments. */
  leftUnderWay: string;
  /** The rights the give-back needs that the person lacks. */
  needs: NeededRight[];
  manual: boolean;
  /** Present only when the give-back files a corrective full invoice: where it would go, and
   * `cancellation` when it would take the invoice to zero (`wouldCancel`). */
  corrective?: CorrectiveChoice & { cancellation?: true };
}

const PURPOSES: readonly string[] = ["dishes", "goodwill", "extra"] satisfies GiveBackPurpose[];

function idsOf(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > 100 ||
    value.some((id) => typeof id !== "string" || !isUuid(id))
  )
    throw invalid(field);
  const ids = value.map((id: string) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw invalid(field);
  return ids;
}

function countsOf(value: unknown, ids: readonly string[]): Record<string, number> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw invalid("portionCounts");
  const counts = new Map<string, number>();
  for (const [key, count] of Object.entries(value)) {
    const id = key.toLowerCase();
    if (!ids.includes(id) || counts.has(id) || !Number.isSafeInteger(count) || count <= 0)
      throw invalid("portionCounts");
    counts.set(id, count);
  }
  if (counts.size === 0) throw invalid("portionCounts");
  return orderedEntries(Object.fromEntries(counts));
}

export function orderedEntries<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}

export function parseDishAllocation(value: unknown, field: string): InvoiceCorrectionAllocation {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw invalid(field);
  const rows = new Map<string, { count: number; cents: number }>();
  for (const [key, row] of Object.entries(value)) {
    const id = key.toLowerCase();
    if (!isUuid(key) || rows.has(id) || row === null || typeof row !== "object")
      throw invalid(field);
    const { count, cents } = row;
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(cents) || cents <= 0)
      throw invalid(field);
    rows.set(id, { count, cents });
  }
  if (rows.size === 0) throw invalid(field);
  return orderedEntries(Object.fromEntries(rows));
}

/** `body` as a {@link GiveBackRequest}, refusing the first field that is not one. */
export function parseGiveBackRequest(body: Record<string, unknown>): GiveBackRequest {
  if (typeof body.purpose !== "string" || !PURPOSES.includes(body.purpose))
    throw invalid("purpose");
  const purpose = body.purpose as GiveBackPurpose;
  if (moneyCents(body.amount, "amount") === 0) throw invalid("amount");
  const extra = moneyCents(body.extra, "extra");
  if (purpose === "extra" && extra !== 0) throw invalid("extra");
  if (typeof body.way !== "string" || body.way === "") throw invalid("way");
  if (body.cashInstead !== undefined && typeof body.cashInstead !== "boolean")
    throw invalid("cashInstead");
  if (
    body.cashAmount !== undefined &&
    (body.way !== "cash" || body.cashInstead !== true || !moneyCents(body.cashAmount, "cashAmount"))
  )
    throw invalid("cashAmount");
  const way = body.way.toLowerCase();
  if (body.cashInstead === true && way === OUTSIDE_WAITRON) throw invalid("cashInstead");
  if (purpose === "dishes" ? body.lineIds === undefined : body.lineIds !== undefined)
    throw invalid("lineIds");
  const lineIds = body.lineIds === undefined ? undefined : idsOf(body.lineIds, "lineIds");
  const allocation =
    body.allocation === undefined ? undefined : parseDishAllocation(body.allocation, "allocation");
  if (
    allocation !== undefined &&
    body.portionCounts === undefined &&
    Object.values(allocation).some(({ count }) => count > 0)
  )
    throw invalid("allocation");
  const id = body.cancelCollectionId;
  if (id !== undefined && (typeof id !== "string" || !isUuid(id)))
    throw invalid("cancelCollectionId");
  return {
    ...(id === undefined ? {} : { cancelCollectionId: id }),
    purpose,
    amount: body.amount as string,
    extra: body.extra as string,
    way,
    ...(body.cashAmount !== undefined && { cashAmount: body.cashAmount as string }),
    ...(body.cashInstead === true ? { cashInstead: true } : {}),
    ...(lineIds === undefined ? {} : { lineIds }),
    ...(body.portionCounts === undefined
      ? {}
      : { portionCounts: countsOf(body.portionCounts, lineIds ?? []) }),
    ...(allocation === undefined ? {} : { allocation }),
    ...(body.fromCancel === undefined ? {} : { fromCancel: idsOf(body.fromCancel, "fromCancel") }),
    ...(body.correctiveDelivery === undefined
      ? {}
      : { correctiveDelivery: parseCorrectiveDelivery(body.correctiveDelivery) }),
  };
}

function refusal(reason: WaitReason): AppError {
  return new AppError(reason.code, (reason.params ?? {}) as never);
}

function refuseUnless(availability: Availability, field: string): void {
  if (availability.available) return;
  throw availability.reason === null ? invalid(field) : refusal(availability.reason);
}

export const cents = (value: string) => decimalToCents(decimal(value));
const sumCents = (values: readonly string[]) =>
  values.reduce((total, value) => total + cents(value), 0);
const owedOf = (line: Pick<GiveBackLine, "cancelled">) => cents(line.cancelled?.owed ?? "0.00");
export const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Whether the cancels' approval covers a refund of `refund` cents naming `cancellationIds`, as
 * the refund write decides it (D9): only from the window filled in after the cancel, with no extra,
 * never on a hand-keyed card. */
async function coveredByCancel(
  tx: Transaction,
  saleId: SaleId,
  request: GiveBackRequest,
  cancellationIds: readonly string[] | undefined,
  refund: number,
  way: GiveBackWay,
): Promise<boolean> {
  if (
    request.fromCancel === undefined ||
    cancellationIds === undefined ||
    !sameIds(request.fromCancel, cancellationIds) ||
    cents(request.extra) > 0 ||
    way.manual
  )
    return false;
  const allocation = await allocateToCancels(tx, saleId, cancellationIds, refund);
  return allocation.cancelledBy !== undefined && refund <= allocation.canStillTake;
}

/**
 * What giving back `request` on the receipt `saleId` would do (5.2), writing nothing: the plain
 * refunds of what cancels still owe, the extra, then one correction of the rest,
 * each from the chosen way; a refusal the write would answer is thrown. Every choice the read shows
 * unavailable answers the read's reason.
 */
export async function planGiveBack(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  who: { device: DeviceBinding | null; authority: PersonAuthority },
  body: object,
): Promise<GiveBackPlan> {
  const request = parseGiveBackRequest(body as Record<string, unknown>);
  const { plan, rights, filesFullCorrective } = await planWithRights(
    tx,
    deps,
    cfg,
    reading,
    saleId,
    who.device,
    request,
  );
  return {
    ...plan,
    needs: rights.filter((right) => !holds(who.authority, right)),
    ...(filesFullCorrective && who.device !== null
      ? {
          corrective: {
            ...(await readCorrectiveChoice(tx, deps, cfg, who.device, saleId)),
            ...((await wouldCancel(
              tx,
              saleId,
              cents(plan.parts.find((part) => part.kind === "correction")!.amount),
            ))
              ? { cancellation: true as const }
              : {}),
          },
        }
      : {}),
  };
}

/** The rights a give-back's parts need, whoever holds them (5.4, D9): `refundRight` for a plain
 * refund the cancel's approval does not cover, for an extra and for a correction's leg on this way;
 * `sale.rectify` when `rectify`, for a correction the refund's own right does not open. */
export function rightsFor(parts: {
  refund: boolean;
  refundCovered: boolean;
  extra: boolean;
  leg: boolean;
  rectify: boolean;
  refundRight: RefundPermission;
}): NeededRight[] {
  const refund = (parts.refund && !parts.refundCovered) || parts.extra || parts.leg;
  return [
    ...(refund ? [parts.refundRight] : []),
    ...(parts.rectify ? ["sale.rectify" as const] : []),
  ];
}

/** Fills `amount` cents from `payments` in order, each up to what `left` says it holds; `short` is
 * what they could not hold. */
export function fillFrom<T extends { tenderId: string }>(
  amount: number,
  payments: readonly T[],
  left: (payment: T) => number,
): { legs: { tenderId: string; cents: number }[]; short: number } {
  const legs: { tenderId: string; cents: number }[] = [];
  let rest = amount;
  for (const payment of payments) {
    if (rest === 0) break;
    const share = Math.min(rest, left(payment));
    if (share > 0) legs.push({ tenderId: payment.tenderId, cents: share });
    rest -= share;
  }
  return { legs, short: rest };
}

/** A refund a give-back's refund or extra part writes on one payment, in cents. */
export interface PartRefund {
  kind: "refund" | "extra";
  tenderId: string;
  applied: number;
  tip: number;
  /** On an extra's tip refund, when the extra also takes payment money: the whole extra. */
  extraOf?: number;
}

/** The refunds `parts`' refund and extra write on `payments`, in the parts' order, each part taking
 * from what the ones before it left: a refund takes payment money; an extra takes every payment's
 * tip first, then payment money as refunds of its own, since a refund carries a tip with payment
 * money only when that is all the money left. Refused when the payments hold less. */
export function partRefunds(
  parts: readonly { kind: string; amount: number }[],
  payments: readonly Pick<RefundableTender, "tenderId" | "appliedRemaining" | "tipRemaining">[],
): PartRefund[] {
  const applied = new Map(payments.map((row) => [row.tenderId, cents(row.appliedRemaining)]));
  const rows: PartRefund[] = [];
  for (const { kind, amount } of parts) {
    if (kind !== "refund" && kind !== "extra") continue;
    const tips = fillFrom(kind === "extra" ? amount : 0, payments, (row) =>
      cents(row.tipRemaining),
    );
    const meal = fillFrom(kind === "extra" ? tips.short : amount, payments, (row) =>
      applied.get(row.tenderId)!,
    );
    if (meal.short > 0) throw invalid("amount");
    for (const { tenderId, cents: tip } of tips.legs)
      rows.push({
        kind,
        tenderId,
        applied: 0,
        tip,
        ...(meal.legs.length > 0 && { extraOf: amount }),
      });
    for (const { tenderId, cents: share } of meal.legs) {
      applied.set(tenderId, applied.get(tenderId)! - share);
      rows.push({ kind, tenderId, applied: share, tip: 0 });
    }
  }
  return rows;
}

/** Match the write order so approval covers the payments actually drawn on. */
function cashDrawnFrom(
  saleId: string,
  cash: readonly PaymentTender[],
  parts: readonly { kind: string; amount: number }[],
  leg: number,
): string[] {
  const written = partRefunds(
    parts,
    cash.filter((row) => row.saleId === saleId),
  );
  const taken = (tenderId: string) =>
    written.reduce((sum, row) => sum + (row.tenderId === tenderId ? row.applied : 0), 0);
  return [
    ...written,
    ...fillFrom(leg, cash, (row) => cents(row.appliedRemaining) - taken(row.tenderId)).legs,
  ].map((share) => share.tenderId);
}

export async function tenderMethods(tx: Transaction, ids: readonly string[]) {
  if (!ids.length) return new Map<string, string>();
  const originals = await tx
    .select({ id: tenders.id, method: tenders.method })
    .from(tenders)
    .where(inArray(tenders.id, ids));
  return new Map(originals.map((row) => [row.id, row.method]));
}

/** The money a give-back by `way` sends: out in cash for cash instead of a card and for every way
 * but a card's, since money given back outside Waitron needs the right its cash does;
 * `cashTenderIds` names the payments drawn on for a cash payout. A booking may have paid by any
 * means, so its cash back needs what a card's does. */
export async function giveBackRefundOf(
  tx: Transaction,
  request: { way: string; cashInstead?: boolean },
  manual: boolean,
  includesTip: boolean,
  cashTenderIds: readonly string[],
  now: Date,
): Promise<RefundOf> {
  const drawnOn = new Set((await tenderMethods(tx, cashTenderIds)).values());
  const paidBy =
    request.way !== "cash" || drawnOn.has("other") || (request.cashInstead && drawnOn.has("card"))
      ? "card"
      : "cash";
  return {
    payout: !isCardWay(request.way) || request.cashInstead === true ? "cash" : "card",
    paidBy,
    manual,
    includesTip,
    receivedOnEarlierDay:
      paidBy === "cash" && (await anyReceivedOnEarlierDay(tx, cashTenderIds, now)),
  };
}

export function pickedValue(line: GiveBackLine, count: number): number | undefined {
  if (line.cancelled !== null || line.givenFree || !line.available) return undefined;
  const portions = line.portionAmounts ?? (line.quantity === "1.000" ? [line.gross] : []);
  if (count > portions.length) return undefined;
  return Math.min(cents(line.left), sumCents(portions.slice(0, count)));
}

export async function planWithRights(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  device: DeviceBinding | null,
  request: GiveBackRequest,
): Promise<{
  plan: Omit<GiveBackPlan, "needs" | "corrective">;
  rights: NeededRight[];
  refundOf: RefundOf;
  /** The give-back files a corrective full invoice. */
  filesFullCorrective: boolean;
  /** The sale of the way's first payment: for a card, the sale its refund is recorded on. */
  paidOn: string;
  combinedPayments: PaymentTender[] | undefined;
}> {
  if (request.cancelCollectionId !== undefined)
    await checkCollectionCancellation(
      tx,
      saleId,
      request.cancelCollectionId,
      request,
      cents(request.amount),
      cents(request.extra),
    );
  const combined = request.way === "cash" && request.cashInstead === true;
  const facts = await readFacts(tx, deps, cfg, reading, saleId, device, {
    combined,
    includeDishDetails: request.portionCounts !== undefined,
    ...(request.cashInstead ? { cashInstead: true } : {}),
  });
  const { view, waits } = facts;
  refuseUnless(view.choices[request.purpose], "amount");
  const ticked = (request.lineIds ?? []).map((id) => {
    const line = view.lines.find((row) => row.id === id);
    if (line === undefined || line.partOf !== null) throw invalid("lineIds");
    if (line.reason !== null) throw refusal(line.reason);
    return line;
  });
  // A retry can still name a paid dish alongside the one that remains to correct.
  // A set menu can carry the whole price on another line, leaving a dish at zero from the start.
  if (ticked.some((line) => cents(line.gross) > 0) && !ticked.some((line) => line.available))
    throw invalid("lineIds");
  const way = view.ways.find((row) => row.way === request.way);
  if (way === undefined) throw invalid("way");
  if (way.reason !== null) throw refusal(way.reason);
  const tenders = combined
    ? facts.tenders
    : facts.tenders.filter((row) =>
        isCardWay(way.way) ? row.tenderId === way.way : onCashWay(row),
      );
  if (way.way !== OUTSIDE_WAITRON)
    assertTakesTender(device, request.cashInstead ? "cash" : tenderKind(tenders[0]!));
  const amount = cents(request.amount);
  const extra = request.purpose === "extra" ? amount : cents(request.extra);
  const wayMoney = cents(way.moneyLeft);
  // The part of an extra past the way's tips is the closed bill's overpayment, given back as payment
  // money with no correction.
  const tipsLeft = cents(way.extraLeft) - (facts.overpaidOn.get(way.way) ?? 0);
  const extraApplied = Math.max(0, extra - tipsLeft);
  if (request.purpose === "goodwill" && extraApplied < facts.overpaid)
    throw refusal(overpaidFirstReason(facts.overpaid));
  // On a full invoice a cancel's money goes with the rest: on the corrective when there is one, else
  // back plainly.
  const owedHere = (line: GiveBackLine) => (facts.fullInvoice ? 0 : owedOf(line));

  const owing = ticked.filter((line) => owedOf(line) > 0);
  const cancellationOnly = owing.some(
    (line) =>
      line.cancelled !== null &&
      compareDecimal(decimal(line.cancelled.quantity), decimal(line.quantity)) < 0 &&
      owedOf(line) < cents(line.left),
  );
  if (cancellationOnly) {
    if (request.portionCounts !== undefined) throw invalid("portionCounts");
    if (amount > owing.reduce((total, line) => total + owedOf(line), 0)) throw invalid("amount");
  }

  let owed = 0;
  let cancellationIds: string[] | undefined;
  if (request.purpose === "dishes") {
    owed = ticked.reduce((total, line) => total + owedHere(line), 0);
    const ids = new Set(owing.flatMap((line) => facts.cancelIds.get(line.id) ?? []));
    if (ids.size > 0) cancellationIds = [...ids];
  } else if (request.purpose === "goodwill" && !facts.fullInvoice) {
    const owedIds = await cancelsStillOwedBy(tx, saleId);
    owed =
      owedIds.length === 0 ? 0 : (await allocateToCancels(tx, saleId, owedIds, 0)).canStillTake;
  }
  const picked =
    request.portionCounts === undefined
      ? undefined
      : view.lines
          .filter((line) => ticked.includes(line))
          .map((line) => {
            const count = request.portionCounts![line.id] ?? 0;
            const value = count === 0 ? cents(line.left) : pickedValue(line, count);
            if (value === undefined) throw invalid("portionCounts");
            const { menu, quantity } = facts.lineValues.get(line.id)!;
            const weight =
              count === 0
                ? menu
                : divideDecimal(
                    multiplyDecimal(menu, decimal(String(count))),
                    thousandthsToDecimal(quantity),
                    6,
                  );
            return {
              line,
              count,
              value,
              menu: compareDecimal(weight, decimal("0")) === 0 ? centsToDecimal(value) : weight,
            };
          });
  if (picked !== undefined && amount > picked.reduce((sum, line) => sum + line.value, 0))
    throw invalid("amount");
  let refund = request.purpose === "extra" ? 0 : Math.min(amount, owed);
  const cancelsPaid = refund;
  let rest = request.purpose === "extra" ? 0 : amount - refund;
  if (picked !== undefined && rest === 0) throw invalid("amount");
  if (extra > cents(way.extraLeft))
    throw new AppError("tender.refund_exceeds_payment", {
      tenderId: tenders[0]!.tenderId,
      applied: way.moneyLeft,
      tip: centsToDecimal(tipsLeft),
    });

  let correction: GiveBackPart | undefined;
  let leftUnderWay = 0;
  if (rest > 0) {
    if (waits.correction !== null) throw refusal(waits.correction);
    const unchecked = facts.correctable > 0 && (await facts.recordsUnchecked());
    const correctable = unchecked ? 0 : facts.correctable;
    if (correctable === 0) {
      refund += rest;
      rest = 0;
    } else {
      // Cash and Outside Waitron give back the same money, so only one of them counts.
      const sameMoney = way.way === OUTSIDE_WAITRON ? "cash" : OUTSIDE_WAITRON;
      const usable = view.ways.filter(
        (row) =>
          row.way !== sameMoney && (row.reason === null || waitsForEarlierPayments(row.reason)),
      );
      const total = combined ? facts.combinedTotal : sumCents(usable.map((row) => row.moneyLeft));
      if (rest > total - refund - extraApplied) throw invalid("amount");
      const named = cancellationOnly
        ? owing
        : ticked.filter((line) => cents(line.left) - owedHere(line) > 0);
      const linesHold =
        named.reduce((total, line) => total + cents(line.left) - owedHere(line), 0) >= rest;
      const allocation =
        cancellationOnly && facts.fullInvoice && owing.length > 1
          ? allocatePicked(
              owing.map((line) => ({
                line,
                count: 0,
                gross: centsToDecimal(owedOf(line)),
                menu: facts.lineValues.get(line.id)!.menu,
              })),
              rest,
              facts,
            )
          : picked === undefined
            ? undefined
            : allocatePicked(
                picked.map((row) => ({
                  ...row,
                  gross: centsToDecimal(Math.max(0, row.value - owedHere(row.line))),
                })),
                rest,
                facts,
              );
      correction = {
        kind: "correction",
        amount: centsToDecimal(rest),
        way: way.way,
        lineIds:
          allocation === undefined
            ? linesHold
              ? named.flatMap((line) => facts.namedFor(line.id))
              : []
            : ticked
                .flatMap((line) => facts.namedFor(line.id))
                .filter((id) => allocation[id] !== undefined),
        ...(allocation === undefined ? {} : { allocation }),
      };
      const wayNow = way.way === "cash" && !combined ? facts.cashNow : wayMoney;
      leftUnderWay = Math.max(0, rest - (wayNow - refund - extraApplied));
    }
  }
  if (
    request.allocation !== undefined &&
    (correction?.kind !== "correction" ||
      correction.allocation === undefined ||
      JSON.stringify(orderedEntries(correction.allocation)) !== JSON.stringify(request.allocation))
  )
    throw new AppError("give_back.changed", { saleId });
  if (
    (combined && amount - leftUnderWay !== cents(request.cashAmount ?? request.amount)) ||
    refund + extraApplied > wayMoney ||
    (request.cashInstead && refund + extra + rest === leftUnderWay)
  )
    throw invalid("amount");
  // A plain refund in the same press gives back money the overpayment would otherwise come from.
  // While a simplified invoice's records need checking, Correct invoice takes nothing, so the rest
  // goes back plainly too and only a cancel's money counts against the room.
  if (extraApplied > 0) {
    const skipsCheck =
      !facts.fullInvoice && facts.correctable > 0 && (await facts.recordsUnchecked());
    if (extraApplied > facts.plainRoom - (skipsCheck ? cancelsPaid : refund))
      throw invalid("amount");
  }
  if (refund > 0 && (await isPartPayment(tx, saleId)))
    await refusePlainRefundOfAdvance(tx, saleId, { tenderId: tenders[0]!.tenderId });

  // Dishes that would be corrected wait for the overpayment; a cancel's money still owed goes back.
  if (request.purpose === "dishes" && correction !== undefined && facts.overpaid > 0)
    throw refusal(overpaidFirstReason(facts.overpaid));

  const parts: GiveBackPart[] = [];
  if (refund > 0)
    parts.push({
      kind: "refund",
      amount: centsToDecimal(refund),
      way: way.way,
      ...(cancellationIds === undefined ? {} : { cancellationIds }),
    });
  if (extra > 0) parts.push({ kind: "extra", amount: centsToDecimal(extra), way: way.way });
  if (correction !== undefined) parts.push(correction);

  const filesFullCorrective = correction !== undefined && facts.fullInvoice;
  // Checked before anything is written.
  if (request.correctiveDelivery !== undefined) {
    if (!filesFullCorrective || device === null) throw invalid("correctiveDelivery");
    await checkCorrectiveDelivery(tx, deps, cfg, device, saleId, request.correctiveDelivery);
  }
  const refundOf = await giveBackRefundOf(
    tx,
    request,
    way.manual,
    extra > extraApplied,
    way.way === "cash"
      ? cashDrawnFrom(
          saleId,
          tenders,
          [
            { kind: "refund", amount: refund },
            { kind: "extra", amount: extra },
          ],
          correction === undefined ? 0 : rest - leftUnderWay,
        )
      : [],
    reading.instant,
  );
  const rights = rightsFor({
    refund: refund > 0,
    refundCovered:
      refund > 0 &&
      !(refundOf.paidBy === "card" && refundOf.payout === "cash") &&
      (await coveredByCancel(tx, saleId, request, cancellationIds, refund, way)),
    extra: extra > 0,
    leg: correction !== undefined && rest - leftUnderWay > 0,
    rectify:
      correction !== undefined && !(await refundApprovesCorrection(tx, saleId, reading.instant)),
    refundRight: refundPermission(refundOf),
  });
  return {
    plan: { parts, leftUnderWay: centsToDecimal(leftUnderWay), manual: way.manual },
    rights,
    refundOf,
    filesFullCorrective,
    paidOn: tenders[0]!.saleId,
    combinedPayments: combined ? tenders : undefined,
  };
}

function allocatePicked(
  picked: readonly { line: GiveBackLine; count: number; gross: Decimal; menu: Decimal }[],
  total: number,
  { lineValues, namedFor }: Pick<Awaited<ReturnType<typeof readFacts>>, "lineValues" | "namedFor">,
): InvoiceCorrectionAllocation {
  if (total > sumCents(picked.map((row) => row.gross))) throw invalid("amount");
  const shares = shareByMenuPrice(centsToDecimal(total), picked);
  const allocation: InvoiceCorrectionAllocation = {};
  for (const [index, { line, count }] of picked.entries()) {
    const share = shares[index]!;
    if (cents(share) === 0) {
      if (count > 0) throw invalid("amount");
      continue;
    }
    const members = namedFor(line.id);
    const byMember = shareByMenuPrice(
      share,
      members.map((id) => lineValues.get(id)!),
    );
    for (const [index, id] of members.entries()) {
      const amount = cents(byMember[index]!);
      if (amount > 0) allocation[id] = { count: id === line.id ? count : 0, cents: amount };
    }
  }
  return allocation;
}
