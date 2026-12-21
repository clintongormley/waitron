import { and, eq, isNull, sql } from "drizzle-orm";
import {
  billPayments,
  recordActivity,
  sales,
  saleSettlements,
  saleVoids,
  billKeptTips,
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
} from "@waitron/shared";
import type { Decimal } from "@waitron/shared";
import { ZERO, money } from "./bill-allocation.js";
import { findSubmission, requireRefundableBill } from "./bill-payments.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { refundsOfPayments } from "./closed-bill-money.js";
import { refundableOf, readBillBalance, type BillBalance } from "./bill-balance.js";
import { overpaidBy } from "./bill-payment-money.js";
import { type PaymentRow, readBillExcess, stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { correctionsCents } from "./sale-due.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { reopenedOverpaid } from "./reopened-bill-money.js";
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

/** What an issued bill not yet settled is paid over what it owes; undefined when nothing is, unless
 * the bill is `cancelled` and so waits for all its money to be given back, tips included. */
export async function excessOnIssuedSale(
  tx: Transaction,
  workingOrderId: string,
  cancelled = false,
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
        eq(workingOrders.status, "placed"),
        isNull(saleSettlements.saleId),
        isNull(saleVoids.id),
      ),
    );
  if (sale === undefined) return undefined;
  const due = addDecimal(centsToDecimal(sale.total), rawCentsToDecimal(sale.corrections));
  const excess = overpaidBy(await stillOwedOnIssuedBill(tx, workingOrderId, due));
  return excess ?? (cancelled ? ZERO : undefined);
}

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
  const issuedExtra = await excessOnIssuedSale(tx, workingOrderId);
  if (issuedExtra !== undefined || (await requireRefundableBill(tx, workingOrderId)) === "placed") {
    await refuseRefundInProgress(tx, [workingOrderId]);
    await refusePendingPartPayment(tx, [workingOrderId], "any");
  } else {
    await refusePaymentInFlight(tx, [workingOrderId]);
  }
  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  if (earlier.payment !== undefined || earlier.refund !== undefined)
    throw new AppError("submission.id_reused", { submissionId });
  const { excess: billExtra, total, held, advances } = await readBillExcess(tx, workingOrderId);
  const excess = (await isReopenedIn(tx, null, workingOrderId))
    ? await reopenedOverpaid(tx, workingOrderId)
    : (issuedExtra ?? billExtra);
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
  const refunds = await refundsOfPayments(
    tx,
    received.map(({ row }) => row.id),
  );
  // `held` is oldest first, so reversing it before this stable sort puts the later of two payments
  // received at the same instant first.
  const newestFirst = received
    .reverse()
    .sort((a, b) => b.row.receivedAt!.localeCompare(a.row.receivedAt!));
  let left = decimalToCents(excess);
  const moves: { row: PaymentRow; cents: number }[] = [];
  for (const { row } of newestFirst) {
    if (left === 0) break;
    const available = refundableOf(
      row,
      refunds.filter((r) => r.paymentId === row.id),
      undefined,
    );
    const cents = Math.min(left, decimalToCents(available.applied));
    if (cents <= 0) continue;
    moves.push({ row, cents });
    left -= cents;
  }
  if (moves.length === 0) throw new AppError("bill.tip_needs_card", { workingOrderId });
  const kept = decimalToCents(excess) - left;
  if (kept !== decimalToCents(ask.tip))
    throw new AppError("bill.tip_changed", { workingOrderId, tip: centsToDecimal(kept) });
  const keptAt = deps.clock.now().instant.toISOString();
  for (const { row, cents } of moves) {
    await tx
      .update(billPayments)
      .set({ applied: row.applied - cents, tip: row.tip + cents })
      .where(and(eq(billPayments.id, row.id), eq(billPayments.workingOrderId, workingOrderId)));
    await tx
      .insert(billKeptTips)
      .values({ billPaymentId: row.id, amount: cents, keptBy: operator.personId, keptAt });
  }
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
    moneyMoved: issuedExtra !== undefined,
  });
  return readBillBalance(tx, workingOrderId, { now: deps.clock.now().instant });
}
