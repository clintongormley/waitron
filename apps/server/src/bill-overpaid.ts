import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  billPayments,
  recordActivity,
  sales,
  saleSettlements,
  saleVoids,
  tenders,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  isZeroDecimal,
  rawCentsToDecimal,
  subtractDecimal,
} from "@waitron/shared";
import type { Decimal } from "@waitron/shared";
import { money } from "./bill-allocation.js";
import { findSubmission, requireRefundableBill } from "./bill-payments.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { readBillBalance, type BillBalance } from "./bill-balance.js";
import { overpaidBy } from "./bill-payment-money.js";
import { type PaymentRow, readBillExcess, stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { correctionsCents } from "./sale-due.js";
import { assertStillSignedIn } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  refusePaymentInFlight,
  refusePendingPartPayment,
  refuseRefundInProgress,
} from "./working-order-edit-state.js";
import { type TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

export async function excessOnIssuedSale(
  tx: Transaction,
  workingOrderId: string,
  { dayCloseOnly = false }: { dayCloseOnly?: boolean } = {},
) {
  const [sale] = await tx
    .select({ total: sales.total, corrections: sql<string>`cast(${correctionsCents} as text)` })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
    .where(
      and(
        eq(sales.workingOrderId, workingOrderId),
        dayCloseOnly ? eq(sales.source, "business_day_close") : undefined,
        eq(workingOrders.status, "placed"),
        isNull(saleSettlements.saleId),
        isNull(saleVoids.id),
      ),
    );
  if (sale === undefined) return undefined;
  const due = addDecimal(centsToDecimal(sale.total), rawCentsToDecimal(sale.corrections));
  return overpaidBy(await stillOwedOnIssuedBill(tx, workingOrderId, due));
}

/**
 * The permission a give-back of `amount` from a bill payment needs, its applied money and tip
 * together (owner, 2026-11-24): handing back no more than what an open bill holds above its total
 * needs `payment.take`; any other refund `sale.refund`. The excess counts applied money only, so
 * applied money given back lowers it and a tip given back does not: every tip the bill's payments
 * have given back is counted against it too, or give-backs in turn could hand back more than it.
 */
export async function refundPermission(
  tx: Transaction,
  workingOrderId: string,
  amount: Decimal,
): Promise<"payment.take" | "sale.refund"> {
  const { excess, held } = await readBillExcess(tx, workingOrderId);
  if (excess === undefined) return "sale.refund";
  const tipsGivenBack = held.map(({ row, netTip }) =>
    subtractDecimal(centsToDecimal(row.tip), netTip),
  );
  return compareDecimal(sumDecimals([amount, ...tipsGivenBack]), excess) <= 0
    ? "payment.take"
    : "sale.refund";
}

/**
 * Keep what an open or placed bill was paid over its total as a tip, then issue the bill if that
 * leaves it paid: the excess moves from `applied` to `tip` on its received card payments, the
 * newest first, each giving up no more than its refunds have left of its applied money. A tip is
 * never recorded on cash (owner, 2026-12-04), so what the card payments cannot hold stays overpaid,
 * to be given back. A payment that paid an advance or already has a tender keeps its money as it is.
 * An issued bill settles against its existing sale.
 *
 * `bill.not_overpaid` when nothing is paid over the total; `bill.tip_needs_a_sale` when the bill
 * comes to nothing, as there is no sale to tip on; `bill.tip_not_allowed_on_excess` while the venue
 * takes no tips; `bill.tip_needs_card` when no card payment can hold any of it;
 * `bill.overpaid_changed` when the excess is not `ask.overpaid`, and `bill.tip_changed` when what
 * the card payments can hold of it is not `ask.tip`: those are the amounts the till showed staff, so
 * nothing is kept that staff did not see. Nothing records `submissionId`; a request sent again is
 * refused by what the first one changed: `working_order.not_open` once it issued the bill,
 * `bill.not_overpaid` once it kept the whole excess without issuing, `bill.overpaid_changed` once
 * it kept only part. It may not be one of the bill's payments' or refunds'.
 */
export async function keepOverpaidAsTip(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  submissionId: string,
  ask: { overpaid: Decimal; tip: Decimal },
  operator: { personId: string; sessionId: string },
): Promise<BillBalance> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  await assertStillSignedIn(tx, {
    deviceId: cfg.origin.deviceId,
    personId: operator.personId,
    sessionId: operator.sessionId,
  });
  const dayCloseExtra = await excessOnIssuedSale(tx, workingOrderId, { dayCloseOnly: true });
  if (
    dayCloseExtra !== undefined ||
    (await requireRefundableBill(tx, workingOrderId)) === "placed"
  ) {
    await refuseRefundInProgress(tx, [workingOrderId]);
    await refusePendingPartPayment(tx, [workingOrderId], "any");
  } else {
    await refusePaymentInFlight(tx, [workingOrderId]);
  }
  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  if (earlier.payment !== undefined || earlier.refund !== undefined)
    throw new AppError("submission.id_reused", { submissionId });
  const { excess: billExtra, total, held, advances } = await readBillExcess(tx, workingOrderId);
  const excess = dayCloseExtra ?? billExtra;
  if (excess === undefined) throw new AppError("bill.not_overpaid", { workingOrderId });
  if (compareDecimal(excess, ask.overpaid) !== 0)
    throw new AppError("bill.overpaid_changed", { workingOrderId, overpaid: money(excess) });
  if (total !== undefined && isZeroDecimal(total))
    throw new AppError("bill.tip_needs_a_sale", { workingOrderId });
  if (!(await readPaymentsSettings(tx)).doc.tipsEnabled)
    throw new AppError("bill.tip_not_allowed_on_excess", { workingOrderId });

  const received = held.filter(
    ({ row }) =>
      row.method === "card" && row.state === "received" && !advances.payments.has(row.id),
  );
  const tendered = new Set(
    (
      await tx
        .select({ id: tenders.billPaymentId })
        .from(tenders)
        .where(
          inArray(
            tenders.billPaymentId,
            received.map(({ row }) => row.id),
          ),
        )
    ).map(({ id }) => id),
  );
  // `held` is oldest first, so reversing it before this stable sort puts the later of two payments
  // received at the same instant first.
  const newestFirst = received
    .filter(({ row }) => !tendered.has(row.id))
    .reverse()
    .sort((a, b) => b.row.receivedAt!.localeCompare(a.row.receivedAt!));
  let left = decimalToCents(excess);
  const moves: { row: PaymentRow; cents: number }[] = [];
  for (const { row, netApplied } of newestFirst) {
    if (left === 0) break;
    const cents = Math.min(left, decimalToCents(netApplied));
    if (cents <= 0) continue;
    moves.push({ row, cents });
    left -= cents;
  }
  if (moves.length === 0) throw new AppError("bill.tip_needs_card", { workingOrderId });
  const kept = decimalToCents(excess) - left;
  if (kept !== decimalToCents(ask.tip))
    throw new AppError("bill.tip_changed", { workingOrderId, tip: centsToDecimal(kept) });
  for (const { row, cents } of moves)
    await tx
      .update(billPayments)
      .set({ applied: row.applied - cents, tip: row.tip + cents })
      .where(and(eq(billPayments.id, row.id), eq(billPayments.workingOrderId, workingOrderId)));
  await recordActivity(tx, {
    kind: "bill.overpaid_kept_as_tip",
    subjectId: workingOrderId,
    personId: operator.personId,
    deviceId: cfg.origin.deviceId,
    data: {
      amount: centsToDecimal(kept),
      payments: moves.map(({ row, cents }) => ({
        billPaymentId: row.id,
        amount: centsToDecimal(cents),
      })),
    },
  });
  await issueIfFullyPaid(tx, deps, cfg, workingOrderId, operator.personId, {
    moneyMoved: dayCloseExtra !== undefined,
  });
  return readBillBalance(tx, workingOrderId);
}
