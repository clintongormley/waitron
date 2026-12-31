import { and, eq, gt, isNull, lt, not, sql } from "drizzle-orm";
import {
  billPayments,
  billReopenings,
  dayReports,
  parties,
  readVenueClock,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  businessDayAt,
  businessDayBounds,
  compareDecimal,
  decimalToCents,
  type BusinessDayClock,
} from "@waitron/shared";
import { ZERO } from "./bill-allocation.js";
import { excessOnIssuedSale, excessPayments } from "./bill-overpaid.js";
import { readCorrectionDue } from "./bill-reopen-close.js";
import { linkCardBillPayments, readHeld, receivedHoldsMoney } from "./bill-payment-rows.js";
import { partPaymentTenders, readyToIssue } from "./bill-payment-settlement.js";
import { isCancelled } from "./cancelled-bill.js";
import type { TakenOffDish } from "./closed-by-box.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import type { CloseOfDayRule } from "./close-of-day.js";
import { cancelHeldDishes } from "./day-close-held.js";
import { remainingKeptTip } from "./kept-tip-shares.js";
import { thisInstallation } from "./owed-receipts.js";
import { refreshWaitingOriginals } from "./receipt-print.js";
import { refuseSplitMoney } from "./split-after-print-money.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import { settleIssuedOrder } from "./till-sale.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePendingItemsPayment } from "./working-order-edit-state.js";
import { ordersWithUnfiredDish } from "./working-order-serving.js";
import "./errors.js";

/** Refuses `bill.refund_in_progress` or `order.payment_in_flight` while money of the bill's is moving,
 * or a card pays for its dishes from another bill. */
export async function refuseMoneyMoving(tx: Transaction, billId: string): Promise<void> {
  await refuseSplitMoney(tx, billId);
  await refusePendingItemsPayment(tx, [billId]);
}

/** Makes the reopened bill `billId` ready for the day close to close: refuses `bill.reopened` when
 * another installation issued its receipt ({@link thisInstallation}), and what
 * {@link refuseMoneyMoving} does; then takes its dishes never sent off ({@link cancelHeldDishes}) and
 * discards its unsent basket. After an emergency switch the old box may have filed the same
 * correction; a planned handover, a restore and a change of producer are refused too, though not all
 * carry that risk. Answers the dishes it took off. */
export async function readyForDayClose(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<TakenOffDish[]> {
  if (
    await tx.$count(sales, and(eq(sales.workingOrderId, billId), not(thisInstallation(cfg.nodeId))))
  )
    throw new AppError("bill.reopened", { workingOrderId: billId });
  await refuseMoneyMoving(tx, billId);
  const takenOff = await cancelHeldDishes(tx, cfg, billId);
  return [...takenOff, ...(await discardDayCloseDraft(tx, billId))];
}

/** Whether reopened bill `billId` owes nothing but is not known to be as last closed. Writes nothing. */
export async function paidUncorrected(deps: TillSaleDeps, cfg: SaleOriginConfig, billId: string) {
  const money = (await reopenedBillMoney(deps.db, [billId])).get(billId);
  return money?.owed === 0 && !(await readCorrectionDue(deps, cfg, billId, false)).nothingToCorrect;
}

/** Leaves out an online order wanted on this business day or a later one. Compares the times as text:
 * `saveCollection` stores `wanted_at` as `toISOString` spells it. */
export const notForLaterDay = (rule: CloseOfDayRule) =>
  sql`not exists (select 1 from collection_schedule
    where order_id = ${workingOrders.id} and wanted_at >= ${rule.dayStartedAt.toISOString()})`;

/** The bills still reopened that were reopened before the business day began, oldest reopening
 * first, or only `billId`; never one still waiting for staff to answer whether it was paid on the
 * old box, or an online order wanted on this business day or a later one ({@link notForLaterDay}). */
export async function dueReopenings(
  tx: Transaction,
  rule: CloseOfDayRule,
  billId?: string,
): Promise<string[]> {
  const rows = await tx
    .select({ id: billReopenings.workingOrderId })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(
      and(
        isNull(billReopenings.closedAt),
        lt(billReopenings.reopenedAt, rule.dayStartedAt.toISOString()),
        eq(workingOrders.beforeRestore, false),
        notForLaterDay(rule),
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    )
    .orderBy(sql`${billReopenings}.rowid`);
  return rows.map(({ id }) => id);
}

/** The start of the business day `at` falls in. */
export function dayStartAt(venueClock: BusinessDayClock, at: Date): Date {
  return new Date(businessDayBounds(venueClock, businessDayAt(venueClock, at)).startAt);
}

/**
 * {@link readyForDayClose} for a reopened bill closed only because a bill the day close is issuing
 * holds one of its dishes. One the day close would leave open by itself, reopened since the business
 * day began or an online order for a later day, is refused `bill.dish_not_made` while it holds a dish
 * the kitchen is not making; with no such dish, `due` is false.
 */
export async function readySourceForDayClose(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "clock">,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<{ due: boolean; takenOff: TakenOffDish[] }> {
  const venueClock = await readVenueClock(tx);
  const rule = { dayStartedAt: dayStartAt(venueClock, deps.clock.now().instant), venueClock };
  const due = (await dueReopenings(tx, rule, billId)).length > 0;
  if (!due && (await ordersWithUnfiredDish(tx, [billId])).has(billId))
    throw new AppError("bill.dish_not_made", { workingOrderId: billId });
  return { due, takenOff: await readyForDayClose(tx, cfg, billId) };
}

/** Whoever opened the bill's table, else took its last payment, of a query joining `parties`. */
export const openedOrPaidSql = sql<string | null>`coalesce(${parties.openedBy},
  (select ${billPayments.requestedBy} from ${billPayments}
    where ${billPayments.workingOrderId} = ${workingOrders.id} and ${billPayments.state} = 'received'
      and ${billPayments.requestedBy} is not null
    order by ${billPayments.receivedAt} desc, rowid desc limit 1))`;

export async function openedOrPaidBy(tx: Transaction, billId: string): Promise<string | null> {
  const [bill] = await tx
    .select({ by: openedOrPaidSql })
    .from(workingOrders)
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(eq(workingOrders.id, billId));
  return bill!.by;
}

/** Sets aside `extra`, what the bill was overpaid by, for staff to give back or keep. */
export async function setAside(
  tx: Transaction,
  extra: Awaited<ReturnType<typeof excessPayments>>,
): Promise<void> {
  for (const { row, cents } of extra)
    await tx
      .update(billPayments)
      .set({ applied: row.applied - cents, held: row.held + cents })
      .where(eq(billPayments.id, row.id));
}

/** Whether the report of the day `at` falls in is written: that day's own, or a later one that covers
 * a day the box was off. */
const reportWritten = async (tx: Transaction, at: string): Promise<boolean> =>
  (await tx.$count(dayReports, gt(dayReports.endAt, at))) > 0;

/** Sets aside the tips of the cancelled bill `billId` that staff have not kept, as they go back to the
 * guest with the rest of its money. After {@link setAside}, which shares out only the meal's money.
 * One paid on a day whose report is written stays a tip: reopening can carry its payment to a bill
 * opened since. The day it was asked for is never after the day the reports count it on. */
export async function setTipsAside(tx: Transaction, billId: string): Promise<void> {
  if (!(await isCancelled(tx, billId))) return;
  for (const { row, netTip } of (await readHeld(tx, [billId])).held) {
    if (row.state !== "received") continue;
    const cents = decimalToCents(netTip) - (await remainingKeptTip(tx, row.id));
    if (cents <= 0) continue;
    if (await reportWritten(tx, row.createdAt)) continue;
    await tx
      .update(billPayments)
      .set({ tip: row.tip - cents, held: row.held + cents })
      .where(eq(billPayments.id, row.id));
  }
}

/**
 * Settles the issued, unpaid bill `billId`, closed with no till, when its payments come to what it
 * owes, nothing included, or more, which is set aside ({@link setAside}, {@link setTipsAside}):
 * with those payments, at the end of the business day `during` falls in, or now if that is earlier or
 * that day's report is written.
 * Prints nothing and sends nothing to the kitchen; an original receipt still waiting at a printer is
 * laid out again, so it asks for no money.
 */
export async function settleClosedWithNoTill(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock" | "log">,
  cfg: TradingContext,
  billId: string,
  during: string,
): Promise<void> {
  const over = await excessOnIssuedSale(tx, billId);
  if (over !== undefined)
    await setAside(tx, await excessPayments(tx, billId, await readHeld(tx, [billId]), over));
  await setTipsAside(tx, billId);
  const found = await readyToIssue(tx, billId, { closeZero: true, keptAt: during }, false, false);
  if (!("ready" in found)) return;
  const { received, advancePayments, crediting, held, figures } = found.ready;
  const { saleId } = figures.issued!;
  const venueClock = await readVenueClock(tx);
  const { endAt } = businessDayBounds(venueClock, businessDayAt(venueClock, new Date(during)));
  const now = deps.clock.now().instant.getTime();
  const settledAt = (await reportWritten(tx, during)) ? now : Math.min(Date.parse(endAt) - 1, now);
  const paid =
    crediting ||
    held.some(
      (payment) => receivedHoldsMoney(payment) && compareDecimal(payment.netApplied, ZERO) > 0,
    );
  await settleIssuedOrder(
    tx,
    { workingOrderId: billId, saleId, paid, paidInFull: true },
    partPaymentTenders({ held, advances: figures.advances }),
    new Date(settledAt),
    deps.log,
  );
  await linkCardBillPayments(tx, received, saleId, advancePayments);
  await refreshWaitingOriginals(deps.backend, tx, cfg, billId, { justSettled: true });
}
