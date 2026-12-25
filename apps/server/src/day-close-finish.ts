import { and, eq, exists, isNull, lt, not } from "drizzle-orm";
import { DAY_CLOSE_REASON } from "@waitron/adjustments";
import {
  collectionSchedule,
  nowIso,
  sales,
  unpaidDepartures,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { centsToDecimal, saleId as brandSaleId } from "@waitron/shared";
import { reasonNameIn } from "./adjustments-apply.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { closeAndDeliverReopenedBill } from "./bill-reopen-close.js";
import { reopenForAdvance } from "./bill-reopen.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { CANCELLED } from "./cancelled-bill.js";
import type { CloseOfDayDeps, CloseOfDayOutcome, CloseOfDayRule } from "./close-of-day.js";
import { heldDishes } from "./day-close-held.js";
import {
  readyForDayClose,
  refuseMoneyMoving,
  settleClosedWithNoTill,
} from "./day-close-reopened.js";
import type { Logger } from "./logger.js";
import { settledBillOwing } from "./settled-bill-payable.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { insertDeparture } from "./unpaid-departure.js";

/** Whether the bill is an online order wanted on this business day or a later one, which the day
 * close leaves alone. */
export async function isForLaterDay(
  tx: Transaction,
  billId: string,
  rule: CloseOfDayRule,
): Promise<boolean> {
  const [order] = await tx
    .select({ wantedAt: collectionSchedule.wantedAt })
    .from(collectionSchedule)
    .where(eq(collectionSchedule.orderId, billId));
  return order !== undefined && Date.parse(order.wantedAt) >= rule.dayStartedAt.getTime();
}

const LEFT_UNPAID = (tx: Transaction) =>
  exists(
    tx
      .select({ id: unpaidDepartures.id })
      .from(unpaidDepartures)
      .where(eq(unpaidDepartures.workingOrderId, workingOrders.id)),
  );

/**
 * Marks the bill `billId`, which has its receipt, left unpaid for what it owes, naming nobody, and
 * takes its dishes off the kitchen's screens. Does nothing for one that owes nothing. Its kitchen
 * work is not cancelled, or those dishes could not come off the bill afterwards.
 */
export async function leaveOwing(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
  log: Logger | undefined,
): Promise<void> {
  const owed = await settledBillOwing(tx, billId);
  if (owed === undefined) return;
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId, saleId: sales.id })
    .from(workingOrders)
    .innerJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, billId));
  // Before the stamp below: `servedOrCharged` compares the two times.
  await insertDeparture(tx, billId, brandSaleId(bill!.saleId), centsToDecimal(owed), {
    partyId: bill!.partyId,
    reason: reasonNameIn(DAY_CLOSE_REASON, null, cfg.locale),
    recordedBy: null,
    authorizedBy: null,
    source: cfg.origin.source,
    deviceId: cfg.origin.deviceId,
  });
  await tx
    .update(workingOrders)
    .set({ collectedAt: nowIso() })
    .where(and(eq(workingOrders.id, billId), isNull(workingOrders.collectedAt)));
  await clearBillRequestIfPaid(tx, billId, log);
}

/** The printed bills still waiting for their money, opened before the business day began, or only
 * `billId`; never one left unpaid, cancelled, or waiting for staff to answer whether it was paid on
 * the old box. */
export async function dueUnpaid(
  tx: Transaction,
  rule: CloseOfDayRule,
  billId?: string,
): Promise<string[]> {
  const rows = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .innerJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .where(
      and(
        eq(workingOrders.status, "placed"),
        eq(workingOrders.beforeRestore, false),
        lt(workingOrders.trustedOpenedAt, rule.dayStartedAt.toISOString()),
        not(CANCELLED),
        not(LEFT_UNPAID(tx)),
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    );
  return rows.map(({ id }) => id);
}

/**
 * Closes the printed bill `billId` nobody finished paying: a dish never sent comes off its receipt
 * by the correction a reopened bill's close files, naming nobody; then it settles if it is paid, or
 * is left unpaid ({@link leaveOwing}). An online order wanted on a later day is left alone. Refuses
 * while its money is moving. The caller undoes what a refusal leaves written.
 */
export async function closePrintedAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  if ((await dueUnpaid(tx, rule, billId)).length === 0) return { kind: "not_due" };
  if (await isForLaterDay(tx, billId, rule)) return { kind: "not_due" };
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  await refuseBillPaymentInFlight(tx, billId, "placed");
  await refuseMoneyMoving(tx, billId);
  await refuseWhileAdvanceCorrectionOpen(tx, billId);
  if ((await heldDishes(tx, billId)).size > 0) {
    await reopenForAdvance(tx, deps, billId, BY_DAY_CLOSE);
    await readyForDayClose(tx, cfg, billId);
    await closeAndDeliverReopenedBill(tx, deps, cfg, billId, null, () => "day_close", undefined, {
      asked: false,
    });
  } else await settleClosedWithNoTill(tx, deps, cfg, billId, reading.instant.toISOString());
  await leaveOwing(tx, cfg, billId, deps.log);
  deps.log?.("info", "close_of_day.printed_closed", { workingOrderId: billId });
  return { kind: "printed_closed" };
}
