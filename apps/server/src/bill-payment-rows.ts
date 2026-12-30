import { bookings } from "@waitron/bookings";
import type { BillPaymentAsk } from "./bill-payment-types.js";
import type { InvoiceChoiceColumns } from "./working-order-invoice.js";
import type { SettleSaleTender } from "@waitron/core";
import {
  workingOrders,
  billPayments,
  refunds as refundRows,
  type Transaction,
  billAdvances,
} from "@waitron/db";
import { findPaymentsByBillPayments, associatePaymentWithSale } from "@waitron/payments";
import {
  type Decimal,
  decimalToCents,
  decimal,
  centsToDecimal,
  sumDecimals,
  compareDecimal,
  AppError,
  subtractDecimal,
  addDecimal,
} from "@waitron/shared";
import { eq, inArray, sql, and, type SQL } from "drizzle-orm";
import {
  type AdvancePaymentMoney,
  type BillAdvances,
  readBillAdvances,
  refuseWhileAdvanceCorrectionOpen,
} from "./bill-advances.js";
import { type BillFunds, money, ZERO } from "./bill-allocation.js";
import {
  type RefundMoney,
  netOfRefunds,
  completedRefundsOf,
  owedOf,
} from "./bill-payment-money.js";
import type { IssuedSale } from "./sale-due.js";
import { refuseDiscountsNotHolding, returnedOrKept } from "./bill-discounts-crystallise.js";
import type { BillDiscounts } from "./bill-discounts-read.js";
import { storedOrderFigures } from "./stored-order-lines.js";
import { readOutstandingSaleForOrder } from "./till-sale.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import "./errors.js";

export type PaymentRow = typeof billPayments.$inferSelect;
export type RefundRow = typeof refundRows.$inferSelect;

export async function storeBillPayment(
  tx: Transaction,
  req: BillPaymentAsk & { submissionId: string; ownReceipt?: boolean },
  allocation: { applied: Decimal; tip: Decimal },
  fields: Pick<
    typeof billPayments.$inferInsert,
    | "workingOrderId"
    | "fingerprint"
    | "requestedBy"
    | "waiterFloatId"
    | "source"
    | "deviceId"
    | "createdAt"
  > & { state: "received" | "pending"; receivedAt: string | null } & Partial<InvoiceChoiceColumns>,
): Promise<PaymentRow> {
  const [payment] = await tx
    .insert(billPayments)
    .values({
      ...fields,
      submissionId: req.submissionId,
      kind: req.kind,
      shareOf: req.kind === "share" ? req.shareOf! : null,
      method: req.method,
      applied: decimalToCents(allocation.applied),
      tip: decimalToCents(allocation.tip),
      tendered: req.method === "cash" ? decimalToCents(decimal(req.tendered!)) : null,
      ownReceipt: req.ownReceipt === true,
    })
    .returning();
  return payment!;
}

export function isBookingPayment(tx: Transaction, paymentId: string): boolean {
  return !!tx.get(sql`select 1 from bill_payments p
    join working_orders o on o.id = p.working_order_id
    where p.id = ${paymentId} and o.advance_booking_id is not null`);
}

export function canChooseReaderPayment(
  payment: PaymentRow,
  card: { state: string; provider: string; readerDispatchedAt: string | null } | undefined,
  now: Date | null,
): boolean {
  if (
    payment.state !== "pending" ||
    payment.readerChoice !== null ||
    card?.state !== "attempting" ||
    !card.readerDispatchedAt ||
    !now
  )
    return false;
  const elapsed = now.getTime() - Date.parse(card.readerDispatchedAt);
  return (
    (card.provider === "stripe" && elapsed >= 60_000) ||
    (card.provider === "sumup" && elapsed >= 120_000)
  );
}

export interface PaymentMoney {
  row: PaymentRow;
  netApplied: Decimal;
  netTip: Decimal;
  ofAdvance: boolean;
}
/** Each payment with what its completed refunds leave of it; `refunds` may hold refunds of other
 * payments, and in other states. A payment that paid an advance (`advances`) holds what is left of
 * the advance, and its tip less the tips given back from its tender, so an advance given back
 * through Correct invoice stops holding money. Any other payment's tip is also less the tips of
 * the completed refunds `refunds` lists under it by `paymentId` from the tender it became. */
export function moneyOf(
  rows: readonly PaymentRow[],
  refunds: readonly (RefundMoney & { paymentId?: string })[],
  advances: ReadonlyMap<string, AdvancePaymentMoney>,
): PaymentMoney[] {
  return rows.map((row) => {
    const net = netOfRefunds(row, refunds);
    const advance = advances.get(row.id);
    const tipBackFromTender =
      advance?.tipGivenBack ??
      refunds
        .filter(
          (refund) =>
            refund.paymentId === row.id &&
            refund.billPaymentId === null &&
            refund.state === "completed",
        )
        .reduce((sum, refund) => sum + refund.tipAmount, 0);
    return {
      row,
      netApplied: advance?.left ?? centsToDecimal(net.applied),
      netTip: centsToDecimal(net.tip - tipBackFromTender),
      ofAdvance: advance !== undefined,
    };
  });
}
/** Whether the old box put `payment` on the receipt it closed the bill with: its money is that
 * receipt's, never put on another. */
export const onOldReceipt = (payment: SQL) => sql`exists (select 1 from tenders old_tender
  join returned_sale_bills old on old.sale_id = old_tender.sale_id
  where old_tender.bill_payment_id = ${payment}.id)`;
// The reader still belongs to the booking bill. Only its reservation follows the guests.
export async function seatedReservations(tx: Transaction, ids: readonly string[]) {
  if (!tx.get(sql`select 1 from working_orders where advance_booking_id is not null limit 1`))
    return [];
  // Start with bookings so SQLite can look up payments by order instead of scanning them all.
  return tx
    .select({ row: billPayments, tabId: bookings.tabId })
    .from(bookings)
    .crossJoin(workingOrders)
    .crossJoin(billPayments)
    .where(
      and(
        eq(bookings.id, workingOrders.advanceBookingId),
        eq(billPayments.workingOrderId, workingOrders.id),
        eq(billPayments.state, "pending"),
        eq(bookings.status, "seated"),
        inArray(bookings.tabId, [...ids]),
      ),
    );
}

/** Keep payments on old receipts visible for retries, but their money belongs to that receipt. */
export async function readPaymentRows(
  tx: Transaction,
  workingOrderIds: readonly string[],
  includeReturned = false,
): Promise<{ rows: PaymentRow[]; advanced: Set<string>; returned: Set<string> }> {
  if (workingOrderIds.length === 0) return { rows: [], advanced: new Set(), returned: new Set() };
  const read = await tx
    .select({
      row: billPayments,
      advanceId: billAdvances.id,
      returned: onOldReceipt(sql`${billPayments}`),
    })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .where(inArray(billPayments.workingOrderId, [...workingOrderIds]))
    // Two payments can share a millisecond; a tie falls back to `rowid`, the order the rows were
    // written in.
    .orderBy(billPayments.createdAt, sql`${billPayments}.rowid`);
  const reservations = await seatedReservations(tx, workingOrderIds);
  const returned = new Set(
    read.flatMap(({ row, returned }) => (returned && row.state === "received" ? [row.id] : [])),
  );
  const rows = read.flatMap(({ row }) => (includeReturned || !returned.has(row.id) ? [row] : []));
  for (const { row, tabId } of reservations) rows.push({ ...row, workingOrderId: tabId! });
  if (reservations.length) rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    rows,
    returned,
    advanced: new Set(read.flatMap(({ row, advanceId }) => (advanceId === null ? [] : [row.id]))),
  };
}
/** The bills' {@link BillAdvances}, read only when one of their payments paid an advance: each
 * advance is linked to the payment that paid it, and a bill's advances are those whose payment is
 * on it, so a bill none of whose payments paid one has none. */
export async function advancesPaidBy(
  tx: Transaction,
  workingOrderIds: readonly string[],
  advanced: ReadonlySet<string>,
): Promise<BillAdvances> {
  return advanced.size === 0 ? noAdvances() : readBillAdvances(tx, workingOrderIds);
}
function noAdvances(): BillAdvances {
  return { credits: new Map(), payments: new Map() };
}
/** Each payment of some bills, with what its completed refunds leave of it, and the bills'
 * advances. */
export interface HeldMoney {
  held: PaymentMoney[];
  advances: BillAdvances;
}
/** The {@link HeldMoney} of bills holding no payment. */
export function noHeldMoney(): HeldMoney {
  return { held: [], advances: noAdvances() };
}
/** {@link HeldMoney} of these bills; `advances` are theirs when the caller has read them. */
export async function readHeld(
  tx: Transaction,
  workingOrderIds: readonly string[],
  advances?: BillAdvances,
): Promise<HeldMoney> {
  const { rows, advanced, returned } = await readPaymentRows(tx, workingOrderIds, true);
  if (rows.length === 0) return { held: [], advances: advances ?? noAdvances() };
  const read = advances ?? (await advancesPaidBy(tx, workingOrderIds, advanced));
  const held = moneyOf(rows, await completedRefundsOf(tx, rows), read.payments);
  for (const payment of held) {
    if (returned.has(payment.row.id)) payment.netApplied = payment.netTip = ZERO;
  }
  return { held, advances: read };
}
/** {@link readHeld}'s money for one payment already read, which paid no advance. */
export async function readOnePaymentMoney(tx: Transaction, row: PaymentRow): Promise<PaymentMoney> {
  return moneyOf([row], await completedRefundsOf(tx, [row]), new Map())[0]!;
}
// A reader payment can arrive after its row was written. Compare the highest rowid
// at receipt in that case, and the payment's own rowid for immediate payments.
export async function receivedBefore(
  tx: Transaction,
  payment: PaymentRow,
): Promise<(row: PaymentRow) => boolean> {
  const rows = await tx
    .select({ id: billPayments.id, written: sql<number>`${billPayments}.rowid` })
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, payment.workingOrderId));
  const written = new Map(rows.map(({ id, written }) => [id, written]));
  const own = written.get(payment.id)!;
  return (row) => row.state === "received" && (row.receivedAfterRow ?? written.get(row.id)!) < own;
}

/** The bill's payments, oldest first, the refunds that name them (not those given back through a
 * tender: `refundsOfPayments`), oldest first, and those of them that paid an advance. */
export async function readPaymentsAndRefunds(
  tx: Transaction,
  workingOrderId: string,
): Promise<{ rows: PaymentRow[]; refunds: RefundRow[]; advanced: Set<string> }> {
  const { rows, advanced } = await readPaymentRows(tx, [workingOrderId]);
  const refunds =
    rows.length === 0
      ? []
      : await tx
          .select()
          .from(refundRows)
          .where(
            inArray(
              refundRows.billPaymentId,
              rows.map((row) => row.id),
            ),
          )
          // Two refunds can share a millisecond; a tie falls back to `rowid`, the order the rows
          // were written in.
          .orderBy(refundRows.createdAt, sql`${refundRows}.rowid`);
  return { rows, refunds, advanced };
}
/** A pending payment, one being replaced by another left out. */
export const isReserved = ({ row }: PaymentMoney) =>
  row.state === "pending" && row.readerChoice !== "replace";
// A booking reserves what staff can collect, but only money already received can be returned.
export function billOutstanding(
  tx: Transaction,
  outstanding: Decimal,
  payments: readonly PaymentMoney[],
) {
  if (compareDecimal(outstanding, ZERO) >= 0) return outstanding;
  const waiting = payments.filter((p) => isReserved(p) && isBookingPayment(tx, p.row.id));
  const booked = waiting.reduce((sum, { row }) => sum + row.applied, 0);
  return centsToDecimal(Math.min(0, decimalToCents(outstanding) + booked));
}
export function fundsOf(
  workingOrderId: string,
  total: Decimal,
  money: readonly PaymentMoney[],
): BillFunds {
  return {
    workingOrderId,
    total,
    received: sumDecimals(
      money
        // A refund of money the day close set aside leaves its payment below nothing. An advance two
        // boxes gave back stands below nothing itself, and its bill owes that too.
        .filter(
          ({ row, netApplied, ofAdvance }) =>
            row.state === "received" && (ofAdvance || compareDecimal(netApplied, ZERO) > 0),
        )
        .map((payment) => payment.netApplied),
    ),
    reserved: sumDecimals(money.filter(isReserved).map(({ row }) => centsToDecimal(row.applied))),
  };
}
/** Whether paying `applied` leaves the bill paid in full. */
export function paysOff(
  funds: { total: Decimal; received: Decimal; reserved: Decimal },
  applied: Decimal,
): boolean {
  return compareDecimal(sumDecimals([funds.received, funds.reserved, applied]), funds.total) === 0;
}
/** Whether paying `applied` leaves a bill with no invoice yet paid in full, so issues its invoice. */
export function coversBill(
  payable: { invoiced?: boolean },
  funds: { total: Decimal; received: Decimal; reserved: Decimal },
  applied: Decimal,
): boolean {
  return !payable.invoiced && paysOff(funds, applied);
}
/** The states in which a payment is held on its bill, one given back in full included. */
export const HOLDING_STATES: readonly PaymentRow["state"][] = ["pending", "received"];
/** One bill's {@link HeldMoney}, by how much it is paid over its total (undefined when it is
 * not), and its total (undefined when it holds no payment). */
export interface BillExcess extends HeldMoney {
  workingOrderId: string;
  excess: Decimal | undefined;
  total: Decimal | undefined;
}
/** The bill's {@link BillExcess}, read now. */
export async function readBillExcess(tx: Transaction, workingOrderId: string): Promise<BillExcess> {
  const { held, advances } = await readHeld(tx, [workingOrderId]);
  if (held.length === 0)
    return { workingOrderId, held, advances, excess: undefined, total: undefined };
  const total = await billPaymentTotal(tx, workingOrderId, advances);
  const { received, reserved } = fundsOf(workingOrderId, total, held);
  const outstanding = billOutstanding(
    tx,
    subtractDecimal(total, addDecimal(received, reserved)),
    held,
  );
  return {
    workingOrderId,
    held,
    advances,
    excess: compareDecimal(outstanding, ZERO) < 0 ? subtractDecimal(ZERO, outstanding) : undefined,
    total,
  };
}
export async function refuseUncoveredPayment(tx: Transaction, workingOrderId: string) {
  const { excess, held } = await readBillExcess(tx, workingOrderId);
  if (excess !== undefined && held.some(({ row }) => row.state === "pending"))
    throw new AppError("order.payment_in_flight", { workingOrderId });
}
/** The tips the received payments still hold, one for each payment. */
export function tipsHeld(held: readonly PaymentMoney[]): Decimal[] {
  return held.filter(({ row }) => row.state === "received").map(({ netTip }) => netTip);
}
/** The received payments still holding money that a bill's invoice is settled with, the payments
 * that paid an advance aside: an advance's money is on its own ticket. */
export function settlingPayments({ held, advances }: HeldMoney): PaymentMoney[] {
  return held.filter(
    (payment) => !advances.payments.has(payment.row.id) && receivedHoldsMoney(payment),
  );
}

export function heldBookingPayments(payments: PaymentMoney[]): PaymentMoney[] {
  return payments.filter(
    (payment) => payment.row.method === "booking_advance" && receivedHoldsMoney(payment),
  );
}

/** The tenders a bill's invoice is settled with from its part payments ({@link settlingPayments}),
 * first reported first, each with its tip. */
export function partPaymentTenders(paid: HeldMoney): SettleSaleTender[] {
  return settlingPayments(paid)
    .sort((a, b) => a.row.receivedAt!.localeCompare(b.row.receivedAt!))
    .map(({ row, netApplied, netTip }) => ({
      method: row.method,
      amount: money(addDecimal(netApplied, netTip)),
      tipAmount: money(netTip),
      cashTendered: row.tendered === null ? null : centsToDecimal(row.tendered),
      settledAt: new Date(row.receivedAt!),
      billPaymentId: row.id,
    }));
}

export function receivedHoldsMoney({ row, netApplied, netTip }: PaymentMoney): boolean {
  return row.state === "received" && compareDecimal(addDecimal(netApplied, netTip), ZERO) > 0;
}
/** A pending payment, or a received one with applied money or a tip it has not given back. */
function holdsMoney(payments: readonly PaymentMoney[]): boolean {
  return payments.some((payment) => payment.row.state === "pending" || receivedHoldsMoney(payment));
}
/** Refuse `bill.payments_received` for the first of these bills that holds money (design §4.5). */
export async function refuseBillHoldingMoney(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<void> {
  const holding = await billsHoldingMoney(tx, workingOrderIds);
  const workingOrderId = workingOrderIds.find((id) => holding.has(id));
  if (workingOrderId !== undefined) {
    throw new AppError("bill.payments_received", { workingOrderId });
  }
}
/** The money each received payment of an issued bill has kept, the payments of its advances
 * aside: an advance's money is on its own ticket, and the bill's amount due has it taken off.
 * The {@link HeldMoney} given may hold other bills' payments too; only `workingOrderId`'s count. */
function keptByIssuedBill({ held, advances }: HeldMoney, workingOrderId: string): Decimal[] {
  return held
    .filter(({ row }) => row.workingOrderId === workingOrderId && row.state === "received")
    .flatMap(({ row, netApplied }) => {
      const advance = advances.payments.get(row.id);
      if (!advance) return [netApplied];
      return advance.lateRefund ? [subtractDecimal(ZERO, advance.lateRefund)] : [];
    });
}
/** What an issued bill's own payments have kept so far ({@link keptByIssuedBill}), tips aside. */
export async function paidOnIssuedBill(tx: Transaction, workingOrderId: string): Promise<Decimal> {
  return sumDecimals([
    ZERO,
    ...keptByIssuedBill(await readHeld(tx, [workingOrderId]), workingOrderId),
  ]);
}
/** What an issued bill still owes: its amount due less the money its payments have kept. */
export async function stillOwedOnIssuedBill(
  tx: Transaction,
  workingOrderId: string,
  amountDue: Decimal,
): Promise<Decimal> {
  return stillOwedOf(await readHeld(tx, [workingOrderId]), workingOrderId, amountDue);
}
/** {@link stillOwedOnIssuedBill} from the bills' money already read ({@link readPaymentsByBill}'s
 * `money`), so a read of many bills reads their payments once. */
export function stillOwedOf(money: HeldMoney, workingOrderId: string, amountDue: Decimal): Decimal {
  return owedOf(amountDue, keptByIssuedBill(money, workingOrderId));
}
/** Those of these bills that hold money: a pending payment, or received money not given back. */
export async function billsHoldingMoney(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<Set<string>> {
  const { held } = await readHeld(tx, workingOrderIds);
  return new Set(
    workingOrderIds.filter((workingOrderId) =>
      holdsMoney(held.filter(({ row }) => row.workingOrderId === workingOrderId)),
    ),
  );
}
/**
 * Refuse `bill.payments_received` when the bill holds any pending or received payment, even one
 * given back in full (design §7): the single-payment routes and placing invoice the whole total as
 * one tender and link no bill payment's card to the sale (§2.5).
 */
export async function refuseBillWithPayments(
  tx: Transaction,
  workingOrderId: string,
): Promise<void> {
  if (await holdsPayment(tx, workingOrderId)) {
    throw new AppError("bill.payments_received", { workingOrderId });
  }
}
/** Whether the bill holds a pending or received payment, one given back in full included. */
export async function holdsPayment(tx: Transaction, workingOrderId: string): Promise<boolean> {
  const [held] = await tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .where(
      and(
        eq(billPayments.workingOrderId, workingOrderId),
        inArray(billPayments.state, [...HOLDING_STATES]),
      ),
    )
    .limit(1);
  return held !== undefined || (await seatedReservations(tx, [workingOrderId])).length > 0;
}
/**
 * For these bills: the net applied money each has received (`received`, for those that have
 * received any), what its waiting cards hold as {@link fundsOf} counts it (`reserved`, for those
 * with one waiting), the bills holding a payment as {@link holdsPayment} reads it, those holding
 * money as {@link billsHoldingMoney} reads it, and their payments' {@link HeldMoney} (`money`).
 */
export async function readPaymentsByBill(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<{
  received: Map<string, Decimal>;
  reserved: Map<string, Decimal>;
  holding: Set<string>;
  holdingMoney: Set<string>;
  money: HeldMoney;
}> {
  const received = new Map<string, Decimal>();
  const reserved = new Map<string, Decimal>();
  const holding = new Set<string>();
  const holdingMoney = new Set<string>();
  const money = await readHeld(tx, workingOrderIds);
  for (const payment of money.held) {
    const { state, workingOrderId: bill } = payment.row;
    if (HOLDING_STATES.includes(state)) holding.add(bill);
    if (holdsMoney([payment])) holdingMoney.add(bill);
    if (state === "received") {
      const waiting = money.advances.payments.get(payment.row.id)?.waitingTip ?? ZERO;
      received.set(
        bill,
        addDecimal(received.get(bill) ?? ZERO, subtractDecimal(payment.netApplied, waiting)),
      );
    }
    if (isReserved(payment))
      reserved.set(
        bill,
        addDecimal(reserved.get(bill) ?? ZERO, centsToDecimal(payment.row.applied)),
      );
  }
  return { received, reserved, holding, holdingMoney, money };
}
/**
 * Point the provider row of each of these received card bill payments at the sale, a payment
 * given back in full included (design §2.5). A card that paid an advance (`advancePayments`) stays
 * linked to its advance.
 */
export async function linkCardBillPayments(
  tx: Transaction,
  received: readonly PaymentRow[],
  saleId: string,
  advancePayments: ReadonlySet<string>,
): Promise<void> {
  const provided = await findPaymentsByBillPayments(
    tx,
    received
      .filter((row) => row.method === "card" && !advancePayments.has(row.id))
      .map((row) => row.id),
  );
  for (const row of received) {
    const card = provided.get(row.id);
    // An invoice issued before the bill was paid in full linked its cards then.
    if (card !== undefined && card.saleId !== saleId) {
      await associatePaymentWithSale(tx, {
        provider: card.provider,
        paymentRef: card.paymentRef,
        saleId,
      });
    }
  }
}
/** Link the bill's received card payments to the invoice issued without them (design §2.5). */
export async function linkBillCardPaymentsToSale(
  tx: Transaction,
  workingOrderId: string,
  saleId: string,
): Promise<void> {
  const { rows, advanced } = await readPaymentRows(tx, [workingOrderId]);
  await linkCardBillPayments(
    tx,
    rows.filter((row) => row.state === "received"),
    saleId,
    advanced,
  );
}
/** The bill's {@link BillFigures} `meal`. */
export async function billPaymentTotal(
  tx: Transaction,
  id: string,
  advances: BillAdvances,
  pricedMeal?: Decimal,
): Promise<Decimal> {
  return (await readBillFigures(tx, id, advances, pricedMeal)).meal;
}
/** What a bill's money is measured against. */
export interface BillFigures {
  /** The sale the bill has already issued, if any. */
  issued: IssuedSale | undefined;
  /**
   * What the bill's payments, those that paid an advance included, add up to once it is paid: its
   * priced total before its invoice or while it is reopened, and otherwise the invoice's amount due
   * with the advances it took off added back.
   */
  meal: Decimal;
  /** What the bill's own invoice is settled at: the meal less its advances. */
  due: Decimal;
  /** The bill's advances. */
  advances: BillAdvances;
  /** The held discounts `meal` took off, read with it; absent when `meal` is an issued sale's,
   * a lineless order's, or the `pricedMeal` handed to {@link readBillFigures}. */
  discounts?: BillDiscounts;
}
/** The bill's {@link BillFigures}; `advances` are the bill's, and `pricedMeal` its priced total
 * when the caller has priced its current lines in this transaction already. */
export async function readBillFigures(
  tx: Transaction,
  id: string,
  advances: BillAdvances,
  pricedMeal?: Decimal,
): Promise<BillFigures> {
  const issued = await readOutstandingSaleForOrder(tx, id);
  const reopened = issued !== undefined && (await isReopenedIn(tx, null, id));
  if (issued !== undefined && !reopened) {
    const meal = addDecimal(issued.amountDue, advancesTakenOff(advances, id));
    return { issued, meal, due: issued.amountDue, advances };
  }
  const issuedOf = reopened ? { issued } : {};
  if (pricedMeal !== undefined)
    return { ...unissuedFigures(id, advances, pricedMeal), ...issuedOf };
  const { total: meal, discounts } = await storedOrderFigures(tx, id);
  return {
    ...unissuedFigures(id, advances, meal),
    ...issuedOf,
    ...(discounts === undefined ? {} : { discounts }),
  };
}
/** The {@link BillFigures} of bill `id` priced from its lines, `meal` its priced total and
 * `advances` the bill's. */
function unissuedFigures(id: string, advances: BillAdvances, meal: Decimal): BillFigures {
  const due = subtractDecimal(meal, advancesTakenOff(advances, id));
  return { issued: undefined, meal, due, advances };
}
/** What bill `id`'s advances take off its invoice; `advances` are the bill's. */
export function advancesTakenOff(advances: BillAdvances, id: string): Decimal {
  return sumDecimals((advances.credits.get(id) ?? []).map((credit) => credit.gross));
}
/**
 * When the bill's money already covers it, refuses as a payment that covers it is refused:
 * `advance.correction_open` when one of its advances has an open correction, and
 * `adjustment.no_longer_applies` when a discount held on it no longer holds. For a bill whose
 * invoice is held while a card for another bill is collected, before that card is asked.
 */
export async function refuseCoveredWhileInvoiceRefused(
  tx: Transaction,
  workingOrderId: string,
): Promise<void> {
  const { held, advances } = await readHeld(tx, [workingOrderId]);
  const figures = await readBillFigures(tx, workingOrderId, advances);
  const funds = fundsOf(workingOrderId, figures.meal, held);
  if (compareDecimal(addDecimal(funds.received, funds.reserved), funds.total) < 0) return;
  if (advances.credits.has(workingOrderId))
    await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
  await refuseDiscountsNotHolding(tx, workingOrderId, figures.discounts);
}

export async function heldBillPayments(tx: Transaction, workingOrderId: string) {
  const { rows, advanced } = await readPaymentRows(tx, [workingOrderId]);
  // Rows come in creation order (createdAt, then rowid), so of two received in the same
  // millisecond the later-created one wins.
  const completing = rows
    .filter((row) => row.state === "received" && !advanced.has(row.id))
    .reduce<PaymentRow | undefined>(
      (latest, row) =>
        latest === undefined || row.receivedAt! >= latest.receivedAt! ? row : latest,
      undefined,
    );
  const since = completing?.receivedAt ?? "";
  const bookingLast = rows.some(
    (row) =>
      row.method === "booking_advance" && row.state === "received" && row.receivedAt! >= since,
  );
  return {
    completing,
    waitsForClose: () => bookingLast || returnedOrKept(tx, workingOrderId, since),
  };
}
