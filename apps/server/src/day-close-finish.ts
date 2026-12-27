import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { DAY_CLOSE_REASON } from "@waitron/adjustments";
import { nowIso, sales, workingOrders, type Transaction } from "@waitron/db";
import { centsToDecimal, saleId as brandSaleId } from "@waitron/shared";
import { reasonNameIn } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { closeAndDeliverReopenedBill } from "./bill-reopen-close.js";
import { reopenForAdvance } from "./bill-reopen.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import type { CloseOfDayDeps, CloseOfDayOutcome, CloseOfDayRule } from "./close-of-day.js";
import type { TakenOffDish } from "./closed-by-box.js";
import { recordClosedByBox } from "./day-close-alert.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import { cancelHeldDishes, heldDishes } from "./day-close-held.js";
import { notForLaterDay, refuseMoneyMoving, settleClosedWithNoTill } from "./day-close-reopened.js";
import { thisInstallation } from "./owed-receipts.js";
import { partyFamily, partyRevision } from "./parties.js";
import { finishTable, readFamilyBills } from "./party-close.js";
import { settledBillOwing } from "./settled-bill-payable.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { insertDeparture } from "./unpaid-departure.js";

/**
 * Marks the bill `billId`, which has its receipt, left unpaid for what it owes, naming nobody, and
 * takes its dishes off the kitchen's screens. Its kitchen work is not cancelled, or those dishes
 * could not come off the bill afterwards. Records that the box closed it ({@link recordClosedByBox}),
 * with the dishes `takenOff`; one that does not count (`counts`) is recorded only if it owes.
 */
export async function leaveOwing(
  tx: Transaction,
  deps: Pick<CloseOfDayDeps, "clock" | "log">,
  cfg: SaleOriginConfig,
  billId: string,
  takenOff: readonly TakenOffDish[],
  counts = true,
): Promise<void> {
  const owed = await settledBillOwing(tx, billId);
  if (counts || owed !== undefined) await recordClosedByBox(tx, deps, cfg, billId, takenOff);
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
 * `billId`; never one left unpaid, or one staff must still say was paid on the old box or not. */
export async function dueUnpaid(
  tx: Transaction,
  rule: CloseOfDayRule,
  nodeId: string,
  billId?: string,
): Promise<{ id: string; openedAt: string }[]> {
  const rows = await tx
    .select({ id: workingOrders.id, openedAt: workingOrders.trustedOpenedAt })
    .from(workingOrders)
    .innerJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .where(
      and(
        eq(workingOrders.status, "placed"),
        eq(workingOrders.beforeRestore, false),
        lt(workingOrders.trustedOpenedAt, rule.dayStartedAt.toISOString()),
        sql`not exists (select 1 from unpaid_departures where working_order_id = ${workingOrders.id})`,
        thisInstallation(nodeId),
        notForLaterDay(rule),
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    );
  return rows.map(({ id, openedAt }) => ({ id, openedAt: openedAt! }));
}

/**
 * Closes the printed bill `billId` nobody finished paying: a dish never sent comes off its receipt
 * by the correction a reopened bill's close files, naming nobody; then it settles if it is paid, or
 * is left unpaid ({@link leaveOwing}). A cancelled one, its receipt already corrected to nothing,
 * settles with the money it holds set aside. The caller undoes what a refusal leaves written.
 */
export async function closePrintedAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  const [due] = await dueUnpaid(tx, rule, cfg.nodeId, billId);
  if (due === undefined) return { kind: "not_due" };
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  await refuseMoneyMoving(tx, billId);
  await refuseWhileAdvanceCorrectionOpen(tx, billId);
  const basket = await discardDayCloseDraft(tx, billId);
  let takenOff: TakenOffDish[] = [];
  if ((await heldDishes(tx, billId)).size > 0) {
    await reopenForAdvance(tx, deps, billId, BY_DAY_CLOSE);
    await holdReceiptDiscountsAgain(tx, billId);
    takenOff = await cancelHeldDishes(tx, cfg, billId);
    await closeAndDeliverReopenedBill(tx, deps, cfg, billId, null, () => "day_close", undefined, {
      asked: false,
    });
  } else await settleClosedWithNoTill(tx, deps, cfg, billId, due.openedAt);
  await leaveOwing(tx, deps, cfg, billId, [...takenOff, ...basket]);
  await leaveKitchen(tx, billId);
  deps.log?.("info", "close_of_day.printed_closed", { workingOrderId: billId });
  return { kind: "printed_closed" };
}

/** The tables still taken, or only `partyId`, with no bill still to close or reopened, opened since
 * the business day began by its trusted time, or waiting for staff to say if it was paid before. */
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
            where l.working_order_id = w.id)
            or exists (select 1 from bill_reopenings r
              where r.working_order_id = w.id and r.closed_at is null)))))))`);
  return rows.map(({ id }) => id);
}

/** Frees the table of `partyId` ({@link dueTables}) as Finish table does, naming nobody; a paid bill
 * a refund left owing is left unpaid ({@link leaveOwing}). That bill counts as closed by the box, and so
 * does an open one with only an unsent basket, which this cancels; a bill closed before does not, even
 * when its basket is dropped. Refuses while money is moving on a bill not left unpaid. */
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
    const toFinish = status !== "abandoned" && !leftUnpaid;
    if (toFinish) await refuseMoneyMoving(tx, id);
    const basket = await discardDayCloseDraft(tx, id);
    const cancels = status === "open" && basket.length > 0;
    if (toFinish) await leaveOwing(tx, deps, cfg, id, basket, cancels);
    expectedEdits.push(await readBillEditState(tx, id));
  }
  const expectedPartyRevision = await partyRevision(tx, partyId);
  const by = { operatorId: null, dayCloseAt: nowIso() };
  await finishTable(tx, { partyId, expectedPartyRevision, expectedEdits, ...by });
  deps.log?.("info", "close_of_day.table_freed", { partyId });
  return { kind: "table_freed" };
}
