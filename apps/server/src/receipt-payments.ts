import { and, eq, inArray, isNotNull, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  receivedBeforeTip,
  billPayments,
  invoiceCorrectionRefunds,
  refunds as refundRows,
  tenders,
  type Transaction,
} from "@waitron/db";
import type { BillTenderLine } from "@waitron/orders-sales/receipt-sale-types.js";
import { payments } from "@waitron/payments";
import { centsToDecimal, compareDecimal, type Decimal, type SaleId } from "@waitron/shared";
import { cashChange, money, ZERO } from "./bill-allocation.js";
import { completedRefundsOf, netOfRefunds, owedOf } from "./bill-payment-money.js";
import { cardOf, type StoredCard } from "./card-details.js";
import { outsideCardDetails } from "./outside-card.js";
import { readIssuedSales } from "./sale-due.js";
import { closedBillMoney, usedByPayment } from "./closed-bill-money.js";
import { paidNoAdvance } from "./bill-advances.js";

export type { BillTenderLine, BillTenderRefund } from "@waitron/orders-sales/receipt-sale-types.js";

const capturedCards = alias(payments, "captured_card");

const BILL_TENDER_COLUMNS = {
  billPaymentId: billPayments.id,
  workingOrderId: billPayments.workingOrderId,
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
  method: string;
  amount: number;
  tip: number;
  applied: number;
  held: number;
  paymentTip: number;
  tendered: number | null;
  reference: string | null;
  externalProvider: "connected_account" | "other" | null;
  externalMachine: string | null;
}

type GivenRefund = Pick<
  Awaited<ReturnType<typeof completedRefundsOf>>[number],
  "method" | "appliedAmount" | "tipAmount"
>;

/** A completed refund given back from a sale's tender after the sale settled, in cents. */
export interface TenderRefund extends GivenRefund {
  tenderId: string | null;
}

function billTenderLineOf(row: BillTenderRow, refunds: readonly GivenRefund[]): BillTenderLine {
  const amount = centsToDecimal(row.amount);
  const tip = centsToDecimal(row.tip);
  const given = refunds.map((refund) => ({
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

/** The completed refunds of the sales `ids`' tenders that no correction names, oldest first, the
 * refunds `keptCentsSql` takes off a sale's tenders for no correction. A correction's refund is
 * listed only where a caller passes it as `settledRefunds`. */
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
    })
    .from(refundRows)
    .where(
      and(
        inArray(refundRows.saleId, [...ids]),
        isNotNull(refundRows.tenderId),
        // The unary `+`, as in `keptCentsSql`.
        sql`+${refundRows.state} = 'completed'`,
        notExists(
          tx
            .select({ id: invoiceCorrectionRefunds.tenderRefundId })
            .from(invoiceCorrectionRefunds)
            .where(eq(invoiceCorrectionRefunds.tenderRefundId, refundRows.id)),
        ),
      ),
    )
    .orderBy(refundRows.completedAt, sql`${refundRows}.rowid`);
}

/** The refunds a receipt of the sales `ids` printed again lists under their tenders: each completed
 * refund of a tender that no correction names, then each `settledRefunds` refund. */
export async function refundsListedAgain(
  tx: Transaction,
  ids: readonly SaleId[],
  settledRefunds: readonly TenderRefund[] = [],
): Promise<TenderRefund[]> {
  return [...(await uncorrectedTenderRefunds(tx, ids)), ...settledRefunds];
}

/** The payments of the sales `saleIds`, whose tenders were taken as bill payments, in the order
 * they were taken. Each `givenBack` refund is listed on its tender's payment, and taken off its
 * amount; a payment they give back whole is left off, as settling leaves off a bill payment given
 * back whole (`receivedHoldsMoney`). */
export async function readBillTenderLines(
  tx: Transaction,
  saleIds: SaleId | readonly SaleId[],
  givenBack: readonly TenderRefund[] = [],
): Promise<BillTenderLine[]> {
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
    .where(ids.length === 1 ? eq(tenders.saleId, ids[0]!) : inArray(tenders.saleId, ids))
    // Two payments can share a millisecond; here and below a tie falls back to `rowid`, the order
    // the rows were written in.
    .orderBy(tenders.settledAt, sql`${billPayments}.rowid`);
  const used = usedByPayment(tx, rows);
  const refunds = await completedRefundsOf(
    tx,
    rows.map((row) => ({ id: row.billPaymentId })),
  );
  return rows.flatMap((row) => {
    const later = givenBack.filter((refund) => refund.tenderId === row.tenderId);
    const sum = (pick: (refund: GivenRefund) => number) =>
      later.reduce((total, refund) => total + pick(refund), 0);
    const amount =
      row.amount +
      (used.get(row.billPaymentId) ?? 0) -
      sum((refund) => refund.appliedAmount + refund.tipAmount);
    return amount > 0
      ? [
          billTenderLineOf({ ...row, amount, tip: row.tip - sum((refund) => refund.tipAmount) }, [
            ...refunds.filter((refund) => refund.billPaymentId === row.billPaymentId),
            ...later,
          ]),
        ]
      : [];
  });
}

/** The bill's received payments, oldest first, net of completed refunds (one given back whole is
 * left off), and what each received payment has kept of its applied money; with `untendered`, only
 * those no tender names, which a settled sale's tenders do not hold. A payment that paid an
 * advance is left out: its money is on its own ticket, and the amount due has it taken off. */
async function readReceivedPayments(
  tx: Transaction,
  workingOrderId: string,
  untendered: boolean,
): Promise<{ lines: BillTenderLine[]; keptApplied: Decimal[] }> {
  const rows = await tx
    .select(BILL_TENDER_COLUMNS)
    .from(billPayments)
    .leftJoin(payments, MANUAL_CARD_JOIN)
    .leftJoin(capturedCards, CAPTURED_CARD_JOIN)
    .where(
      and(
        eq(billPayments.workingOrderId, workingOrderId),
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
  const refunds = await completedRefundsOf(
    tx,
    rows.map((row) => ({ id: row.billPaymentId })),
  );
  const nets = rows.map((row) => ({
    row,
    net: netOfRefunds(
      { id: row.billPaymentId, applied: row.applied, tip: row.paymentTip },
      refunds,
    ),
  }));
  return {
    lines: nets.flatMap(({ row, net }) => {
      const amount = (row.held > 0 ? (used.get(row.billPaymentId) ?? 0) : net.applied) + net.tip;
      return amount > 0 ? [billTenderLineOf({ ...row, amount, tip: net.tip }, net.own)] : [];
    }),
    keptApplied: nets.map(({ net }) => centsToDecimal(net.applied)),
  };
}

export function listed(lines: BillTenderLine[]): { payments?: BillTenderLine[] } {
  return lines.length === 0 ? {} : { payments: lines };
}

/** `owed` as a receipt prints it: only when something is owed. */
export function owing(owed: Decimal): { owed?: string } {
  return compareDecimal(owed, ZERO) > 0 ? { owed: money(owed) } : {};
}

/**
 * The payments a receipt lists, and what is still owed. A settled sale lists its tenders taken as
 * bill payments, with the refunds {@link refundsListedAgain} names, then its bill's
 * received payments no tender names that still hold money, net of completed refunds, and owes
 * what its bill's {@link closedBillMoney} says; an issued, unsettled sale of an order lists its
 * bill's received payments that still hold money, net of completed refunds, and owes its amount
 * due less their applied money. `justSettled` is for a sale settled in this transaction, paid in
 * full: its tenders are new and hold every payment still holding money, so it lists them with
 * `settledRefunds` alone and owes nothing.
 */
export async function readReceiptPayments(
  tx: Transaction,
  saleId: SaleId,
  workingOrderId: string | null,
  settled: boolean,
  {
    settledRefunds = [],
    justSettled = false,
  }: { settledRefunds?: readonly TenderRefund[]; justSettled?: boolean } = {},
): Promise<{ payments?: BillTenderLine[]; owed?: string }> {
  if (justSettled) return listed(await readBillTenderLines(tx, saleId, settledRefunds));
  const tenderLines = async () =>
    readBillTenderLines(tx, saleId, await refundsListedAgain(tx, [saleId], settledRefunds));
  if (workingOrderId === null) return listed(await tenderLines());
  if (settled) {
    const closed = (await closedBillMoney(tx, [workingOrderId])).get(workingOrderId);
    return {
      ...listed([
        ...(await tenderLines()),
        ...(await readReceivedPayments(tx, workingOrderId, true)).lines,
      ]),
      ...(closed === undefined ? {} : owing(centsToDecimal(closed.owed))),
    };
  }
  const { amountDue } = (await readIssuedSales(tx, [workingOrderId])).get(workingOrderId)!;
  const { lines, keptApplied } = await readReceivedPayments(tx, workingOrderId, false);
  return { ...listed(lines), ...owing(owedOf(amountDue, keptApplied)) };
}
