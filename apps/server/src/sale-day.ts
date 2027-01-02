import { eq, inArray, max, sql } from "drizzle-orm";
import { bookingsOnBillAt, readPaymentRows, type PaymentRow } from "./bill-payment-rows.js";
import { refundsOfPayments } from "./closed-bill-money.js";
import {
  issueClockIn,
  readIssueZone,
  type FiscalBackend,
  type IssueScope,
  type TrustedClock,
} from "@waitron/fiscal";
import { isTipUsed, workingOrderLines, type Transaction } from "@waitron/db";
import type { GrossLines } from "@waitron/menu";
import { payments } from "@waitron/payments";
import { civilDateOf } from "@waitron/reporting";
import { closeOfDayEnd } from "./close-of-day.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import { issueMoment, type IssueAdvances, type IssueMoment } from "./issue-moment.js";

/** The card row's columns {@link cardSaleMoment} reads. */
export interface CardTiming {
  providerCheckoutStartedAt: string | null;
  resolutionOutcome: string | null;
  createdAt: string;
  settledAt: string | null;
}

/** The selection that reads a card row's {@link CardTiming}. */
export const CARD_TIMING_COLUMNS = {
  providerCheckoutStartedAt: payments.providerCheckoutStartedAt,
  resolutionOutcome: payments.resolutionOutcome,
  createdAt: payments.createdAt,
  settledAt: payments.settledAt,
};

/**
 * The moment a card payment dates its sale by, or null for one that never settled: a live answer's
 * `settled_at`; for a card a check found after its live answer was missed, which settles the row
 * when the check asked, SumUp's start of the checkout as its check stored it, or, for a row
 * recording a resolution, when the row was written.
 */
export function cardSaleMoment(card: CardTiming): string | null {
  if (card.providerCheckoutStartedAt !== null) return card.providerCheckoutStartedAt;
  if (card.settledAt === null) return null;
  return card.resolutionOutcome === null ? card.settledAt : card.createdAt;
}

/** The `received_at` of a card payment taken at `movedAt` and completed at `now`: then, or `now` when
 * that business day is over, so that confirming it leaves a finished day's report as written. */
export async function reportedAt(tx: Transaction, movedAt: Date, now: Date): Promise<string> {
  const moved = movedAt.toISOString();
  return (await receivedOnEarlierDay(tx, moved, now)) ? now.toISOString() : moved;
}

/**
 * Prepare the issue clock and {@link issueMoment} order `orderId`'s invoice: every till path that
 * files an order's invoice issues it here. `mealEndedAt` is when the meal ended, for an invoice
 * issued after that. A table bill the close of day counts as due, or a Counter order whose
 * overpayment it set aside, issued after its business day ended, is dated no later than that day's
 * end ({@link closeOfDayEnd}).
 */
export async function issueOrderMoment(
  tx: Transaction,
  scope: IssueScope,
  issuer: { clock: TrustedClock; backend: Pick<FiscalBackend, "assertRecordableAt"> },
  orderId: string,
  gross: GrossLines,
  mealEndedAt?: string,
  advances?: IssueAdvances,
): Promise<IssueMoment> {
  const zone = await readIssueZone(tx, scope);
  const issueClock = issueClockIn(zone, issuer.clock);
  const ended = earlier(mealEndedAt, await closeOfDayEnd(tx, orderId, issueClock.now().instant));
  // The zone's offset at the instant itself: across a change of clocks the issue's offset would
  // name the wrong day.
  const mealDay = ended === undefined ? undefined : civilDateOf(new Date(ended), zone);
  return issueMoment(issueClock, gross, issuer.backend, mealDay, advances);
}

/** The earlier of two instants, either of which may be missing. */
export function earlier(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Date.parse(b) < Date.parse(a) ? b : a;
}

/** The latest moment among `received` that dates a payment: for a booking's, when it came to its
 * bill; otherwise a card's {@link cardSaleMoment}, and
 * a cash payment's, or a card's with no settled card row, when its own row was written; that of the
 * payment its tip came from for one made with a tip, which took no money; undefined for none, which
 * files the issue date alone. The caller passes only payments that still hold
 * money: one given back in full paid for nothing, so its later acceptance would move the sale off
 * the day it happened. */
export async function latestAcceptance(
  tx: Transaction,
  received: readonly PaymentRow[],
): Promise<string | undefined> {
  const fromTips = received.filter(isTipUsed);
  if (fromTips.length > 0) {
    const taken = received.filter((row) => !isTipUsed(row));
    return latestAcceptance(tx, [...taken, ...(await tipSources(tx, fromTips))]);
  }
  const cards = await tx
    .select({
      billPaymentId: payments.billPaymentId,
      ...CARD_TIMING_COLUMNS,
    })
    .from(payments)
    .where(
      inArray(
        payments.billPaymentId,
        received.map((row) => row.id),
      ),
    );
  const booked = await bookingsOnBillAt(tx, received);
  return received
    .map((row) => {
      const card = cards.find((candidate) => candidate.billPaymentId === row.id);
      const cameAt = booked.get(row.id) ?? (card === undefined ? null : cardSaleMoment(card));
      return cameAt ?? row.createdAt;
    })
    .reduce<string | undefined>(
      (latest, at) => (latest === undefined || at > latest ? at : latest),
      undefined,
    );
}

/** When the meal of a bill paid with a booking payment ended: when the last of `received` was taken,
 * or the last dish still on the bill was sent, if later. Undefined, which files the issue date alone,
 * for no payment or a dish not sent. */
export async function bookedMealEnd(
  tx: Transaction,
  orderId: string,
  received: readonly PaymentRow[],
): Promise<string | undefined> {
  const paidAt = await latestAcceptance(tx, received);
  const [dishes] = await tx
    .select({
      sentAt: max(workingOrderLines.sentAt),
      unsent: sql<number>`count(*) - count(${workingOrderLines.sentAt})`,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId));
  if (paidAt === undefined || dishes!.unsent > 0) return undefined;
  return dishes!.sentAt !== null && dishes!.sentAt > paidAt ? dishes!.sentAt : paidAt;
}

/** The payments of the same bill whose tips paid for `fromTips`. */
async function tipSources(tx: Transaction, fromTips: readonly PaymentRow[]): Promise<PaymentRow[]> {
  const prints = new Set(fromTips.map((row) => row.fingerprint));
  const bills = fromTips.map((row) => row.workingOrderId);
  const { rows } = await readPaymentRows(tx, bills, true);
  const refunds = await refundsOfPayments(
    tx,
    rows.map((row) => row.id),
  );
  const used = refunds.filter((refund) => prints.has(refund.fingerprint));
  return rows.filter((row) => used.some((refund) => refund.paymentId === row.id));
}
