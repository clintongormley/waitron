import { and, eq, exists, isNull, lt, not, sql } from "drizzle-orm";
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
import { readBillEditState } from "./bill-editing.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { closeAndDeliverReopenedBill } from "./bill-reopen-close.js";
import { reopenForAdvance } from "./bill-reopen.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import type { CloseOfDayDeps, CloseOfDayOutcome, CloseOfDayRule } from "./close-of-day.js";
import { raiseClosedAtDayEnd } from "./day-close-alert.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import { heldDishes } from "./day-close-held.js";
import {
  readyForDayClose,
  refuseMoneyMoving,
  settleClosedWithNoTill,
} from "./day-close-reopened.js";
import { thisInstallation } from "./owed-receipts.js";
import { partyFamily, partyRevision } from "./parties.js";
import { finishTable, readFamilyBills } from "./party-close.js";
import { settledBillOwing } from "./settled-bill-payable.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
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
 * work is not cancelled, or those dishes could not come off the bill afterwards. Raises the alert
 * on it, and on one that owes nothing when given `takenOff`, the names of dishes just taken off.
 */
export async function leaveOwing(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  takenOff?: readonly string[],
): Promise<void> {
  const owed = await settledBillOwing(tx, billId);
  if (owed !== undefined || takenOff !== undefined)
    await raiseClosedAtDayEnd(tx, deps, cfg, billId, takenOff ?? [], owed);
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
  await leaveKitchen(tx, billId);
  await clearBillRequestIfPaid(tx, billId, deps.log);
}

/** Takes the bill's dishes off the kitchen's screens, and a Counter order off the waiting list. */
async function leaveKitchen(tx: Transaction, billId: string): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ collectedAt: nowIso() })
    .where(and(eq(workingOrders.id, billId), isNull(workingOrders.collectedAt)));
}

/** The printed bills still waiting for their money, opened before the business day began, or only
 * `billId`; never one left unpaid, one staff must still say was paid on the old box or not, or one
 * whose receipt another installation issued ({@link thisInstallation}). */
export async function dueUnpaid(
  tx: Transaction,
  rule: CloseOfDayRule,
  nodeId: string,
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
        not(LEFT_UNPAID(tx)),
        thisInstallation(nodeId),
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    );
  return rows.map(({ id }) => id);
}

/**
 * Closes the printed bill `billId` nobody finished paying: a dish never sent comes off its receipt
 * by the correction a reopened bill's close files, naming nobody; then it settles if it is paid, or
 * is left unpaid ({@link leaveOwing}). A cancelled one, its receipt already corrected to nothing,
 * settles with the money it holds set aside. An online order wanted on a later day is left alone.
 * Refuses while its money is moving. The caller undoes what a refusal leaves written.
 */
export async function closePrintedAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  if ((await dueUnpaid(tx, rule, cfg.nodeId, billId)).length === 0) return { kind: "not_due" };
  if (await isForLaterDay(tx, billId, rule)) return { kind: "not_due" };
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  await refuseMoneyMoving(tx, billId);
  await refuseWhileAdvanceCorrectionOpen(tx, billId);
  let takenOff: string[] = [];
  if ((await heldDishes(tx, billId)).size > 0) {
    await reopenForAdvance(tx, deps, billId, BY_DAY_CLOSE);
    await holdReceiptDiscountsAgain(tx, billId);
    takenOff = await readyForDayClose(tx, cfg, billId);
    await closeAndDeliverReopenedBill(tx, deps, cfg, billId, null, () => "day_close", undefined, {
      asked: false,
    });
  } else await settleClosedWithNoTill(tx, deps, cfg, billId, reading.instant.toISOString());
  await leaveOwing(tx, deps, cfg, billId, takenOff);
  await leaveKitchen(tx, billId);
  deps.log?.("info", "close_of_day.printed_closed", { workingOrderId: billId });
  return { kind: "printed_closed" };
}

/** The tables still taken, or only `partyId`, none of whose bills is still to close, was opened since
 * the business day began by its trusted time, or waits for staff to say if it was paid before. */
export function dueTables(tx: Transaction, rule: CloseOfDayRule, partyId?: string): string[] {
  const rows = tx.all<{ id: string }>(sql`select p.id from parties p where p.state = 'open'
    ${partyId === undefined ? sql`` : sql`and p.id = ${partyId}`}
    and exists (select 1 from working_orders w where w.party_id = p.id)
    and not exists (select 1 from working_orders w
      left join unpaid_departures u on u.working_order_id = w.id
      where w.party_id = p.id
      and (w.trusted_opened_at is null or w.trusted_opened_at >= ${rule.dayStartedAt.toISOString()}
        or (w.status in ('open', 'placed') and (w.before_restore = 1 or (u.id is null
          and (w.status = 'placed' or exists (select 1 from working_order_lines l
            where l.working_order_id = w.id)))))))`);
  return rows.map(({ id }) => id);
}

/** Frees the table of `partyId` ({@link dueTables}) as Finish table does, naming nobody; a paid bill
 * a refund left owing is left unpaid ({@link leaveOwing}). Refuses while money is moving on a bill
 * not left unpaid. */
export async function freeTableAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  partyId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  if (dueTables(tx, rule, partyId).length === 0) return { kind: "not_due" };
  const expectedEdits = [];
  for (const { id, status, leftUnpaid } of await readFamilyBills(
    tx,
    await partyFamily(tx, partyId),
  )) {
    if (status !== "abandoned" && !leftUnpaid) {
      await refuseMoneyMoving(tx, id);
      await leaveOwing(tx, deps, cfg, id);
    }
    await discardDayCloseDraft(tx, id);
    expectedEdits.push(await readBillEditState(tx, id));
  }
  const expectedPartyRevision = await partyRevision(tx, partyId);
  const by = { operatorId: null, dayCloseAt: nowIso() };
  await finishTable(tx, { partyId, expectedPartyRevision, expectedEdits, ...by });
  return { kind: "table_freed" };
}
