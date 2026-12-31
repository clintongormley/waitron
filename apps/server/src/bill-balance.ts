import { isUnansweredCopy } from "./copied-bill-mark.js";
import { arrivedLate } from "./counted-refunds.js";
import {
  receivedBeforeTip,
  isTipUsed,
  type Transaction,
  billPayments,
  workingOrders,
  saleReissues,
  readVenueClock,
  withTransaction,
} from "@waitron/db";
import { type RefundRefusalReason, MANUAL_PROVIDER, findCaptureWarning } from "@waitron/payments";
import {
  type Decimal,
  type SaleId,
  centsToDecimal,
  decimal,
  decimalToCents,
  AppError,
  earlierBusinessDayCheck,
  subtractDecimal,
  sumDecimals,
  addDecimal,
  compareDecimal,
} from "@waitron/shared";
import { and, eq } from "drizzle-orm";
import { type TakenOffBy, advancesTakenOff } from "./advance-taken-off.js";
import { type AdvanceTicket, type AdvancePaymentMoney, bookingOf } from "./bill-advances.js";
import { money, cashChange, ZERO } from "./bill-allocation.js";
import { keptTipShares } from "./kept-tip-shares.js";
import { billCardRefundRemaining, readRefundableTenders } from "./tender-refund-balance.js";
import { hasStoredLines } from "./stored-order-lines.js";
import { CANCELLED } from "./cancelled-bill.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { correctionOpenRefusal, openCorrectionOf } from "./invoice-correction-legs.js";
import { cardsOfPayments, tendersOfPayments, type CardCharge } from "./bill-payment-tenders.js";
import {
  type PaymentRow,
  type RefundRow,
  type PaymentMoney,
  uncountedCash,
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
  type AdvanceExcess,
  refundDecision,
  heldInAdvances,
  paymentMove,
  paymentReturned,
  refundsOfPayments,
  tenderedPayments,
  undecidedPayments,
} from "./closed-bill-money.js";
import { advanceExcessesOnce, closedMoneyCountedOnce } from "./closed-money-counted-once.js";
import { cardSaleMoment, type CardTiming } from "./sale-day.js";
import { refundNeedsOf, type RefundNeeds } from "./refund-permission.js";
import { billStaffNames, readKeeps } from "./kept-tip-shares.js";
import { reopenedMoneyAt } from "./reopened-bill-money.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { sentCounterOrderWithoutReceipt } from "./sent-order-open.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { BookingPayments, CustomerBookings } from "@waitron/module";
import "./errors.js";
import type { BillPaymentMethod } from "./bill-payment-method.js";
import {
  bookingPayers,
  readWaitingBookingPayments,
  type WaitingBookingPaymentView,
} from "./booking-advance-waiting.js";

/** Money given back from one bill payment, before its bill settled or through the tender it became. */
export interface BillRefundView {
  countedBy?: string;
  countedAt?: string;
  recordedBy?: string;
  recordedAt?: string;
  sentAt?: string;
  boxTime?: string;
  provider?: string;
  lastLookupAt?: string;
  lastLookupAnswer?: RefundRow["lastLookupAnswer"];
  superseded?: true;
  dashboard?: true;
  by?: string;
  keptTipAmount?: Decimal;
  /** How it went back, where that is not how the payment was made. */
  method?: RefundRow["method"];
  refusalReason?: RefundRefusalReason;
  id: string;
  paymentId: string;
  submissionId: string;
  appliedAmount: Decimal;
  tipAmount: Decimal;
  reason: string;
  note?: string;
  state: "pending" | "completed" | "failed";
  createdAt: string;
  completedAt: string | null;
  returned?: string;
  /** The tip went to the bill, back to nobody. */
  forBill?: true;
}

export interface BillPaymentView extends OutsideCardDetails {
  by?: string;
  /** Cash received into no drawer and no waiter's float, so no count holds it. */
  uncountedCash?: true;
  /** A tip already on the bill, used to pay it: no cash came in. */
  fromTip?: true;
  /** A booking's payment: its current document's customer, else the booking's contact, which only a
   * balance read with {@link WaitingSeats.customers} names. */
  payer?: string;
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
  stopRequested?: true;
  entry: "manual" | "reader" | "online" | null;
  applied: Decimal;
  held?: Decimal;
  tip: Decimal;
  tendered: Decimal | null;
  /** Cash only: handed back when the payment was taken. */
  change: Decimal | null;
  state: "pending" | "received" | "failed" | "declined";
  createdAt: string;
  /** When the money moved; the row's own `received_at` is when it was confirmed, if its day was over. */
  receivedAt: string | null;
  /** What a refund of it to its card and one in cash need; absent for a booking advance. */
  refundNeeds?: RefundNeeds;
  /** Its refunds, those given back from the tender it became included. */
  refunds: BillRefundView[];
  /** What is left of it to refund ({@link refundableOf}); nothing once another box gave it back. */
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
   * it owes ({@link closedMoneyCountedOnce}, {@link reopenedMoneyAt}). */
  received: Decimal;
  /** Pending amounts still held against the bill, including cards counted as paid. */
  reserved: Decimal;
  /** The total less received and reserved, zero once the bill is
   * abandoned. */
  outstanding: Decimal;
  /** Money still undecided after day close plus any later excess, `overpaidInAdvances` included. */
  overpaid: Decimal;
  /** The part of `overpaid` a closed bill's advances hold, neither given back nor kept as a tip. */
  overpaidInAdvances?: Decimal;
  /** When advances hold part of the excess, Keep can differ from both Refund and the total. */
  keepAsTip?: Decimal;
  /** The net tips of the received payments. */
  tips: Decimal;
  /** The most of the tip that may pay what the bill owes; absent when none may. */
  tipToUse?: Decimal;
  tipAvailable?: Decimal;
  /** Each time the tip was used to pay the bill, by its request id, however many tips it took. */
  tipsUsed?: { id: string; at: string; by: string; amount: Decimal }[];
  refundDestinations?: { overpaid: RefundDestination[]; keptTip: RefundDestination[] };
  payments: BillPaymentView[];
  /** On an open bill, or a sent Counter order with no receipt: the open bill its chosen items moved
   * to (Pay for items) while a card payment of theirs is pending. */
  beingPaidOn?: { billId: string; billNumber: number | null };
  /** Booking payments a bill could take off, when the caller gives the seats. */
  bookingPaymentsWaiting?: WaitingBookingPaymentView[];
}

interface RefundDestination {
  method: "cash" | "card" | "outside_waitron";
  /** A way spanning several payments has no single refund URL. */
  paymentId?: string;
  shares?: { paymentId: string; amount: Decimal }[];
  maximum: Decimal;
  available: boolean;
  reason: { code: string } | null;
}

/** Orders a tip used for the bill after the money guests paid, which goes back first. */
const tipUsedLast = (a: PaymentRow, b: PaymentRow) => Number(isTipUsed(a)) - Number(isTipUsed(b));

export function excessShares(
  received: PaymentMoney[],
  refunds: PaymentRefund[],
  excess: Decimal,
  booked: ReadonlyMap<string, number> = new Map(),
  /** The bill's advances. What went back of a booking before it came to the bill is already off
   * the amount the bill holds. */
  advances: Map<string, AdvancePaymentMoney> = new Map(),
) {
  // `held` is oldest first, so reversing it before this stable sort puts the later of two payments
  // received at the same instant first.
  const newestFirst = [...received]
    .reverse()
    .sort((a, b) => b.row.receivedAt!.localeCompare(a.row.receivedAt!));
  let left = decimalToCents(excess);
  if (!left) return [];
  const available = newestFirst.map((payment) => {
    const { row } = payment;
    const { applied } = refundableOf(
      row,
      refunds.filter((r) => r.paymentId === row.id),
      bookingOf(payment, advances),
    );
    return { row, cents: decimalToCents(applied) - (booked.get(row.id) ?? 0) };
  });
  // A discount after reopening can go back with the money held at day close.
  const whole =
    available.find(({ row, cents }) => booked.has(row.id) && cents >= left) ??
    available.find(({ row, cents }) => cents >= left && !isTipUsed(row));
  if (whole) return [{ row: whole.row, cents: left }];

  const moves: { row: PaymentRow; cents: number }[] = [];
  available.sort((a, b) => tipUsedLast(a.row, b.row) || b.cents - a.cents);
  for (const { row, cents: amount } of available) {
    if (left === 0) break;
    const cents = Math.min(left, amount);
    if (cents <= 0) continue;
    moves.push({ row, cents });
    left -= cents;
  }
  return moves;
}

export function advancesForTip(excesses: readonly AdvanceExcess[]) {
  return excesses.filter(({ held }) => held > 0);
}

export function byBooking(advances: PaymentMoney[]) {
  return {
    booked: advances.filter(({ row }) => row.method === "booking_advance"),
    guests: advances.filter(({ row }) => row.method !== "booking_advance"),
  };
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

function offerOf(
  method: RefundDestination["method"],
  parts: { paymentId: string; amount: Decimal }[],
): RefundDestination {
  return {
    method,
    ...(parts.length === 1 ? { paymentId: parts[0]!.paymentId } : { shares: parts }),
    maximum: money(sumDecimals(parts.map((part) => part.amount))),
    available: true,
    reason: null,
  };
}

/** What can still go back of the card charge that paid the booking sold as `saleId`. */
async function bookingCardRemaining(tx: Transaction, saleId: string): Promise<[Decimal, Decimal]> {
  const [tender] = await readRefundableTenders(tx, saleId);
  return [decimal(tender?.appliedRemaining ?? ZERO), decimal(tender?.tipRemaining ?? ZERO)];
}

async function refundDestinations(
  tx: Transaction,
  workingOrderId: string,
  held: PaymentMoney[],
  cards: ReadonlyMap<string, CardCharge>,
  refunds: PaymentRefund[],
  advanced: Set<string>,
  taken: Map<string, AdvancePaymentMoney>,
  mealExtra: number,
  undecided: Awaited<ReturnType<typeof undecidedPayments>>,
  reopened: boolean,
  beforeIssue: boolean,
  excesses: readonly AdvanceExcess[],
): Promise<BillBalance["refundDestinations"]> {
  if (refunds.some((r) => r.state === "pending")) return undefined;
  // This box gives back nothing more of a payment `emergencyRefundTenders` blocks.
  const elsewhere = (id: string) => refunds.some((r) => r.emergencySource && r.paymentId === id);
  const payable = held.filter(
    ({ row }) => row.state === "received" && !(advanced.has(row.id) && elsewhere(row.id)),
  );
  const advances = payable.filter(({ row }) => advanced.has(row.id));
  const { booked, guests } = byBooking(advances);
  // On an open bill a booking's card comes before a used tip, as a guest's does.
  const card = (reopened || beforeIssue) && booked.some(({ row }) => cards.has(row.id));
  const tips = payable.filter(({ row }) => card && !undecided.length && isTipUsed(row));
  let sources = payable.filter((paid) => !advanced.has(paid.row.id) && !tips.includes(paid));
  const kept = new Map<string, number>();
  if (payable.some(({ row }) => row.tip > 0)) {
    for (const { paymentId, remaining } of await keptTipShares(tx, [workingOrderId]))
      kept.set(paymentId, (kept.get(paymentId) ?? 0) + remaining);
  }
  if (!kept.size && !undecided.length && !mealExtra && !excesses.length) return undefined;
  let applied = overpaidShares(sources, refunds, mealExtra, undecided);
  const short =
    undecided.reduce((sum, { cents }) => sum + cents, mealExtra) -
    [...applied.values()].reduce((sum, cents) => sum + cents, 0);
  if ((reopened || beforeIssue) && short > 0) {
    let back = excessShares(guests, refunds, centsToDecimal(mealExtra));
    // One payment holds the whole excess; the day close's extra stays with its own payment.
    if (back.length === 1 && back[0]!.cents === mealExtra)
      applied = new Map(undecided.map(({ row, cents }) => [row.id, cents]));
    else back = excessShares(guests, refunds, centsToDecimal(short));
    const left = short - back.reduce((sum, { cents }) => sum + cents, 0);
    const last = [...booked, ...tips];
    if (left > 0)
      back = [...back, ...excessShares(last, refunds, centsToDecimal(left), undefined, taken)];
    for (const { row, cents } of back) applied.set(row.id, cents);
    sources = [...sources, ...guests, ...last];
  } else if (excesses.length) {
    for (const { paymentId, held } of excesses) applied.set(paymentId, held);
    // Money with no receipt of its own goes back first, so fewer receipts are corrected.
    sources = [...sources, ...guests, ...booked];
  }
  for (const payment of advances) {
    if (kept.has(payment.row.id) && !sources.includes(payment)) sources.push(payment);
  }
  for (const { row } of sources) {
    const card = cards.get(row.id);
    if (!card || (!applied.get(row.id) && !kept.get(row.id))) continue;
    const available = refundableOf(
      row,
      refunds.filter((r) => r.paymentId === row.id),
      undefined,
    );
    const [meal, tip] =
      row.method === "booking_advance"
        ? await bookingCardRemaining(tx, taken.get(row.id)!.saleId)
        : await billCardRefundRemaining(tx, row, card, available.applied, available.tip);
    applied.set(row.id, Math.min(applied.get(row.id) ?? 0, decimalToCents(meal)));
    kept.set(row.id, Math.min(kept.get(row.id) ?? 0, decimalToCents(tip)));
  }
  function choices(shares: Map<string, number>): RefundDestination[] {
    const result: RefundDestination[] = [];
    const parts: { paymentId: string; amount: Decimal }[] = [];
    for (const { row } of sources) {
      const cents = shares.get(row.id) ?? 0;
      if (cents <= 0) continue;
      parts.push({ paymentId: row.id, amount: centsToDecimal(cents) });
      if (row.method === "card" || cards.has(row.id))
        result.push({
          method: "card",
          paymentId: row.id,
          maximum: centsToDecimal(cents),
          available: true,
          reason: null,
        });
    }
    const held = parts.filter(({ paymentId }) => {
      const card = cards.get(paymentId);
      return !card || !paymentReturned(tx, card.provider, card.paymentRef);
    });
    // With only returned payments left, the press is refused and says why.
    const cash = held.length ? held : parts;
    // First: Outside Waitron copies it.
    if (parts.length) result.unshift(offerOf("cash", cash));
    return result;
  }
  const destinations = { overpaid: choices(applied), keptTip: choices(kept) };
  const isBooked = (part: { paymentId: string }) =>
    Number(booked.some(({ row }) => row.id === part.paymentId));
  // Whatever Cash takes first, a booking's own money may have gone back by other means.
  const outside = reopened
    ? excessShares(booked, refunds, centsToDecimal(mealExtra), undefined, taken).map(
        ({ row, cents }) => ({
          paymentId: row.id,
          amount: centsToDecimal(cents),
        }),
      )
    : [...(destinations.overpaid[0]?.shares ?? [])].sort((a, b) => isBooked(b) - isBooked(a));
  if (outside.length) destinations.overpaid.push(offerOf("outside_waitron", outside));
  for (const ways of [outside.length ? [] : destinations.overpaid, destinations.keptTip])
    if (ways[0]) ways.push({ ...ways[0], method: "outside_waitron" });
  return destinations.overpaid.length || destinations.keptTip.length ? destinations : undefined;
}

/** The seats a balance reads booking payments waiting from, at `now`. */
export interface WaitingSeats {
  seats: readonly BookingPayments[];
  now: Date;
  customers?: CustomerBookings;
}

export function toRefundView(
  refund: RefundRow | PaymentRefund,
  originalMethod?: BillPaymentMethod,
): BillRefundView {
  return {
    ...(originalMethod !== undefined && refund.method !== originalMethod
      ? { method: refund.method }
      : {}),
    id: refund.id,
    paymentId: "paymentId" in refund ? refund.paymentId : refund.billPaymentId!,
    submissionId: refund.submissionId,
    appliedAmount: centsToDecimal(refund.appliedAmount),
    tipAmount: centsToDecimal(refund.tipAmount),
    reason: refund.reason,
    ...(refund.note && { note: refund.note }),
    state: refund.state,
    createdAt: refund.createdAt,
    completedAt: refund.completedAt,
    ...(isTipUsed(refund) && { forBill: true as const }),
  };
}
function toView(
  payment: PaymentRow,
  refunds: readonly PaymentRefund[],
  card:
    | (CardTiming &
        Parameters<typeof outsideCardDetails>[0] & {
          provider: string;
          state: string;
          cancelRequestedAt: string | null;
          readerDispatchedAt: string | null;
          externalRef: string | null;
          cardLast4: string | null;
        })
    | undefined,
  advance:
    | (PaymentMoney &
        AdvancePaymentMoney & {
          takenOffBy: TakenOffBy | undefined;
        })
    | undefined,
  receivedOnEarlierDay: boolean | undefined,
  choices: {
    tx: Transaction;
    names: Map<string, string>;
    kept: number;
    tendered: boolean;
    overpaid: Decimal;
    now: Date | null;
    uncounted: boolean;
    payer: string | undefined;
  },
): BillPaymentView {
  const own = refunds.filter((refund) => refund.paymentId === payment.id);
  const refundable = own.some((r) => r.emergencySource)
    ? { applied: ZERO, tip: ZERO }
    : refundableOf(payment, own, advance);
  const manual = card?.provider === MANUAL_PROVIDER ? card : undefined;
  const cardLast4 = manual === undefined && payment.state === "received" ? card?.cardLast4 : null;
  const recorder = advance?.bookingRecord ? advance.bookingRecord.operatorId : payment.requestedBy;
  return {
    ...(recorder !== null && { by: choices.names.get(recorder)! }),
    ...(choices.uncounted && { uncountedCash: true as const }),
    ...(isTipUsed(payment) && { fromTip: true as const }),
    ...(choices.payer !== undefined && { payer: choices.payer }),
    ...(choices.kept && { keptTip: centsToDecimal(choices.kept) }),
    ...(payment.state === "pending" &&
      payment.readerChoice && { readerChoice: payment.readerChoice }),
    ...(payment.state === "pending" &&
      payment.readerCheckedAt && { readerCheckedAt: payment.readerCheckedAt }),
    ...(canChooseReaderPayment(payment, card, choices.now) && { canChoose: true as const }),
    ...outsideCardDetails(manual ?? {}),
    ...(manual?.externalRef == null ? {} : { externalRef: manual.externalRef }),
    ...(payment.phoneId &&
      payment.state === "pending" &&
      card?.cancelRequestedAt && { stopRequested: true as const }),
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
    entry:
      payment.method !== "card" && card === undefined
        ? null
        : payment.phoneId
          ? "online"
          : manual
            ? "manual"
            : "reader",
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
    receivedAt:
      advance?.bookingRecord?.at ??
      (payment.receivedAt && ((card && cardSaleMoment(card)) ?? payment.receivedAt)),
    ...((payment.method === "card" || payment.method === "cash") &&
    receivedOnEarlierDay !== undefined
      ? {
          refundNeeds: {
            ...refundNeedsOf(
              payment.method,
              manual !== undefined,
              receivedOnEarlierDay,
              isTipUsed(payment),
            ),
            ...(payment.method === "cash" && compareDecimal(refundable.tip, ZERO) > 0
              ? { tipInCash: refundNeedsOf("cash", false, receivedOnEarlierDay, true).inCash }
              : {}),
          },
        }
      : {}),
    refunds: own.map((refund) => ({
      ...toRefundView(refund, payment.method),
      ...refundDecision(choices.tx, refund, choices.names),
      ...(refund.state === "pending" &&
        refund.sentAt &&
        refund.provider &&
        choices.now && { boxTime: choices.now.toISOString() }),
      ...(refund.state === "pending" &&
        refund.lastLookupAt !== null && {
          lastLookupAt: refund.lastLookupAt,
          lastLookupAnswer:
            refund.providerStatus === "pending" ? "pending" : refund.lastLookupAnswer,
        }),
      ...(arrivedLate(own, refund) && { superseded: true as const }),
      ...(refund.source === "dashboard" && { dashboard: true as const }),
      ...(refund.requestedBy !== null && { by: choices.names.get(refund.requestedBy)! }),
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
const wasRefunded = ({ refunds }: BillPaymentView) =>
  refunds.some((refund) => refund.state === "completed");

/** The tip of the payment that may pay what the bill owes. A booking's payment keeps its own after
 * another box gave the payment back: using it pays no money out. A deposit's belongs to its receipt. */
export function usableTip({ method, hasTicket, tipLeft, refundable }: BillPaymentView): Decimal {
  if (method === "booking_advance") return tipLeft ?? ZERO;
  return hasTicket ? ZERO : refundable.tip;
}

/** The payments whose {@link usableTip} may pay what their bill owes, the first to use first: those
 * refunded, then the oldest. Not one on an old box's receipt (`returned`), whose tip belongs to that
 * receipt. Nor one whose card its provider shows returned in full. */
export function usableTips(
  payments: readonly BillPaymentView[],
  returned: ReadonlySet<string>,
): BillPaymentView[] {
  return payments
    .filter(
      (payment) =>
        !returned.has(payment.id) &&
        !payment.refunds.some((refund) => refund.returned) &&
        compareDecimal(usableTip(payment), ZERO) > 0,
    )
    .sort((a, b) => Number(wasRefunded(b)) - Number(wasRefunded(a)));
}

/** Why `tips` may not pay what the bill owes now, or null. */
export async function tipUseRefusal(
  tx: Transaction,
  { workingOrderId, payments }: BillBalance,
  tips: readonly BillPaymentView[],
): Promise<AppError | null> {
  if (payments.some(({ refunds }) => refunds.some((refund) => refund.state === "pending")))
    return new AppError("bill.refund_in_progress", { workingOrderId });
  if (payments.some((payment) => payment.state === "pending"))
    return new AppError("order.payment_in_flight", { workingOrderId });
  // A kept tip may leave a booking's receipt while its correction is open (`reserveTenderRefund`).
  const ids = tips.filter(({ method }) => method !== "booking_advance").map(({ id }) => id);
  for (const { saleId } of await tendersOfPayments(tx, ids)) {
    const open = await openCorrectionOf(tx, saleId);
    if (open !== undefined) return correctionOpenRefusal(saleId, open);
  }
  return unansweredCopiedBillRefusal(tx, [workingOrderId]);
}

/** What is left to refund of a received payment: for an advance, what is left of it less the
 * completed refunds that no filed correction takes off and the kept tips whose correction is open;
 * for any other, its amount and tip less every refund of it that has not failed. */
export function refundableOf(
  payment: PaymentRow,
  own: readonly PaymentRefund[],
  advance: (PaymentMoney & Pick<AdvancePaymentMoney, "toCorrect" | "waitingTip">) | undefined,
): { applied: Decimal; tip: Decimal } {
  if (payment.state !== "received") return { applied: ZERO, tip: ZERO };
  if (advance !== undefined) {
    const applied = subtractDecimal(
      advance.netApplied,
      addDecimal(centsToDecimal(advance.toCorrect), advance.waitingTip ?? ZERO),
    );
    return { applied: compareDecimal(applied, ZERO) < 0 ? ZERO : applied, tip: advance.netTip };
  }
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
      beforeRestore: workingOrders.beforeRestore,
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
  const { rows, advanced, returned } = await readPaymentRows(tx, [workingOrderId], true);
  const refunds = await refundsOfPayments(
    tx,
    rows.map((row) => row.id),
  );
  const shares = rows.some((row) => row.tip > 0) ? await readKeeps(tx, [workingOrderId]) : [];
  const advances = await advancesPaidBy(tx, [workingOrderId], advanced);
  const names = await billStaffNames(tx, [
    ...rows
      .map((row) => {
        const record = advances.payments.get(row.id)?.bookingRecord;
        return record ? record.operatorId : row.requestedBy;
      })
      .filter((id) => id !== null),
    ...refunds.map((row) => row.requestedBy).filter((id) => id !== null),
    ...refunds.flatMap((row) => [row.attestedBy, row.reviewedBy]).filter((id) => id !== null),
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
  const held = moneyOf(rows, refunds, advances.payments);
  const cards = await cardsOfPayments(tx, rows);
  const { meal, due, issued } = await readBillFigures(tx, workingOrderId, advances, total);
  const closed =
    order.status === "settled"
      ? (await closedMoneyCountedOnce(tx, [workingOrderId])).get(workingOrderId)
      : undefined;
  const excesses = advanced.size ? await advanceExcessesOnce(tx, workingOrderId, closed?.most) : [];
  const inAdvances = heldInAdvances(excesses);
  const inAdvance = centsToDecimal(inAdvances);
  // The total follows the receipts, so a refund whose correction is still to be filed leaves it.
  const inReceipts = excesses.reduce((sum, { declared }) => sum + declared, 0);
  const current = held.filter(({ row }) => !returned.has(row.id));
  const reopened =
    order.status === "open" &&
    issued !== undefined &&
    (await isReopenedIn(tx, null, workingOrderId))
      ? await reopenedMoneyAt(tx, workingOrderId, due)
      : undefined;
  const totalAtPay =
    reopened?.returnedAdjustment === undefined
      ? issued
        ? subtractDecimal(meal, centsToDecimal(inReceipts))
        : meal
      : addDecimal(meal, centsToDecimal(reopened.returnedAdjustment));
  const funds = fundsOf(workingOrderId, totalAtPay, current);
  const alreadyRefunded = reopened && money(centsToDecimal(reopened.handedBack));
  const owed = (closed ?? reopened)?.owed;
  const received =
    owed === undefined ? funds.received : subtractDecimal(funds.total, centsToDecimal(owed));
  const outstanding = subtractDecimal(subtractDecimal(funds.total, received), funds.reserved);
  // Until the first dish, the booking pays for the next order. Finish table handles a departure.
  const booking = current.filter(({ row }) => row.method === "booking_advance");
  const waitingForFood =
    order.status === "open" &&
    !issued &&
    order.partyId !== null &&
    booking.length &&
    compareDecimal(funds.total, ZERO) === 0 &&
    !(await hasStoredLines(tx, workingOrderId))
      ? decimalToCents(fundsOf(workingOrderId, ZERO, booking).received)
      : 0;
  const liveExcess = Math.max(
    0,
    -decimalToCents(outstanding) - (issued ? 0 : inReceipts) - waitingForFood,
  );
  const undecided =
    rows.some((row) => row.held > 0) && (order.status === "settled" || order.status === "open")
      ? await undecidedPayments(
          tx,
          workingOrderId,
          order.status === "open" ? liveExcess : undefined,
          closed?.own,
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
  const advanceOf = (payment: PaymentMoney) => {
    const advance = advances.payments.get(payment.row.id);
    return advance === undefined
      ? undefined
      : {
          ...payment,
          ...advance,
          takenOffBy: takenOff.get(advance.saleId),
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
      : await readWaitingBookingPayments(
          tx,
          waiting.seats,
          order.partyId,
          waiting.now,
          workingOrderId,
        );
  const uncounted = await uncountedCash(tx, rows);
  const payers = await bookingPayers(
    tx,
    rows.flatMap(({ id, method }) =>
      method === "booking_advance" ? [advances.payments.get(id)!.saleId] : [],
    ),
    waiting?.customers,
  );
  const destinations = await refundDestinations(
    tx,
    workingOrderId,
    current,
    cards,
    refunds,
    advanced,
    advances.payments,
    order.status === "abandoned" ? 0 : mealExtra,
    undecided,
    reopened !== undefined,
    issued === undefined && (order.status === "open" || order.status === "placed"),
    excesses,
  );
  const tipsUsed = rows.filter(isTipUsed).map((row) => ({
    id: row.submissionId,
    at: row.receivedAt!,
    by: names.get(row.requestedBy!)!,
    amount: centsToDecimal(row.tendered!),
  }));
  const bill: BillBalance = {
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
    overpaid: addDecimal(overpaid, inAdvance),
    ...(inAdvances && {
      overpaidInAdvances: inAdvance,
      keepAsTip: addDecimal(overpaid, centsToDecimal(heldInAdvances(advancesForTip(excesses)))),
    }),
    ...(waitingForFood > 0 && liveExcess > 0 && { keepAsTip: ZERO }),
    tips: money(sumDecimals(tipsHeld(current))),
    ...(dashboard && isUnansweredCopy(order) && { unansweredCopy: true as const }),
    ...(dashboard && { billNumber: order.billNumber, billName: order.billName }),
    ...(showTimeZone && clock && { timeZone: clock.timeZone }),
    ...(keeps.size && { keeps: [...keeps.values()] }),
    ...(tipsUsed.length > 0 && { tipsUsed }),
    payments: held.map((payment) =>
      toView(
        payment.row,
        refunds,
        cards.get(payment.row.id),
        advanceOf(payment),
        earlierDay && payment.row.receivedAt !== null && earlierDay(payment.row.receivedAt),
        {
          tx,
          names,
          kept: kept.get(payment.row.id) ?? 0,
          tendered: tendered.has(payment.row.id),
          overpaid:
            waitingForFood && payment.row.method === "booking_advance"
              ? ZERO
              : undecided.length
                ? centsToDecimal(
                    mealExtra +
                      (undecided.find(({ row }) => row.id === payment.row.id)?.cents ?? 0),
                  )
                : overpaid,
          now,
          uncounted: uncounted.has(payment.row.id),
          payer: payers.get(advances.payments.get(payment.row.id)?.saleId ?? ""),
        },
      ),
    ),
    ...(bookingPaymentsWaiting === undefined ? {} : { bookingPaymentsWaiting }),
  };
  if (
    order.status === "settled" ||
    (!dashboard && (order.status === "open" || order.status === "placed"))
  ) {
    const tips = usableTips(bill.payments, returned);
    const usable = money(sumDecimals(tips.map(usableTip)));
    const tipToUse = compareDecimal(usable, bill.outstanding) < 0 ? usable : bill.outstanding;
    if (compareDecimal(tipToUse, ZERO) > 0 && !(await tipUseRefusal(tx, bill, tips))) {
      bill.tipToUse = tipToUse;
      if (!dashboard) bill.tipAvailable = usable;
    }
  }
  return bill;
}

/** What the bill's own payments hold over its total. */
export function ownOverpaid(balance: Pick<BillBalance, "overpaid" | "overpaidInAdvances">) {
  return subtractDecimal(balance.overpaid, balance.overpaidInAdvances ?? ZERO);
}

/** What Refund can give back of the bill's extra. Once its advances hold some, that is what the box
 * offers in cash: it can offer less than all of it. */
export function refundableOverpaid(balance: BillBalance): Decimal {
  const offer = balance.overpaidInAdvances && balance.refundDestinations?.overpaid[0];
  return offer ? offer.maximum : ownOverpaid(balance);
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
