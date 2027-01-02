import { and, eq, inArray, isNotNull, isNull, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  receivedBeforeTip,
  billAdvances,
  billKeptTips,
  billPayments,
  billReopenings,
  invoiceCorrectionRefunds,
  isTipUsed,
  refunds as refundRows,
  sales,
  standingDocumentId,
  tenders,
  tipUsedSql,
  type Transaction,
} from "@waitron/db";
import type { BillTenderLine } from "@waitron/orders-sales/receipt-sale-types.js";
import { payments } from "@waitron/payments";
import {
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { cashChange, money, ZERO } from "./bill-allocation.js";
import { completedRefundsOf, netOfRefunds, owedOf } from "./bill-payment-money.js";
import { cardOf, type StoredCard } from "./card-details.js";
import { outsideCardDetails } from "./outside-card.js";
import { readIssuedSales } from "./sale-due.js";
import { closedBillMoney, refundsOfPayments, usedByPayment } from "./closed-bill-money.js";
import { paidNoAdvance } from "./bill-advances.js";

export type { BillTenderLine, BillTenderRefund } from "@waitron/orders-sales/receipt-sale-types.js";

const capturedCards = alias(payments, "captured_card");

const BILL_TENDER_COLUMNS = {
  billPaymentId: billPayments.id,
  workingOrderId: billPayments.workingOrderId,
  fingerprint: billPayments.fingerprint,
  method: billPayments.method,
  applied: billPayments.applied,
  held: billPayments.held,
  paymentTip: billPayments.tip,
  tendered: billPayments.tendered,
  reference: payments.externalRef,
  externalProvider: payments.externalProvider,
  externalMachine: payments.externalMachine,
  scheme: capturedCards.cardScheme,
  last4: capturedCards.cardLast4,
  entryMode: capturedCards.cardEntryMode,
  authCode: capturedCards.cardAuthCode,
};

const MANUAL_CARD_JOIN = and(
  eq(payments.billPaymentId, billPayments.id),
  eq(payments.provider, "manual"),
);

const CAPTURED_CARD_JOIN = and(
  eq(capturedCards.billPaymentId, billPayments.id),
  isNotNull(capturedCards.settledAt),
);

interface BillTenderRow extends StoredCard {
  billPaymentId: string;
  workingOrderId: string;
  fingerprint: string;
  method: string;
  amount: number;
  tip: number;
  applied: number;
  held: number;
  tenderId?: string;
  paymentTip: number;
  tendered: number | null;
  reference: string | null;
  externalProvider: "connected_account" | "other" | null;
  externalMachine: string | null;
}

type GivenRefund = Pick<
  Awaited<ReturnType<typeof completedRefundsOf>>[number],
  "method" | "appliedAmount" | "tipAmount" | "keptTipAmount" | "fingerprint"
>;

/** A payment's row, its amount and tip less its refunds, and those refunds. */
interface HeldPayment {
  row: BillTenderRow;
  given: GivenRefund[];
  explains?: boolean;
}

/** A completed refund after settlement, in cents. */
export interface TenderRefund extends GivenRefund {
  refundId?: string;
  tenderId: string | null;
}

function billTenderLineOf(row: BillTenderRow, refunds: readonly GivenRefund[]): BillTenderLine {
  const amount = centsToDecimal(row.amount);
  const tip = centsToDecimal(row.tip);
  const given = refunds
    .filter((refund) => !isTipUsed(refund))
    .map((refund) => ({
      method: refund.method,
      amount: centsToDecimal(refund.appliedAmount),
      tip: centsToDecimal(refund.tipAmount),
    }));
  if (row.method === "cash") {
    return {
      method: "cash",
      amount,
      tip,
      tendered: centsToDecimal(row.tendered!),
      change: cashChange(row.tendered!, receivedBeforeTip(row), row.paymentTip),
      refunds: given,
    };
  }
  return {
    method: "card",
    amount,
    tip,
    reference: row.reference ?? null,
    ...outsideCardDetails(row),
    ...cardOf(row),
    refunds: given,
  };
}

/** An ordinary refund, which no correction names. A late refund is never one: a copy
 * of this receipt does not show it. */
const outsideCorrection = (tx: Transaction) =>
  and(
    isNull(refundRows.lateRefundOf),
    notExists(
      tx
        .select({ id: invoiceCorrectionRefunds.tenderRefundId })
        .from(invoiceCorrectionRefunds)
        .where(eq(invoiceCorrectionRefunds.tenderRefundId, refundRows.id)),
    ),
  );

/** The lines of `held`, and of the bill's other payments where a tip was used, that hold money. A
 * payment from a separate receipt's tip has its own line. Other tips stay on the original payments,
 * with any refund on the first of those, whose amount can then go below zero. */
async function linesOf(tx: Transaction, held: readonly HeldPayment[]): Promise<BillTenderLine[]> {
  const rows = [...held];
  const ownTips: BillTenderLine[] = [];
  const bills = held
    .filter(({ row, given }) => [row, ...given].some(isTipUsed))
    .map(({ row }) => row.workingOrderId);
  if (bills.length > 0) {
    const all = (await readReceivedPayments(tx, bills)).held;
    const seen = new Set(held.map(({ row }) => row.billPaymentId));
    const ids = all.map(({ row }) => row.billPaymentId);
    // A payment given back whole before the bill closed is on none of the receipt's tenders.
    rows.push(...all.filter(({ row }) => !seen.has(row.billPaymentId)));
    const tips = (await refundsOfPayments(tx, ids)).filter(isTipUsed);
    const from = tips.map((tip) => rows.find(({ row }) => row.billPaymentId === tip.paymentId)!);
    // A payment whose tip's refund is missing prints as it is stored.
    const fromOwn = tx.all<{
      print: string;
      tip: number;
      receipt: string;
    }>(sql`select r.fingerprint as print, r.tip_amount as tip, i.code || '/' || s.invoice_number as receipt from refunds r
      join sales s on s.id = coalesce(${standingDocumentId(sql`r.sale_id`, "invoice")}, r.sale_id)
      join invoice_series i on i.id = s.series_id
      join bill_advances a on a.advance_sale_id = r.sale_id join bill_payments b on b.id = a.bill_payment_id
      where b.working_order_id in (select value from json_each(${JSON.stringify(bills)})) order by r.rowid`);
    const ownShare = (row: BillTenderRow) =>
      fromOwn.reduce((sum, { print, tip }) => (print === row.fingerprint ? sum + tip : sum), 0);
    const made = rows.filter(
      ({ row }) => tips.some((tip) => tip.fingerprint === row.fingerprint) || ownShare(row) > 0,
    );
    // A separate receipt holds its own payment. Only its share of a tip payment is missing
    // from this bill’s original payment lines, and refunds use that share first.
    for (const { row, given } of held) {
      if (!isTipUsed(row)) continue;
      let returned = given.reduce((sum, r) => sum + r.appliedAmount + r.tipAmount, 0);
      for (const { print, tip, receipt } of fromOwn) {
        if (print !== row.fingerprint) continue;
        const left = tip - returned;
        returned = Math.max(0, -left);
        if (left <= 0) continue;
        const amount = centsToDecimal(left);
        ownTips.push({
          method: "cash",
          tipAdvance: receipt,
          amount,
          tendered: amount,
          change: "0.00",
          tip: "0.00",
          refunds: [],
        });
      }
    }
    // A closed bill that neither the used tip nor its cards paid prints as if no tip was used.
    const onTender = ({ row }: HeldPayment) => row.tenderId !== undefined;
    const source = from.find(({ row }) => !isTipUsed(row));
    // A separate receipt's tip is on that receipt, so none of this bill's payments held it.
    if (source === undefined) {
      for (const { row } of made) row.amount = 0;
    } else if ([...from, ...made].some(onTender) || !held.some(onTender)) {
      for (const { row, given } of rows) {
        for (const refund of given.filter(isTipUsed)) row.amount += refund.tipAmount;
      }
      for (const { row, given } of made) {
        if (row.held > 0) {
          const returned = given.reduce((sum, r) => sum + r.appliedAmount + r.tipAmount, 0);
          let unspent = receivedBeforeTip(row) + row.paymentTip - row.amount - returned;
          for (const [index, payment] of from.entries()) {
            if (unspent <= 0) break;
            const part = tips[index]!;
            if (part.fingerprint !== row.fingerprint || isTipUsed(payment.row)) continue;
            const heldBack = Math.min(unspent, part.tipAmount, Math.max(0, payment.row.amount));
            payment.row.amount -= heldBack;
            unspent -= heldBack;
          }
          if (unspent > 0) {
            source.row.amount -= unspent;
            source.explains = true;
          }
        }
        source.row.tip += row.tip;
        row.amount = 0;
        // The separate receipts' share already accounts for its refunds.
        let left = ownShare(row);
        for (const refund of given.filter((one) => !isTipUsed(one))) {
          const whole = refund.appliedAmount + refund.tipAmount;
          const appliedAmount = Math.max(0, whole - left);
          left = Math.max(0, left - whole);
          if (appliedAmount === 0) continue;
          source.given.push({ ...refund, appliedAmount, tipAmount: 0 });
          source.row.amount -= appliedAmount;
          // Money given back whole before the bill closed is listed only where the card would
          // otherwise go below nothing.
          source.explains ||= !!(row.tenderId ?? source.row.tenderId) || source.row.amount < 0;
        }
      }
    }
  }
  return rows
    .flatMap(({ row, given, explains }) =>
      row.amount > 0 || explains ? [billTenderLineOf(row, given)] : [],
    )
    .concat(ownTips);
}

/** The completed refunds of the sales `ids`' tenders that are {@link outsideCorrection}, oldest first,
 * without the used tips of separate receipts. A correction's refund is listed only where a caller
 * passes it as `settledRefunds`. */
async function uncorrectedTenderRefunds(
  tx: Transaction,
  ids: readonly SaleId[],
): Promise<TenderRefund[]> {
  return tx
    .select({
      tenderId: refundRows.tenderId,
      method: refundRows.method,
      appliedAmount: refundRows.appliedAmount,
      tipAmount: refundRows.tipAmount,
      keptTipAmount: refundRows.keptTipAmount,
      fingerprint: refundRows.fingerprint,
    })
    .from(refundRows)
    .where(
      and(
        inArray(refundRows.saleId, [...ids]),
        isNotNull(refundRows.tenderId),
        // The unary `+`, as in `keptCentsSql`.
        sql`+${refundRows.state} = 'completed'`,
        outsideCorrection(tx),
        // A separate receipt prints what its guest paid, whatever the tip has paid for since.
        sql`not (${tipUsedSql(sql`${refundRows}`)} and ${refundRows.saleId} in (select advance_sale_id from ${billAdvances}))`,
      ),
    )
    .orderBy(refundRows.completedAt, sql`${refundRows}.rowid`);
}

/** The refunds {@link readBillTenderLines} takes for a receipt of the sales `ids` printed again:
 * each refund {@link uncorrectedTenderRefunds} answers, then each `settledRefunds` refund. */
export async function refundsListedAgain(
  tx: Transaction,
  ids: readonly SaleId[],
  settledRefunds: readonly TenderRefund[] = [],
): Promise<TenderRefund[]> {
  return [...(await uncorrectedTenderRefunds(tx, ids)), ...settledRefunds];
}

/** The payments of the sales `saleIds`, whose tenders were taken as bill payments, in the order
 * they were reported. The tip is the payment's: one kept after the sale settled is not on its tender.
 * Each `givenBack` refund is listed on its tender's payment, and taken off its amount; a payment
 * they give back whole is left off, as settling leaves off a bill payment given back whole
 * (`receivedHoldsMoney`). On an advance receipt or a receipt the bill has closed again since, `due` is the
 * meal money in cents. Where the payments hold less, their kept tips make it up as
 * meal money, last kept first. A returned kept tip comes off the part still printed as tip first,
 * and only that part is listed. */
export async function readBillTenderLines(
  ...args: Parameters<typeof readTenderPayments>
): Promise<BillTenderLine[]> {
  return linesOf(args[0], await readTenderPayments(...args));
}

async function readTenderPayments(
  tx: Transaction,
  saleIds: SaleId | readonly SaleId[],
  givenBack: readonly TenderRefund[] = [],
  printed?: { id: string; due: number },
): Promise<HeldPayment[]> {
  const ids = typeof saleIds === "string" ? [saleIds] : saleIds;
  const rows = await tx
    .select({
      ...BILL_TENDER_COLUMNS,
      tenderId: tenders.id,
      method: tenders.method,
      amount: tenders.amount,
      tip: tenders.tipAmount,
    })
    .from(tenders)
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .leftJoin(payments, MANUAL_CARD_JOIN)
    .leftJoin(capturedCards, CAPTURED_CARD_JOIN)
    .where(
      and(
        ids.length === 1 ? eq(tenders.saleId, ids[0]!) : inArray(tenders.saleId, ids),
        // A booking's receipt says how its money came from its tender alone.
        isNull(billPayments.bookingId),
      ),
    )
    // Two payments can share a millisecond; here and below a tie falls back to `rowid`, the order
    // the rows were written in.
    .orderBy(tenders.settledAt, sql`${billPayments}.rowid`);
  const used = usedByPayment(tx, rows);
  const refunds = await completedRefundsOf(
    tx,
    rows.map((row) => ({ id: row.billPaymentId })),
  );
  const held = rows.map((row) => {
    const net = netOfRefunds(
      { id: row.billPaymentId, applied: receivedBeforeTip(row), tip: row.paymentTip },
      refunds,
    );
    const later = givenBack.filter((refund) => refund.tenderId === row.tenderId);
    const meal = later.reduce(
      (left, refund) => left - refund.appliedAmount,
      Math.min(row.amount - row.tip, net.applied) + (used.get(row.billPaymentId) ?? 0),
    );
    return { row, meal, given: [...net.own, ...later], hidden: 0, shown: 0 };
  });
  let short = held.reduce((left, { meal }) => left - meal, printed?.due ?? 0);
  if (short > 0) {
    const paymentIds = rows.map((row) => row.billPaymentId);
    const keeps = await tx
      .select()
      .from(billKeptTips)
      .where(
        and(
          inArray(billKeptTips.billPaymentId, paymentIds),
          sql`(exists (select 1 from ${billAdvances} a
            where a.bill_payment_id = ${billKeptTips.billPaymentId}
              and a.advance_sale_id in ${ids})
            or exists (select 1 from ${billPayments} b
            join ${billReopenings} r on r.working_order_id = b.working_order_id
            join ${sales} s on s.id = r.corrective_sale_id
            where b.id = ${billKeptTips.billPaymentId}
              and s.rowid > (select p.rowid from ${sales} p where p.id = ${printed!.id})))`,
        ),
      )
      .orderBy(sql`${billKeptTips}.rowid desc`);
    for (const keep of keeps) {
      const payment = held.find(({ row }) => row.billPaymentId === keep.billPaymentId)!;
      const hidden = Math.min(keep.amount, short);
      short -= hidden;
      payment.hidden += hidden;
      payment.shown += keep.amount - hidden;
    }
  }
  return held.map(({ row, meal, given, hidden, shown }) => {
    const left = given.flatMap((refund) => {
      const off = hidden && Math.max(0, refund.keptTipAmount - shown);
      shown = Math.max(0, shown - refund.keptTipAmount);
      const tipAmount = refund.tipAmount - off;
      return refund.appliedAmount + tipAmount > 0 ? [{ ...refund, tipAmount }] : [];
    });
    const tip = left.reduce((sum, refund) => sum - refund.tipAmount, row.paymentTip - hidden);
    const amount = meal + hidden + tip;
    return { row: { ...row, amount, tip }, given: left };
  });
}

/** The received payments of these bills, first reported first, net of the refunds listed on this document,
 * and what each has kept of its applied money. With `untendered`,
 * only those no tender names, which a settled sale's tenders do not hold. A payment that paid an
 * advance is left out: its money is on its own ticket, and the amount due has it taken off. */
async function readReceivedPayments(
  tx: Transaction,
  bills: readonly string[],
  untendered = false,
  settledRefunds: readonly TenderRefund[] = [],
): Promise<{ held: HeldPayment[]; keptApplied: Decimal[] }> {
  const rows = await tx
    .select(BILL_TENDER_COLUMNS)
    .from(billPayments)
    .leftJoin(payments, MANUAL_CARD_JOIN)
    .leftJoin(capturedCards, CAPTURED_CARD_JOIN)
    .where(
      and(
        inArray(billPayments.workingOrderId, [...bills]),
        eq(billPayments.state, "received"),
        paidNoAdvance,
        untendered
          ? notExists(
              tx
                .select({ id: tenders.id })
                .from(tenders)
                .where(eq(tenders.billPaymentId, billPayments.id)),
            )
          : undefined,
      ),
    )
    .orderBy(billPayments.receivedAt, sql`${billPayments}.rowid`);
  const used = usedByPayment(tx, rows);
  // A receipt copy keeps the original payment. A full invoice takes off only
  // refunds whose corrections it includes.
  const included = settledRefunds.flatMap((r) => (r.refundId ? [r.refundId] : []));
  const refunds = await completedRefundsOf(
    tx,
    rows.map((row) => ({ id: row.billPaymentId })),
    untendered ? or(inArray(refundRows.id, included), outsideCorrection(tx)) : undefined,
  );
  const nets = rows.map((row) => ({
    row,
    net: netOfRefunds(
      { id: row.billPaymentId, applied: row.applied, tip: row.paymentTip },
      refunds,
    ),
  }));
  return {
    held: nets.map(({ row, net }) => {
      const amount = (row.held > 0 ? (used.get(row.billPaymentId) ?? 0) : net.applied) + net.tip;
      return { row: { ...row, amount, tip: net.tip }, given: net.own };
    }),
    keptApplied: nets.map(({ net }) => centsToDecimal(net.applied)),
  };
}

/** What these payments hold besides their tips, in cents. */
export const mealOf = (lines: readonly BillTenderLine[]) =>
  lines.reduce(
    (sum, { amount, tip }) => sum + decimalToCents(decimal(amount)) - decimalToCents(decimal(tip)),
    0,
  );

export function listed(lines: BillTenderLine[]): { payments?: BillTenderLine[] } {
  return lines.length === 0 ? {} : { payments: lines };
}

/** `owed` as a receipt prints it: only when something is owed. */
export function owing(owed: Decimal): { owed?: string } {
  return compareDecimal(owed, ZERO) > 0 ? { owed: money(owed) } : {};
}

/**
 * The payments a receipt lists, and what is still owed. A settled sale lists its tenders taken as
 * bill payments, with the refunds {@link readBillTenderLines} leaves of those
 * {@link refundsListedAgain} answers, then its bill's
 * received payments no tender names that still hold money, net of listed refunds, and owes
 * what its bill's {@link closedBillMoney} says; an issued, unsettled sale of an order lists its
 * bill's received payments that still hold money, net of completed refunds, and owes its amount
 * due less their applied money. `justSettled` is for a sale settled in this transaction, paid in
 * full: its tenders are new and hold every payment still holding money, so it lists them with
 * `settledRefunds` alone and owes nothing. `printed` is the receipt printed: its `total`, in cents,
 * is what it comes to, less what the payments of advances listed beside these cover; without it
 * every kept tip shows.
 */
export async function readReceiptPayments(
  tx: Transaction,
  saleId: SaleId,
  workingOrderId: string | null,
  settled: boolean,
  {
    settledRefunds = [],
    justSettled = false,
    printed = { id: saleId, total: 0 },
  }: {
    settledRefunds?: readonly TenderRefund[];
    justSettled?: boolean;
    printed?: { id: string; total: number };
  } = {},
): Promise<{ payments?: BillTenderLine[]; owed?: string }> {
  if (justSettled) return listed(await readBillTenderLines(tx, saleId, settledRefunds));
  const tendered = async (due = 0) =>
    readTenderPayments(tx, saleId, await refundsListedAgain(tx, [saleId], settledRefunds), {
      id: printed.id,
      due,
    });
  if (workingOrderId === null) return listed(await linesOf(tx, await tendered(printed.total)));
  if (settled) {
    const owed = (await closedBillMoney(tx, [workingOrderId])).get(workingOrderId)?.owed ?? 0;
    const { held } = await readReceivedPayments(tx, [workingOrderId], true, settledRefunds);
    const meal = held.reduce((sum, { row }) => sum + row.amount - row.tip, 0);
    const due = printed.total - meal - Math.max(0, owed);
    return {
      ...listed(await linesOf(tx, [...(await tendered(due)), ...held])),
      ...owing(centsToDecimal(owed)),
    };
  }
  const { amountDue } = (await readIssuedSales(tx, [workingOrderId])).get(workingOrderId)!;
  const { held, keptApplied } = await readReceivedPayments(tx, [workingOrderId]);
  return { ...listed(await linesOf(tx, held)), ...owing(owedOf(amountDue, keptApplied)) };
}
