import {
  receivedBeforeTip,
  type Transaction,
  billPayments,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  refunds as refundRows,
  workingOrders,
  saleReissues,
  readVenueClock,
  withTransaction,
} from "@waitron/db";
import {
  type RefundRefusalReason,
  findPaymentsByBillPayments,
  MANUAL_PROVIDER,
  findCaptureWarning,
} from "@waitron/payments";
import {
  type Decimal,
  type SaleId,
  centsToDecimal,
  decimalToCents,
  AppError,
  earlierBusinessDayCheck,
  subtractDecimal,
  sumDecimals,
  addDecimal,
  compareDecimal,
} from "@waitron/shared";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { type TakenOffBy, advancesTakenOff } from "./advance-taken-off.js";
import type { AdvanceTicket, AdvancePaymentMoney } from "./bill-advances.js";
import { money, cashChange, ZERO } from "./bill-allocation.js";
import { keptTipShares } from "./kept-tip-shares.js";
import { billCardRefundRemaining } from "./tender-refund-balance.js";
import { CANCELLED } from "./cancelled-bill.js";
import {
  type PaymentRow,
  type RefundRow,
  type PaymentMoney,
  readPaymentRows,
  advancesPaidBy,
  moneyOf,
  fundsOf,
  canChooseReaderPayment,
  readBillFigures,
  tipsHeld,
} from "./bill-payment-rows.js";
import { type OutsideCardDetails, outsideCardDetails } from "./outside-card.js";
import {
  type PaymentMove,
  type PaymentRefund,
  closedBillMoney,
  paymentMove,
  refundsOfPayments,
  tenderedPayments,
  undecidedPayments,
} from "./closed-bill-money.js";
import { refundNeedsOf, type RefundNeeds } from "./refund-permission.js";
import { billStaffNames, readKeeps } from "./kept-tip-shares.js";
import { reopenedMoneyAt } from "./reopened-bill-money.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { sentCounterOrderWithoutReceipt } from "./sent-order-open.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { BookingPayments } from "@waitron/module";
import "./errors.js";
import type { BillPaymentMethod } from "./bill-payment-method.js";
import {
  readWaitingBookingPayments,
  type WaitingBookingPaymentView,
} from "./booking-advance-waiting.js";

/** Money given back from one bill payment, before its bill settled or through the tender it became. */
export interface BillRefundView {
  dashboard?: true;
  by?: string;
  keptTipAmount?: Decimal;
  method?: "cash";
  refusalReason?: RefundRefusalReason;
  id: string;
  paymentId: string;
  submissionId: string;
  appliedAmount: Decimal;
  tipAmount: Decimal;
  reason: string;
  state: "pending" | "completed" | "failed";
  createdAt: string;
  completedAt: string | null;
}

export interface BillPaymentView extends OutsideCardDetails {
  by?: string;
  keptTip?: Decimal;
  canChoose?: true;
  readerChoice?: NonNullable<PaymentRow["readerChoice"]>;
  readerCheckedAt?: string;
  externalRef?: string;
  cardLast4?: string;
  /** It paid an advance, whose own sale is `saleId`. */
  hasTicket?: true;
  saleId?: string;
  /** Once the advance's receipt was made a full invoice: that invoice's sale, which `ticket`
   * shows; the money stays on `saleId`. */
  fullInvoiceSaleId?: string;
  ticket?: AdvanceTicket;
  /** The bill's invoice that took the advance off, once issued; never a corrective of it. */
  takenOffBy?: TakenOffBy;
  left?: Decimal;
  tipLeft?: Decimal;
  /** What Refund a payment gave back from the advance's ticket; `left` still counts it. */
  givenBack?: Decimal;
  id: string;
  submissionId: string;
  kind: PaymentRow["kind"];
  shareOf: number | null;
  method: BillPaymentMethod;
  /** A card's: keyed on a separate terminal (`manual`), or taken at a reader; `null` otherwise. */
  entry: "manual" | "reader" | null;
  applied: Decimal;
  held?: Decimal;
  tip: Decimal;
  tendered: Decimal | null;
  /** Cash only: handed back when the payment was taken. */
  change: Decimal | null;
  state: "pending" | "received" | "failed" | "declined";
  createdAt: string;
  receivedAt: string | null;
  /** What a refund of it to its card and one in cash need; absent for a booking advance. */
  refundNeeds?: RefundNeeds;
  /** Its refunds, those given back from the tender it became included. */
  refunds: BillRefundView[];
  /** What is left of it to refund: its applied money and its tip, less every refund not failed. */
  refundable: { applied: Decimal; tip: Decimal };
  /** Includes the remaining tip. A payment can return its own held share plus later excess. */
  refundableWithoutOwing: Decimal;
  move: PaymentMove;
}

export interface BillBalance {
  alreadyRefunded?: Decimal;
  billNumber?: number | null;
  billName?: string | null;
  timeZone?: string;
  keeps?: { by: string; at: string; amount: Decimal }[];
  captureWarning?: import("@waitron/payments").CaptureMismatch;
  workingOrderId: string;
  /** The bill's revision, read with these figures: the one its lines are read at. */
  revision: number;
  /** Hand-over at Counter or the end of service at a table. */
  collectedAt?: string;
  /** The sale the bill issued; absent while it has none. */
  saleId?: SaleId;
  /** That sale was made a full invoice, or reissued by Change customer. */
  reissued?: true;
  dayClosed?: true;
  status: "open" | "placed" | "settled" | "abandoned";
  /** A cancelled bill that has not ended yet. */
  cancelled?: true;
  total: Decimal;
  /** The net applied of the received payments; on a settled or reopened bill, the total less what
   * it owes ({@link closedBillMoney}, {@link reopenedMoneyAt}), so a refund given back from a tender
   * counts. */
  received: Decimal;
  /** Pending amounts still held against the bill, including cards counted as paid. */
  reserved: Decimal;
  /** The total less received and reserved, negative when overpaid; zero once the bill is
   * abandoned. */
  outstanding: Decimal;
  /** Money still undecided after day close plus any later excess. */
  overpaid: Decimal;
  /** The net tips of the received payments. */
  tips: Decimal;
  refundDestinations?: { overpaid: RefundDestination[]; keptTip: RefundDestination[] };
  payments: BillPaymentView[];
  /** On an open bill, or a sent Counter order with no receipt: the open bill its chosen items moved
   * to (Pay for items) while a card payment of theirs is pending. */
  beingPaidOn?: { billId: string; billNumber: number | null };
  /** Booking payments a bill could take off, when the caller gives the seats. */
  bookingPaymentsWaiting?: WaitingBookingPaymentView[];
}

interface RefundDestination {
  method: "cash" | "card";
  /** Cash spanning several payments has no single refund URL. */
  paymentId?: string;
  shares?: { paymentId: string; amount: Decimal }[];
  maximum: Decimal;
  available: boolean;
  reason: { code: string } | null;
}

export function excessShares(
  received: PaymentMoney[],
  refunds: PaymentRefund[],
  excess: Decimal,
  booked: ReadonlyMap<string, number> = new Map(),
) {
  // `held` is oldest first, so reversing it before this stable sort puts the later of two payments
  // received at the same instant first.
  const newestFirst = [...received]
    .reverse()
    .sort((a, b) => b.row.receivedAt!.localeCompare(a.row.receivedAt!));
  let left = decimalToCents(excess);
  if (!left) return [];
  const available = newestFirst.map(({ row }) => {
    const { applied } = refundableOf(
      row,
      refunds.filter((r) => r.paymentId === row.id),
      undefined,
    );
    return { row, cents: decimalToCents(applied) - (booked.get(row.id) ?? 0) };
  });
  // A discount after reopening can go back with the money held at day close.
  const whole =
    available.find(({ row, cents }) => booked.has(row.id) && cents >= left) ??
    available.find(({ cents }) => cents >= left);
  if (whole) return [{ row: whole.row, cents: left }];

  const moves: { row: PaymentRow; cents: number }[] = [];
  for (const { row, cents: amount } of available.sort((a, b) => b.cents - a.cents)) {
    if (left === 0) break;
    const cents = Math.min(left, amount);
    if (cents <= 0) continue;
    moves.push({ row, cents });
    left -= cents;
  }
  return moves;
}

export function overpaidShares(
  sources: PaymentMoney[],
  refunds: PaymentRefund[],
  mealExtra: number,
  undecided: Awaited<ReturnType<typeof undecidedPayments>>,
) {
  const applied = new Map(undecided.map(({ row, cents }) => [row.id, cents]));
  for (const { row, cents } of excessShares(sources, refunds, centsToDecimal(mealExtra), applied))
    applied.set(row.id, (applied.get(row.id) ?? 0) + cents);
  return applied;
}

async function refundDestinations(
  tx: Transaction,
  workingOrderId: string,
  held: PaymentMoney[],
  cards: Awaited<ReturnType<typeof findPaymentsByBillPayments>>,
  refunds: PaymentRefund[],
  advanced: Set<string>,
  mealExtra: number,
  undecided: Awaited<ReturnType<typeof undecidedPayments>>,
): Promise<BillBalance["refundDestinations"]> {
  if (refunds.some((r) => r.state === "pending")) return undefined;
  const sources = held.filter(
    ({ row }) =>
      row.state === "received" &&
      !advanced.has(row.id) &&
      (row.method === "card" || row.method === "cash"),
  );
  const kept = new Map<string, number>();
  if (sources.some(({ row }) => row.tip > 0)) {
    for (const { paymentId, remaining } of await keptTipShares(tx, [workingOrderId]))
      kept.set(paymentId, (kept.get(paymentId) ?? 0) + remaining);
  }
  if (!kept.size && !undecided.length && !mealExtra) return undefined;
  const applied = overpaidShares(sources, refunds, mealExtra, undecided);
  for (const { row } of sources) {
    const card = cards.get(row.id);
    if (!card || (!applied.get(row.id) && !kept.get(row.id))) continue;
    const available = refundableOf(
      row,
      refunds.filter((r) => r.paymentId === row.id),
      undefined,
    );
    const [meal, tip] = await billCardRefundRemaining(
      tx,
      row,
      card,
      available.applied,
      available.tip,
    );
    applied.set(row.id, Math.min(applied.get(row.id) ?? 0, decimalToCents(meal)));
    kept.set(row.id, Math.min(kept.get(row.id) ?? 0, decimalToCents(tip)));
  }
  function choices(shares: Map<string, number>): RefundDestination[] {
    const result: RefundDestination[] = [];
    let total = 0;
    const parts: { paymentId: string; amount: Decimal }[] = [];
    for (const { row } of sources) {
      const cents = shares.get(row.id) ?? 0;
      if (cents <= 0) continue;
      parts.push({ paymentId: row.id, amount: centsToDecimal(cents) });
      total += cents;
      if (row.method === "card")
        result.push({
          method: "card",
          paymentId: row.id,
          maximum: centsToDecimal(cents),
          available: true,
          reason: null,
        });
    }
    if (parts.length)
      result.unshift({
        method: "cash",
        ...(parts.length === 1 ? { paymentId: parts[0]!.paymentId } : { shares: parts }),
        maximum: centsToDecimal(total),
        available: true,
        reason: null,
      });
    return result;
  }
  const destinations = { overpaid: choices(applied), keptTip: choices(kept) };
  return destinations.overpaid.length || destinations.keptTip.length ? destinations : undefined;
}

/** The seats a balance reads booking payments waiting from, at `now`. */
export interface WaitingSeats {
  seats: readonly BookingPayments[];
  now: Date;
}

export function toRefundView(
  refund: RefundRow | PaymentRefund,
  originalMethod?: BillPaymentMethod,
): BillRefundView {
  return {
    ...(originalMethod === "card" && refund.method === "cash" ? { method: "cash" } : {}),
    id: refund.id,
    paymentId: "paymentId" in refund ? refund.paymentId : refund.billPaymentId!,
    submissionId: refund.submissionId,
    appliedAmount: centsToDecimal(refund.appliedAmount),
    tipAmount: centsToDecimal(refund.tipAmount),
    reason: refund.reason,
    state: refund.state,
    createdAt: refund.createdAt,
    completedAt: refund.completedAt,
  };
}
function toView(
  payment: PaymentRow,
  refunds: readonly PaymentRefund[],
  card:
    | (Parameters<typeof outsideCardDetails>[0] & {
        provider: string;
        state: string;
        readerDispatchedAt: string | null;
        externalRef: string | null;
        cardLast4: string | null;
      })
    | undefined,
  advance:
    | (PaymentMoney &
        Pick<AdvancePaymentMoney, "saleId" | "fullInvoiceSaleId" | "ticket" | "givenBack"> & {
          takenOffBy: TakenOffBy | undefined;
          waiting: number;
        })
    | undefined,
  receivedOnEarlierDay: boolean | undefined,
  choices: {
    names: Map<string, string>;
    kept: number;
    tendered: boolean;
    overpaid: Decimal;
    now: Date | null;
  },
): BillPaymentView {
  const own = refunds.filter((refund) => refund.paymentId === payment.id);
  const refundable = own.some((r) => r.emergencySource)
    ? { applied: ZERO, tip: ZERO }
    : refundableOf(payment, own, advance);
  const manual = card?.provider === MANUAL_PROVIDER ? card : undefined;
  const cardLast4 = manual === undefined && payment.state === "received" ? card?.cardLast4 : null;
  return {
    ...(payment.requestedBy !== null && { by: choices.names.get(payment.requestedBy)! }),
    ...(choices.kept && { keptTip: centsToDecimal(choices.kept) }),
    ...(payment.state === "pending" &&
      payment.readerChoice && { readerChoice: payment.readerChoice }),
    ...(payment.state === "pending" &&
      payment.readerCheckedAt && { readerCheckedAt: payment.readerCheckedAt }),
    ...(canChooseReaderPayment(payment, card, choices.now) && { canChoose: true as const }),
    ...outsideCardDetails(manual ?? {}),
    ...(manual?.externalRef == null ? {} : { externalRef: manual.externalRef }),
    ...(cardLast4 == null ? {} : { cardLast4 }),
    ...(advance === undefined
      ? {}
      : {
          hasTicket: true as const,
          saleId: advance.saleId,
          ...(advance.fullInvoiceSaleId === undefined
            ? {}
            : { fullInvoiceSaleId: advance.fullInvoiceSaleId }),
          ticket: advance.ticket,
          ...(advance.takenOffBy === undefined ? {} : { takenOffBy: advance.takenOffBy }),
          left: money(advance.netApplied),
          tipLeft: money(advance.netTip),
          givenBack: centsToDecimal(advance.givenBack),
        }),
    id: payment.id,
    submissionId: payment.submissionId,
    kind: payment.kind,
    shareOf: payment.shareOf,
    method: payment.method,
    entry: payment.method !== "card" ? null : manual ? "manual" : "reader",
    applied: centsToDecimal(payment.applied),
    ...(payment.held > 0 ? { held: centsToDecimal(payment.held) } : {}),
    tip: centsToDecimal(payment.tip),
    tendered: payment.tendered === null ? null : centsToDecimal(payment.tendered),
    change:
      payment.tendered === null
        ? null
        : cashChange(payment.tendered, receivedBeforeTip(payment), payment.tip),
    state: payment.state,
    createdAt: payment.createdAt,
    receivedAt: payment.receivedAt,
    ...((payment.method === "card" || payment.method === "cash") &&
    receivedOnEarlierDay !== undefined
      ? {
          refundNeeds: {
            ...refundNeedsOf(payment.method, manual !== undefined, receivedOnEarlierDay),
            ...(payment.method === "cash" && compareDecimal(refundable.tip, ZERO) > 0
              ? { tipInCash: refundNeedsOf("cash", false, receivedOnEarlierDay, true).inCash }
              : {}),
          },
        }
      : {}),
    refunds: own.map((refund) => ({
      ...toRefundView(refund, payment.method),
      ...(refund.source === "dashboard" && { dashboard: true as const }),
      by: choices.names.get(refund.requestedBy)!,
      ...(refund.keptTipAmount && { keptTipAmount: centsToDecimal(refund.keptTipAmount) }),
    })),
    refundable: { applied: money(refundable.applied), tip: money(refundable.tip) },
    refundableWithoutOwing: money(
      addDecimal(
        refundable.tip,
        compareDecimal(refundable.applied, choices.overpaid) < 0
          ? refundable.applied
          : choices.overpaid,
      ),
    ),
    move: paymentMove({
      advance: advance !== undefined,
      tendered: choices.tendered,
      refunding: own.some((refund) => refund.state === "pending"),
    }),
  };
}
/** What is left to refund of a received payment: for an advance, what is left of it less the refunds
 * `waiting` in its own open correction, in cents; for any other,
 * its amount and tip less every refund of it that has not failed. */
export function refundableOf(
  payment: PaymentRow,
  own: readonly PaymentRefund[],
  advance: (PaymentMoney & { waiting: number }) | undefined,
): { applied: Decimal; tip: Decimal } {
  if (payment.state !== "received") return { applied: ZERO, tip: ZERO };
  if (advance !== undefined)
    return {
      applied: subtractDecimal(advance.netApplied, centsToDecimal(advance.waiting)),
      tip: advance.netTip,
    };
  const held = own.filter((refund) => refund.state !== "failed");
  const less = (amount: number, pick: (refund: PaymentRefund) => number) =>
    centsToDecimal(
      Math.max(
        0,
        held.reduce((left, refund) => left - pick(refund), amount),
      ),
    );
  return {
    applied: less(receivedBeforeTip(payment), (refund) => refund.appliedAmount),
    tip: less(payment.tip, (refund) => refund.tipAmount),
  };
}
/**
 * The bill's balance and its payments; `working_order.not_found` for an unknown bill. `total` is
 * the bill's total when the caller has priced its current lines in this transaction already. Each
 * payment's `refundNeeds` takes the trading day running at `now`: a balance a till is answered with
 * passes the box's trusted reading, which the refund routes decide on. `now` is null for an answer
 * given without reading the clock, such as a payment's replay: it then names no `refundNeeds`, and
 * the till leaves the refund's right to the box.
 */
export async function readBillBalance(
  tx: Transaction,
  workingOrderId: string,
  {
    total,
    waiting,
    now,
    dashboard,
    showTimeZone,
  }: {
    dashboard?: boolean;
    showTimeZone?: boolean;
    total?: Decimal;
    waiting?: WaitingSeats;
    now: Date | null;
  },
): Promise<BillBalance> {
  const [order] = await tx
    .select({
      billNumber: workingOrders.billNumber,
      billName: workingOrders.billName,
      status: workingOrders.status,
      revision: workingOrders.revision,
      partyId: workingOrders.partyId,
      collectedAt: workingOrders.collectedAt,
      cancelled: CANCELLED,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order === undefined) {
    throw new AppError("working_order.not_found", { workingOrderId });
  }
  const { rows, advanced } = await readPaymentRows(tx, [workingOrderId]);
  const refunds = await refundsOfPayments(
    tx,
    rows.map((row) => row.id),
  );
  const shares = rows.some((row) => row.tip > 0) ? await readKeeps(tx, [workingOrderId]) : [];
  const names = await billStaffNames(tx, [
    ...rows.map((row) => row.requestedBy).filter((id) => id !== null),
    ...refunds.map((row) => row.requestedBy),
    ...shares.map((share) => share.keptBy),
  ]);
  const keeps = new Map<string, { by: string; at: string; amount: Decimal }>();
  const kept = new Map<string, number>();
  for (const share of shares) {
    const key = JSON.stringify([share.keptBy, share.keptAt]);
    const amount = addDecimal(keeps.get(key)?.amount ?? ZERO, centsToDecimal(share.amount));
    keeps.set(key, { by: names.get(share.keptBy)!, at: share.keptAt, amount: money(amount) });
    kept.set(share.paymentId, (kept.get(share.paymentId) ?? 0) + share.amount);
  }
  const advances = await advancesPaidBy(tx, [workingOrderId], advanced);
  const held = moneyOf(rows, refunds, advances.payments);
  const cards = await findPaymentsByBillPayments(
    tx,
    rows.filter((row) => row.method === "card").map((row) => row.id),
  );
  const { meal, due, issued } = await readBillFigures(tx, workingOrderId, advances, total);
  const funds = fundsOf(workingOrderId, meal, held);
  const reopened =
    order.status === "open" &&
    issued !== undefined &&
    (await isReopenedIn(tx, null, workingOrderId))
      ? await reopenedMoneyAt(tx, workingOrderId, due)
      : undefined;
  const alreadyRefunded = reopened && money(centsToDecimal(reopened.givenBack));
  const owed =
    order.status === "settled"
      ? (await closedBillMoney(tx, [workingOrderId])).get(workingOrderId)?.owed
      : reopened?.owed;
  const received =
    owed === undefined ? funds.received : subtractDecimal(funds.total, centsToDecimal(owed));
  const outstanding = subtractDecimal(subtractDecimal(funds.total, received), funds.reserved);
  const liveExcess = Math.max(0, -decimalToCents(outstanding));
  const undecided =
    rows.some((row) => row.held > 0) && (order.status === "settled" || order.status === "open")
      ? await undecidedPayments(
          tx,
          workingOrderId,
          order.status === "open" ? liveExcess : undefined,
        )
      : [];
  const heldTotal = undecided.reduce((sum, move) => sum + move.cents, 0);
  const mealExtra = order.status === "settled" ? liveExcess : liveExcess - heldTotal;
  const overpaid = order.status === "abandoned" ? ZERO : centsToDecimal(heldTotal + mealExtra);
  const tendered = await tenderedPayments(
    tx,
    rows.map((row) => row.id),
  );
  const takenOff = await advancesTakenOff(
    tx,
    [...advances.payments.values()].map((advance) => advance.saleId),
  );
  const refundsWaiting = await waitingRefundsOf(
    tx,
    [...advances.payments.values()].map((advance) => advance.saleId),
  );
  const advanceOf = (payment: PaymentMoney) => {
    const advance = advances.payments.get(payment.row.id);
    return advance === undefined
      ? undefined
      : {
          ...payment,
          saleId: advance.saleId,
          fullInvoiceSaleId: advance.fullInvoiceSaleId,
          ticket: advance.ticket,
          givenBack: advance.givenBack,
          takenOffBy: takenOff.get(advance.saleId),
          waiting: refundsWaiting.get(advance.saleId) ?? 0,
        };
  };
  const [reissue] =
    issued === undefined
      ? []
      : await tx
          .select({ id: saleReissues.id })
          .from(saleReissues)
          .where(eq(saleReissues.originalSaleId, issued.saleId));
  const captureWarning = await findCaptureWarning(tx, { orderIds: [workingOrderId] });
  const clock =
    now !== null &&
    held.some(
      ({ row }) =>
        showTimeZone ||
        (row.receivedAt !== null && (row.method === "card" || row.method === "cash")),
    )
      ? await readVenueClock(tx)
      : undefined;
  const earlierDay =
    now === null ? undefined : clock ? earlierBusinessDayCheck(clock, now) : () => false;
  const beingPaidOn = await itemsBeingPaidOn(tx, workingOrderId, order);
  const bookingPaymentsWaiting =
    waiting === undefined
      ? undefined
      : await readWaitingBookingPayments(tx, waiting.seats, order.partyId, waiting.now);
  const destinations = await refundDestinations(
    tx,
    workingOrderId,
    held,
    cards,
    refunds,
    advanced,
    order.status === "abandoned" ? 0 : mealExtra,
    undecided,
  );
  return {
    ...(destinations ? { refundDestinations: destinations } : {}),
    ...(captureWarning === undefined ? {} : { captureWarning }),
    ...(beingPaidOn === undefined ? {} : { beingPaidOn }),
    workingOrderId,
    revision: order.revision,
    ...(order.collectedAt === null ? {} : { collectedAt: order.collectedAt }),
    ...(issued === undefined ? {} : { saleId: issued.saleId }),
    ...(reissue === undefined ? {} : { reissued: true as const }),
    status: order.status,
    ...((order.status === "open" || order.status === "placed") &&
      order.cancelled && { cancelled: true as const }),
    ...((order.status === "placed" || undecided.length > 0) &&
      issued?.dayClosed && { dayClosed: true }),
    total: money(funds.total),
    ...(alreadyRefunded && compareDecimal(alreadyRefunded, ZERO) > 0 && { alreadyRefunded }),
    received: money(received),
    reserved: money(funds.reserved),
    outstanding: order.status === "abandoned" ? ZERO : money(outstanding),
    overpaid,
    tips: money(sumDecimals(tipsHeld(held))),
    ...(dashboard && { billNumber: order.billNumber, billName: order.billName }),
    ...(showTimeZone && clock && { timeZone: clock.timeZone }),
    ...(keeps.size && { keeps: [...keeps.values()] }),
    payments: held.map((payment) =>
      toView(
        payment.row,
        refunds,
        cards.get(payment.row.id),
        advanceOf(payment),
        earlierDay && payment.row.receivedAt !== null && earlierDay(payment.row.receivedAt),
        {
          names,
          kept: kept.get(payment.row.id) ?? 0,
          tendered: tendered.has(payment.row.id),
          overpaid: undecided.length
            ? centsToDecimal(
                mealExtra + (undecided.find(({ row }) => row.id === payment.row.id)?.cents ?? 0),
              )
            : overpaid,
          now,
        },
      ),
    ),
    ...(bookingPaymentsWaiting === undefined ? {} : { bookingPaymentsWaiting }),
  };
}

/** The cents of the refunds, completed or pending, in each of these advances' own open correction. */
async function waitingRefundsOf(
  tx: Transaction,
  advanceSaleIds: readonly string[],
): Promise<Map<string, number>> {
  if (advanceSaleIds.length === 0) return new Map();
  const rows = await tx
    .select({
      saleId: invoiceCorrections.originalSaleId,
      cents: sql<number>`sum(${refundRows.appliedAmount})`.mapWith(Number),
    })
    .from(invoiceCorrections)
    .innerJoin(
      invoiceCorrectionRefunds,
      eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrections.id),
    )
    .innerJoin(refundRows, eq(refundRows.id, invoiceCorrectionRefunds.tenderRefundId))
    .where(
      and(
        inArray(invoiceCorrections.originalSaleId, [...advanceSaleIds]),
        eq(invoiceCorrections.state, "open"),
        ne(refundRows.state, "failed"),
      ),
    )
    .groupBy(invoiceCorrections.originalSaleId);
  return new Map(rows.map(({ saleId, cents }) => [saleId, cents]));
}

async function itemsBeingPaidOn(
  tx: Transaction,
  sourceId: string,
  source: { status: string; partyId: string | null },
): Promise<BillBalance["beingPaidOn"]> {
  if (source.status !== "open" && (source.status !== "placed" || source.partyId !== null))
    return undefined;
  const [row] = await tx
    .select({ billId: workingOrders.id, billNumber: workingOrders.billNumber })
    .from(workingOrders)
    .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
    .where(
      and(
        eq(workingOrders.itemsPaidFrom, sourceId),
        eq(workingOrders.status, "open"),
        eq(billPayments.state, "pending"),
      ),
    )
    .limit(1);
  if (row === undefined || source.status === "open") return row;
  return (await sentCounterOrderWithoutReceipt(tx, sourceId, source)) ? row : undefined;
}
/** Reads a bill's balance in its own transaction. */
export async function getBillBalance(
  deps: Pick<TillSaleDeps, "db">,
  workingOrderId: string,
  at: { showTimeZone?: boolean; waiting?: WaitingSeats; now: Date | null },
): Promise<BillBalance> {
  return withTransaction(deps.db, (tx) => readBillBalance(tx, workingOrderId, at));
}
