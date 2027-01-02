import { isNull, sql, and, eq, gt, inArray, ne, or } from "drizzle-orm";
import {
  correctionTargetFor,
  correctionDeductions,
  deductionLinesOf,
  standsAtCents,
  type CorrectionSelection,
} from "@waitron/core";
import {
  billAdvances,
  billReopenings,
  workingOrders,
  tenders as receiptTenders,
  saleVoids,
  billPayments,
  invoiceCorrections,
  invoiceCorrectionRefunds,
  refunds,
  sales,
  saleSettlements,
  type InvoiceCorrectionAllocation,
  type Transaction,
} from "@waitron/db";
import type { RecordCorrectionInput } from "@waitron/core";
import {
  centsToDecimal,
  decimal,
  decimalToCents,
  saleId as brandSaleId,
  type DeviceOrigin,
} from "@waitron/shared";
import { advancesTakenOff, stoppedTakingOff } from "./advance-taken-off.js";
import { creditToZero } from "./cancel-credit.js";
import { alreadyBackCents } from "./closed-bill-money.js";
import { correctionOpenedOn } from "./correction-opened-on.js";
import { correctionSelection } from "./invoice-correction-legs.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { findPaymentsByBillPayments, MANUAL_PROVIDER } from "@waitron/payments";
import { netOfRefunds } from "./bill-payment-money.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { paymentReturned } from "./closed-bill-money.js";
import { billCardRefundRemaining, readRefundableTenders } from "./tender-refund-balance.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { RefundableTender } from "./tender-refund-types.js";

/** A sale whose payments a correction pays from. `standing`, on an advance the invoice took off,
 * says the invoice a correction is filed against (`correctionTargetFor`) holds a deduction line
 * for it that none of that invoice's correctives reverses, as core reads them
 * (`correctionDeductions`), so it is not yet backed out. */
export interface PaymentSale {
  saleId: string;
  advance?: { standing: boolean };
}

/**
 * The sales whose payments a correction of the invoice `saleId` pays from: its own; then, once it
 * is settled, each advance it took off ({@link advancesTakenOff}), in its deduction lines' order,
 * backed out or not, but for one it stopped taking off ({@link stoppedTakingOff}). An advance not yet backed out is left out, with every other such advance,
 * when one of them no longer stands at its deduction line ({@link movedSinceTakenOff}) or is a
 * booking's payment: a back-out reverses every deduction line at once and credits each advance from
 * it, and a refund to the guests must not credit the booking's receipt.
 */
export async function correctionPaymentSales(
  tx: Transaction,
  saleId: string,
): Promise<PaymentSale[]> {
  const own: PaymentSale[] = [{ saleId }];
  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, saleId));
  if (settled === undefined) return own;
  const deductions = await deductionLinesOf(tx, saleId);
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const lines = await correctionDeductions(tx, target, target === saleId ? deductions : undefined);
  // A close of the reopened bill can take off one that its receipt did not.
  const advanceIds = [...new Set([...deductions, ...lines].map((line) => line.advanceId))];
  if (advanceIds.length === 0) return own;
  const standingLines = lines.filter((line) => !line.reversed);
  const standing = new Set(standingLines.map((line) => line.advanceId));
  const takenOff = await advancesTakenOff(tx, advanceIds);
  const advances: PaymentSale[] = [];
  for (const advanceId of advanceIds) {
    const by = takenOff.get(advanceId);
    if (by?.saleId !== saleId && by?.reissuedAs !== saleId) continue;
    if (!standing.has(advanceId) && (await stoppedTakingOff(tx, advanceId))) continue;
    advances.push({ saleId: advanceId, advance: { standing: standing.has(advanceId) } });
  }
  for (const line of standingLines)
    if ((await isBookingPayment(tx, line.advanceId)) || (await movedSinceTakenOff(tx, line)))
      return [...own, ...advances.filter((sale) => !sale.advance!.standing)];
  return [...own, ...advances];
}

/** The deduction lines not yet backed out (`PaymentSale.advance`) of the invoice `saleId`, whose own
 * are `deductions`. */
export async function standingDeductions(
  tx: Transaction,
  saleId: string,
  deductions: Awaited<ReturnType<typeof deductionLinesOf>>,
) {
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const lines = await correctionDeductions(tx, target, target === saleId ? deductions : undefined);
  return lines.filter((line) => !line.reversed);
}

async function isBookingPayment(tx: Transaction, advanceId: string): Promise<boolean> {
  const [payment] = await tx
    .select({ id: billPayments.id })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .where(
      and(eq(billAdvances.advanceSaleId, advanceId), eq(billPayments.method, "booking_advance")),
    );
  return payment !== undefined;
}

export async function refundIdsOn(tx: Transaction, paying: readonly PaymentSale[]) {
  // The bill can hold money on a payment that never became a tender on the receipt.
  const billOnly = tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .innerJoin(sales, eq(sales.workingOrderId, billPayments.workingOrderId))
    .leftJoin(receiptTenders, eq(receiptTenders.billPaymentId, billPayments.id))
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .where(
      and(
        eq(sales.id, paying[0]!.saleId),
        or(
          gt(billPayments.held, 0),
          and(
            isNull(receiptTenders.id),
            isNull(billAdvances.id),
            sql`not exists (select 1 from tenders t join bill_payments p on p.id = t.bill_payment_id
              where t.sale_id = ${sales.id} and p.rowid > ${billPayments}.rowid)`,
          ),
          inArray(
            billPayments.workingOrderId,
            tx.select({ id: billReopenings.workingOrderId }).from(billReopenings),
          ),
        ),
      ),
    );
  const rows = await tx
    .select({ id: refunds.id })
    .from(refunds)
    .where(
      and(
        or(
          inArray(
            refunds.saleId,
            paying.map((sale) => sale.saleId),
          ),
          inArray(refunds.billPaymentId, billOnly),
          inArray(
            refunds.id,
            tx
              .select({ id: invoiceCorrectionRefunds.tenderRefundId })
              .from(invoiceCorrectionRefunds)
              .innerJoin(
                invoiceCorrections,
                eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
              )
              .where(eq(invoiceCorrections.originalSaleId, paying[0]!.saleId)),
          ),
        ),
        ne(refunds.state, "failed"),
      ),
    );
  // Two previews can still show the same payout after a correction that paid nothing.
  const unpaid = tx.all<{ id: string }>(sql`select c.id from invoice_corrections c
    where c.state = 'filed' and c.original_sale_id in (${sql.join(
      paying.map((sale) => sql`${sale.saleId}`),
      sql`, `,
    )})
      and not exists (select 1 from invoice_correction_refunds l where l.invoice_correction_id = c.id)`);
  const refundIds = [...rows, ...unpaid].map((row) => row.id);
  return { refundIds, ...(unpaid.length && { unpaidIds: unpaid.map((row) => row.id) }) };
}

/**
 * Whether the advance `line` takes off no longer stands at it: what the advance stands at
 * (`standsAtCents`, read from the invoice a correction of it is filed against) is not the line's
 * gross, or it has an open correction of its own. Change customer on its full invoice and the
 * future-date replacement still correct a deposit already taken off, without moving what it stands
 * at, so neither trips this (advance-taken-off.test.ts).
 */
async function movedSinceTakenOff(
  tx: Transaction,
  line: { advanceId: string; gross: number | null },
): Promise<boolean> {
  const target = await correctionTargetFor(tx, brandSaleId(line.advanceId));
  if (line.gross === null || (await standsAtCents(tx, target)) !== -line.gross) return true;
  const [open] = await tx
    .select({ id: invoiceCorrections.id })
    .from(invoiceCorrections)
    .where(
      and(
        eq(invoiceCorrections.state, "open"),
        inArray(invoiceCorrections.originalSaleId, correctionOpenedOn(target)),
      ),
    )
    .limit(1);
  return open !== undefined;
}

/** A settled receipt never gains tenders when the bill takes another payment. */
export async function laterPayments(tx: Transaction, saleId: string) {
  const rows = await tx
    .select({ paid: billPayments })
    .from(sales)
    .innerJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
    .leftJoin(receiptTenders, eq(receiptTenders.billPaymentId, billPayments.id))
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
    .where(
      and(
        eq(sales.id, saleId),
        eq(workingOrders.status, "settled"),
        eq(billPayments.state, "received"),
        eq(billPayments.held, 0),

        isNull(receiptTenders.id),
        isNull(billAdvances.id),
        isNull(saleVoids.id),
      ),
    )
    .orderBy(billPayments.createdAt, sql`${billPayments}.rowid`);
  if (rows.length && (await isReopenedIn(tx, null, rows[0]!.paid.workingOrderId))) return [];
  return rows.map(({ paid }) => paid);
}

export async function correctionFunds(
  tx: Transaction,
  saleId: string,
): Promise<RefundableTender[]> {
  const result = await readRefundableTenders(tx, saleId);
  const later = await laterPayments(tx, saleId);
  if (!later.length) return result;
  const back = await tx
    .select()
    .from(refunds)
    .where(
      inArray(
        refunds.billPaymentId,
        later.map((p) => p.id),
      ),
    );
  const cards = await findPaymentsByBillPayments(
    tx,
    later.filter((p) => p.method === "card").map((p) => p.id),
  );
  for (const paid of later) {
    if (paid.method === "booking_advance" || paid.method === "outside_waitron") continue;
    const card = cards.get(paid.id);
    if (paid.method === "card" && !card) continue;
    const pending = back.find((r) => r.billPaymentId === paid.id && r.state === "pending");
    const net = netOfRefunds(paid, back);
    const meal = centsToDecimal(Math.max(0, net.applied));
    const remaining = card
      ? (await billCardRefundRemaining(tx, paid, card, meal, centsToDecimal(net.tip)))[0]
      : meal;
    if (!pending && remaining === "0.00") continue;
    result.push({
      billPaymentId: paid.id,
      tenderId: paid.id,
      method: paid.method,
      last4: card?.cardLast4 ?? null,
      appliedRemaining: remaining,
      tipRemaining: "0.00",
      pendingRefundId: pending?.id ?? null,
      manual: card?.provider === MANUAL_PROVIDER,
      ...(card && paymentReturned(tx, card.provider, card.paymentRef) && { returned: true }),
    });
  }
  return result;
}

/** The payments of each of {@link correctionPaymentSales}, in that order, each with its sale;
 * `paying`, when given, is that list as the caller read it in this transaction. */
export async function readCorrectionPayments(
  tx: Transaction,
  saleId: string,
  paying?: readonly PaymentSale[],
): Promise<{ sales: PaymentSale[]; tenders: (RefundableTender & { saleId: string })[] }> {
  const payingSales = [...(paying ?? (await correctionPaymentSales(tx, saleId)))];
  const tenders: (RefundableTender & { saleId: string })[] = [];
  for (const sale of payingSales)
    for (const tender of await correctionFunds(tx, sale.saleId))
      tenders.push({ ...tender, saleId: sale.saleId });
  return { sales: payingSales, tenders };
}

/** The payment money still on the payments of `saleId` alone, tips aside, in cents. */
export async function paymentMoneyLeft(tx: Transaction, saleId: string): Promise<number> {
  return (await correctionFunds(tx, saleId)).reduce(
    (sum, row) => sum + decimalToCents(decimal(row.appliedRemaining)),
    0,
  );
}

/**
 * What holds a refund on the advance at `paying[at]` back (DA7): the first sale before it in
 * `paying` whose payments still hold money (`moneyLeft`, by default {@link paymentMoneyLeft}),
 * the invoice's own (`invoiceNumber` absent) or an advance taken off earlier; null when none does.
 */
export async function earlierPaymentHolding(
  tx: Transaction,
  paying: readonly PaymentSale[],
  at: number,
  moneyLeft: (saleId: string) => number | Promise<number> = (saleId) =>
    paymentMoneyLeft(tx, saleId),
): Promise<{ money: string; invoiceNumber?: string } | null> {
  for (const earlier of paying.slice(0, at)) {
    const money = await moneyLeft(earlier.saleId);
    if (money === 0) continue;
    if (earlier.advance === undefined) return { money: centsToDecimal(money) };
    return {
      money: centsToDecimal(money),
      invoiceNumber: await readInvoiceNumber(tx, brandSaleId(earlier.saleId)),
    };
  }
  return null;
}

/**
 * Reverse the deductions together if the refund draws on an advance or the credit
 * exceeds the remaining invoice. A return found at the provider has no refund leg.
 * Throws
 * {@link AdvanceNotStanding} when a refund is on a sale `paying` no longer holds.
 */
export async function withBackOut(
  tx: Transaction,
  saleId: string,
  selection: CorrectionSelection,
  refundSaleIds: readonly string[],
  paying?: readonly PaymentSale[],
): Promise<CorrectionSelection> {
  const paid = paying ?? (await correctionPaymentSales(tx, saleId));
  const gone = refundSaleIds.find((id) => !paid.some((sale) => sale.saleId === id));
  if (gone !== undefined) throw new AdvanceNotStanding(gone);
  const standing = paid
    .filter((sale) => sale.advance?.standing === true)
    .map((sale) => sale.saleId);
  if (standing.length === 0) return selection;
  const gross = decimalToCents(selection.gross);
  const backOut =
    refundSaleIds.length > 0
      ? refundSaleIds.some((id) => standing.includes(id))
      : gross - alreadyBackCents(tx, saleId, gross) > (await paymentMoneyLeft(tx, saleId));
  const beyondReceipt = async () =>
    gross > (await standsAtCents(tx, await correctionTargetFor(tx, brandSaleId(saleId))));
  return backOut || (await beyondReceipt()) ? { ...selection, backOut: true } : selection;
}

/**
 * A correction gave money back from an advance that no longer stands at its deduction line
 * ({@link correctionPaymentSales}), so backing it out would credit it from a figure it no longer
 * holds. Answered as a failure with no known cause.
 */
export class AdvanceNotStanding extends Error {
  constructor(advanceId: string) {
    super(
      `advance ${advanceId} no longer stands at its deduction line, so it cannot be backed out`,
    );
  }
}

/** {@link withBackOut} of the selection of `correction` for `moneyBack` cents. */
export function correctionSelectionFor(
  tx: Transaction,
  correction: {
    originalSaleId: string;
    lineIds: readonly string[] | null;
    allocation: InvoiceCorrectionAllocation | null;
  },
  moneyBack: number,
  refundSaleIds: readonly string[],
  paying?: readonly PaymentSale[],
): Promise<CorrectionSelection> {
  return withBackOut(
    tx,
    correction.originalSaleId,
    correctionSelection(correction, moneyBack),
    refundSaleIds,
    paying,
  );
}

/** The sales of `refunds` that completed, in order. */
export function completedRefundSales(
  refunds: readonly { saleId: string | null; state: string }[],
): string[] {
  return refunds.flatMap((refund) =>
    refund.state === "completed" && refund.saleId !== null ? [refund.saleId] : [],
  );
}

/**
 * Credits to zero ({@link creditToZero}) each advance in `paying` not yet backed out, in order,
 * under `authz`: a back-out reverses every such deduction line at once (DA2), so each advance is
 * credited before the invoice's corrective is filed. A full invoice made from one is credited with
 * reason "other", sent the way it was set to go, under `personId`; a receipt's credit goes out as
 * `creditToZero` sends it for `askedAt`.
 */
export async function creditStandingAdvances(
  tx: Transaction,
  deps: Parameters<typeof creditToZero>[1],
  cfg: DeviceRequestConfig,
  paying: readonly PaymentSale[],
  authz: RecordCorrectionInput["authz"],
  personId: string,
  /** The device of the person at a till waiting on this filing; null for a background pass. */
  askedAt: DeviceOrigin | null,
): Promise<void> {
  for (const sale of paying) {
    if (sale.advance?.standing !== true) continue;
    const [advance] = await tx
      .select({ total: sales.total })
      .from(sales)
      .where(eq(sales.id, sale.saleId));
    await creditToZero(
      tx,
      deps,
      cfg,
      { id: brandSaleId(sale.saleId), total: advance!.total },
      authz,
      { reason: "other", personId, askedAt },
    );
  }
}
