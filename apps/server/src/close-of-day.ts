import {
  and,
  count,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { withIssuanceTransaction } from "@waitron/core";
import {
  billPayments,
  billReopenings,
  nowIso,
  parties,
  readSettings,
  readVenueClock,
  workingOrderLines,
  withTransaction,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { codeOf } from "@waitron/server-kit";
import {
  businessDayAt,
  businessDayBounds,
  compareDecimal,
  decimal,
  decimalToCents,
  hasCode,
  isAppError,
  jobOrigin,
  type BusinessDayClock,
} from "@waitron/shared";
import { advancesWithin } from "./advances-within.js";
import { clockUnconfirmedRefusal } from "./bill-payment-failures.js";
import { readBillAdvances, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { billHasUnsent } from "./bill-unsent.js";
import { readBillEditState } from "./bill-editing.js";
import { excessPayments } from "./bill-overpaid.js";
import { closeAndDeliverReopenedBill } from "./bill-reopen-close.js";
import {
  latestHeldAcceptance,
  partPaymentTenders,
  settleEmptyBill,
  settlingPayments,
} from "./bill-payment-settlement.js";
import { isReopenedIn, reopenedColumn } from "./reopened-party-guard.js";
import {
  advancesTakenOff,
  billsHoldingMoney,
  readBillFigures,
  readHeld,
  stillOwedOf,
} from "./bill-payment-rows.js";
import { CANCELLED } from "./cancelled-bill.js";
import { issuedBillStanding, overpaidBy } from "./bill-payment-money.js";
import { queueDailyReportMail } from "./daily-report-mail.js";
import { tipOpenings } from "@waitron/workforce";
import { saveTipOpenings } from "./tip-shares.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import { pinnedAt } from "./issue-moment.js";
import type { JobDefinition } from "./job-runner.js";
import type { Logger } from "./logger.js";
import { VENUE_SERVICE } from "./modules.js";
import { closeParty, handOverFinishedBills, readFamilyOwing } from "./party-close.js";
import { bumpPartyRevision, partyFamily } from "./parties.js";
import { deliverDayCloseReceipt } from "./receipt-undelivered.js";
import { latestAcceptance } from "./sale-day.js";
import { readIssuedSales } from "./sale-due.js";
import { refuseSplitMoney } from "./split-after-print-money.js";
import { refuseBillPaymentInFlight, settleIssuedOrder } from "./till-sale.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import { handOverOrder, markOrderPlaced } from "./working-order-counter.js";
import { issueUnpaidInvoice, priceForIssuance } from "./working-order-invoice.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePendingItemsPayment } from "./working-order-edit-state.js";
import { unfiredDishes } from "./working-order-serving.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import { closePrintedAtClose, dueUnpaid, isForLaterDay, leaveOwing } from "./day-close-finish.js";
import { cancelHeldDishes } from "./day-close-held.js";
import {
  openedOrPaidSql,
  readyForDayClose,
  refuseMoneyMoving,
  setAside,
} from "./day-close-reopened.js";
import "./errors.js";

/** What "due" means for one call: bills counted as opened before `dayStartedAt` are due, and
 * `venueClock` places a bill's opening in its business day. */
export interface CloseOfDayRule {
  dayStartedAt: Date;
  venueClock: BusinessDayClock;
}

const ZERO = decimal("0.00");

/** The bill whose money `error` says is moving, which may not be the bill being closed; undefined for
 * any other failure. */
function moneyMovingOn(error: unknown): string | undefined {
  if (!isAppError(error)) return undefined;
  if (
    hasCode(error, "advance.correction_open") ||
    hasCode(error, "bill.refund_in_progress") ||
    hasCode(error, "order.payment_in_flight")
  )
    return error.params.workingOrderId;
  return undefined;
}

/** The reopened bill `error` leaves open for staff, and why; undefined for any other failure. It may
 * not be the bill being closed, but one that bill's dishes came from. */
function leftOpenBy(error: unknown): { workingOrderId: string; reason: string } | undefined {
  if (!isAppError(error)) return undefined;
  if (hasCode(error, "bill.dish_not_made")) return { ...error.params, reason: "dish_not_made" };
  if (hasCode(error, "bill.reopened")) return { ...error.params, reason: "reopened" };
  if (hasCode(error, "copied_bill.unanswered"))
    return { ...error.params, reason: "copied_bill_unanswered" };
  return undefined;
}

export type CloseOfDayOutcome =
  | { kind: "issued"; saleId: string }
  | { kind: "closed_empty" }
  | { kind: "reopened_closed" }
  | { kind: "printed_closed" }
  | { kind: "empty_ended" }
  | { kind: "not_due" }
  | { kind: "left_open"; reason: "unsent_dishes" };

export interface CloseOfDayDeps {
  admission: TradingAdmission;
  db: Database;
  backend: FiscalBackend;
  clock: TrustedClock;
  log?: Logger;
  /** {@link TillSaleDeps}'s: whether a corrected receipt can be emailed. */
  invoiceEmailAvailable?: TillSaleDeps["invoiceEmailAvailable"];
}

export function closeOfDayConfig(base: TradingContext): SaleOriginConfig {
  return { ...base, origin: jobOrigin("business_day_close") };
}

/**
 * Takes a bill's dishes never sent to the kitchen off it at the end of the business day, then issues
 * its ticket for the rest, paid or not, as Print the bill does, but sending nothing to the kitchen,
 * its receipt going by {@link deliverDayCloseReceipt}, and marks one that still owes left unpaid
 * ({@link leaveOwing}). A bill left with no dish ends, filing nothing. An online order wanted on a
 * later day is left alone. A bill below its advances is issued at 0.00, they taking off
 * no more than it comes to. Refuses while its money is moving. The caller undoes what a refusal
 * leaves written.
 */
export async function issueBillAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  const bill = await readDueBill(tx, billId, rule);
  if (bill === undefined || (await isForLaterDay(tx, billId, rule))) return { kind: "not_due" };
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  const settledAt = new Date(Date.parse(dayEndedAt(rule.venueClock, bill.openedAt)) - 1);
  await refuseBillPaymentInFlight(tx, billId, bill.status);
  await refuseMoneyMoving(tx, billId);
  const paidOnAccount = await readBillAdvances(tx, [billId]);
  if (paidOnAccount.credits.has(billId)) await refuseWhileAdvanceCorrectionOpen(tx, billId);
  const paid = await readHeld(tx, [billId], paidOnAccount);
  const takenOff = await cancelHeldDishes(tx, cfg, billId);
  const lines = await tx.$count(workingOrderLines, eq(workingOrderLines.workingOrderId, billId));
  const figures = await readBillFigures(tx, billId, paidOnAccount);
  const below = compareDecimal(figures.due, ZERO) < 0;
  const due = below ? ZERO : figures.due;
  const advances = below ? advancesWithin(paidOnAccount, billId, figures.meal) : paidOnAccount;
  const owed = stillOwedOf(paid, billId, due);
  const standing = issuedBillStanding(due, owed);
  const holdsNothing =
    settlingPayments(paid).length === 0 &&
    compareDecimal(advancesTakenOff(paidOnAccount, billId), ZERO) === 0;
  if (standing === "overpaid") {
    await setAside(tx, await excessPayments(tx, billId, paid, overpaidBy(owed)!));
  } else if (lines === 0 && holdsNothing && !takenOff && bill.partyId !== null) {
    return { kind: "not_due" };
  }
  if (lines === 0) {
    await discardDayCloseDraft(tx, billId);
    if (holdsNothing) await abandonBill(tx, billId);
    else await settleEmptyBill(tx, billId, settledAt.toISOString(), false, deps.log);
    await finishPaidBill(tx, cfg, billId, bill);
    return { kind: holdsNothing ? "empty_ended" : "closed_empty" };
  }

  // `closeOfDayEnd` dates a table bill and an overpaid Counter order.
  const mealEndedAt =
    bill.partyId === null && standing !== "overpaid"
      ? ((await latestAcceptance(
          tx,
          settlingPayments(paid).map(({ row }) => row),
        )) ?? dayEndedAt(rule.venueClock, bill.openedAt))
      : undefined;
  const atThePass = await unfiredDishes(tx, [billId]);
  const invoice = await priceForIssuance(
    tx,
    pinnedAt(deps.clock, reading),
    deps.backend,
    cfg,
    billId,
    { asked: false, advances, discounts: figures.discounts, mealEndedAt },
    deps.log,
  );
  const paidInFull = standing !== "owes";
  const total = invoice.priced.total;
  // Unlike Print the bill, a staged delivery that fails or cannot be reserved does not stop the
  // close: nobody is there to hand it to.
  const { saleId } = await issueUnpaidInvoice(tx, deps, cfg, invoice, bill.openedBy);
  if (bill.status === "open") await markOrderPlaced(tx, deps.clock, cfg, billId, bill.openedBy);
  await discardDayCloseDraft(tx, billId);
  if (paidInFull) {
    const tenders = partPaymentTenders(await readHeld(tx, [billId]));
    const atLastPayment = bill.partyId === null && standing === "nothing_owed";
    await settleIssuedOrder(
      tx,
      { workingOrderId: billId, saleId, paid: true, paidInFull: true },
      tenders,
      atLastPayment ? new Date(mealEndedAt!) : settledAt,
      deps.log,
    );
    await finishPaidBill(tx, cfg, billId, bill);
  } else if (decimalToCents(total) === 0) {
    await settleIssuedOrder(tx, { workingOrderId: billId, saleId }, [], settledAt, deps.log);
    if (bill.partyId === null) await finishPaidBill(tx, cfg, billId, bill);
  } else await leaveOwing(tx, cfg, billId, deps.log);
  if (paidInFull && atThePass.length > 0)
    await raiseDishesNotSent(
      tx,
      cfg,
      saleId,
      billId,
      { dishes: atThePass, atDayClose: true },
      reading.instant,
      deps.log,
    );
  // After the settlement: laid out before it, an overpaid bill's receipt leaves out the payment.
  await deliverDayCloseReceipt(tx, deps.backend, cfg, saleId, bill.openedBy);
  if (!paidInFull && bill.partyId !== null) await bumpPartyRevision(tx, bill.partyId);
  deps.log?.("info", "close_of_day.issued", { workingOrderId: billId, saleId });
  return { kind: "issued", saleId };
}

/**
 * Closes the bill `billId`, reopened before the business day began, naming nobody: files what
 * changed as one correction and delivers it ({@link closeAndDeliverReopenedBill}), then marks it left
 * unpaid if it owes ({@link leaveOwing}). Its table is left as it was. An online order wanted on a
 * later day is left alone. Refuses what {@link readyForDayClose} does.
 */
async function closeReopenedAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  if ((await dueReopenings(tx, rule, billId)).length === 0) return { kind: "not_due" };
  if (await isForLaterDay(tx, billId, rule)) return { kind: "not_due" };
  await readyForDayClose(tx, cfg, billId);
  await closeAndDeliverReopenedBill(tx, deps, cfg, billId, null, () => "day_close", undefined, {
    asked: false,
  });
  await leaveOwing(tx, cfg, billId, deps.log);
  deps.log?.("info", "close_of_day.reopened_closed", { workingOrderId: billId });
  return { kind: "reopened_closed" };
}

async function finishPaidBill(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
  bill: { partyId: string | null; openedBy: string | null; kitchenTicketed: boolean },
) {
  if (bill.partyId === null) {
    if (bill.kitchenTicketed) await handOverOrder(tx, cfg, billId);
    return;
  }
  const family = await partyFamily(tx, bill.partyId);
  const { bills, owes } = await readFamilyOwing(tx, family, billId);
  const empty = bills.filter((b) => b.status === "open" && b.lines === 0).map((b) => b.id);
  let ready =
    !owes &&
    !bills.some((b) => b.status === "placed") &&
    !(await billsHoldingMoney(tx, empty)).size;
  for (const id of empty) {
    if ((await billHasUnsent(tx, id)) || (await isReopenedIn(tx, null, id))) ready = false;
  }
  if (ready) {
    const edits = [];
    for (const b of bills) edits.push(await readBillEditState(tx, b.id));
    const dayCloseAt = nowIso();
    await closeParty(tx, bill.partyId, empty, bill.openedBy, undefined, edits, {
      dayCloseAt,
    });
    await handOverFinishedBills(tx, bill.partyId, undefined, dayCloseAt);
  }
  await bumpPartyRevision(tx, bill.partyId);
}

/**
 * The empty bills still open in finished tables, opened before the business day began, or only
 * `billId`. Finish table ends a table's empty bills and will not run on it again. Leaves out one that
 * is itself reopened or waits for staff to answer whether it was paid on the old box.
 */
async function emptyBillsOfFinishedTables(
  tx: Transaction,
  rule: CloseOfDayRule,
  billId?: string,
): Promise<string[]> {
  const rows = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .innerJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(
      and(
        eq(parties.state, "closed"),
        eq(workingOrders.status, "open"),
        eq(workingOrders.beforeRestore, false),
        lt(workingOrders.trustedOpenedAt, rule.dayStartedAt.toISOString()),
        not(reopenedColumn),
        notExists(
          tx
            .select({ id: workingOrderLines.id })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, workingOrders.id)),
        ),
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    )
    .orderBy(sql`${workingOrders}.rowid`);
  return rows.map(({ id }) => id);
}

/** Ends the bill `billId` of {@link emptyBillsOfFinishedTables}, its table left as it was, unless it
 * has an unsent basket, holds money or has any still moving. */
async function endEmptyBillAtClose(
  tx: Transaction,
  _deps: CloseOfDayDeps,
  _cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  if ((await emptyBillsOfFinishedTables(tx, rule, billId)).length === 0) return { kind: "not_due" };
  if (await billHasUnsent(tx, billId)) return { kind: "left_open", reason: "unsent_dishes" };
  if ((await billsHoldingMoney(tx, [billId])).has(billId)) return { kind: "not_due" };
  try {
    await refuseSplitMoney(tx, billId);
    await refusePendingItemsPayment(tx, [billId]);
  } catch (error) {
    // Not thrown, which holds back the daily report: an empty bill has nothing to report.
    if (moneyMovingOn(error) !== undefined) return { kind: "not_due" };
    throw error;
  }
  await abandonBill(tx, billId);
  return { kind: "empty_ended" };
}

async function abandonBill(tx: Transaction, billId: string): Promise<void> {
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
}

/** A function: imports run in a loop here, and `CANCELLED` may not be set yet as this file loads. */
const unfinished = () =>
  and(
    inArray(workingOrders.status, ["open", "placed"]),
    eq(workingOrders.beforeRestore, false),
    not(CANCELLED),
  );

/** What the day close may take: {@link closeCandidate}'s and every unfinished Counter order. */
function dueCandidate(tx: Transaction) {
  return or(closeCandidate(tx), and(unfinished(), isNull(workingOrders.partyId)));
}

function closeCandidate(tx: Transaction) {
  return and(
    unfinished(),
    or(
      and(
        isNotNull(workingOrders.partyId),
        exists(
          tx
            .select({ id: workingOrderLines.id })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, workingOrders.id)),
        ),
      ),
      exists(
        tx
          .select({ id: billPayments.id })
          .from(billPayments)
          .where(
            and(
              eq(billPayments.workingOrderId, workingOrders.id),
              eq(billPayments.state, "received"),
              or(gt(billPayments.applied, 0), gt(billPayments.held, 0)),
            ),
          ),
      ),
      // A Counter order sent from the Counter, or sent at a table and then moved there.
      and(
        isNull(workingOrders.partyId),
        or(
          eq(workingOrders.status, "placed"),
          eq(workingOrders.kitchenTicketed, true),
          exists(
            tx
              .select({ id: workingOrderLines.id })
              .from(workingOrderLines)
              .where(
                and(
                  eq(workingOrderLines.workingOrderId, workingOrders.id),
                  isNotNull(workingOrderLines.sentAt),
                ),
              ),
          ),
        ),
      ),
    ),
  );
}

async function readCloseableBill(tx: Transaction, billId: string, candidate = closeCandidate(tx)) {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      partyId: workingOrders.partyId,
      openedAt: workingOrders.trustedOpenedAt,
      kitchenTicketed: workingOrders.kitchenTicketed,
      openedBy: openedOrPaidSql,
      lines: count(workingOrderLines.id),
    })
    .from(workingOrders)
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(and(eq(workingOrders.id, billId), candidate))
    .groupBy(workingOrders.id);
  if (bill === undefined || bill.openedAt === null) return undefined;
  return {
    status: bill.status,
    partyId: bill.partyId,
    lines: bill.lines,
    kitchenTicketed: bill.kitchenTicketed,
    openedBy: bill.openedBy,
    openedAt: bill.openedAt,
  };
}

/** {@link readCloseableBill}'s bill when it is due under `rule`. */
async function readDueBill(tx: Transaction, billId: string, rule: CloseOfDayRule) {
  const bill = await readCloseableBill(tx, billId, dueCandidate(tx));
  return bill !== undefined && (await isDue(tx, billId, bill.openedAt, rule)) ? bill : undefined;
}

/** Opened before the day began, and with no sale yet. */
async function isDue(
  tx: Transaction,
  billId: string,
  openedAt: string,
  rule: CloseOfDayRule,
): Promise<boolean> {
  return openedInDueSpan(openedAt, rule) && !(await readIssuedSales(tx, [billId])).has(billId);
}

/**
 * The end of the business day `billId` was opened in, when that day has ended by `issuedAt` and the
 * close counts the bill as due ({@link readDueBill}): the latest moment its meal can have ended.
 * Undefined otherwise, and for a Counter order with no overpayment set aside.
 */
export async function closeOfDayEnd(
  tx: Transaction,
  billId: string,
  issuedAt: Date,
): Promise<string | undefined> {
  const bill = await readCloseableBill(tx, billId);
  if (bill === undefined) return undefined;
  if (
    bill.partyId === null &&
    !(await tx
      .select({ id: billPayments.id })
      .from(billPayments)
      .where(and(eq(billPayments.workingOrderId, billId), gt(billPayments.held, 0)))
      .get())
  )
    return undefined;
  return dueDayEnd(tx, billId, bill.openedAt, issuedAt);
}

/** The date of a Counter order closed after its money was taken: when the last of it was accepted,
 * or, for one holding none, the day's end when {@link dueDayEnd} finds one at `now`. */
export async function datedLate(
  tx: Transaction,
  billId: string,
  partyId: string | null,
  now: Date,
): Promise<{ datedByLatestAcceptance?: true; mealEndedBy?: string }> {
  if (partyId !== null) return {};
  if ((await latestHeldAcceptance(tx, billId)) !== undefined)
    return { datedByLatestAcceptance: true };
  const order = await readCloseableBill(tx, billId);
  if (order === undefined) return {};
  const mealEndedBy = await dueDayEnd(tx, billId, order.openedAt, now);
  return mealEndedBy === undefined ? {} : { mealEndedBy };
}

async function dueDayEnd(
  tx: Transaction,
  billId: string,
  openedAt: string,
  issuedAt: Date,
): Promise<string | undefined> {
  const venueClock = await readVenueClock(tx);
  const rule = { dayStartedAt: dayStartAt(venueClock, issuedAt), venueClock };
  if (!(await isDue(tx, billId, openedAt, rule))) return undefined;
  return dayEndedAt(venueClock, openedAt);
}

/** The start of the business day `at` falls in. */
function dayStartAt(venueClock: BusinessDayClock, at: Date): Date {
  return new Date(businessDayBounds(venueClock, businessDayAt(venueClock, at)).startAt);
}

/** The end of the business day the bill was opened in. */
function dayEndedAt(venueClock: BusinessDayClock, openedAt: string): string {
  return businessDayBounds(venueClock, businessDayAt(venueClock, new Date(openedAt))).endAt;
}

/** Before the day began, counted from the bill's trusted opening time; a bill with none yet is
 * never due. */
function openedInDueSpan(trustedOpenedAt: string | null, rule: CloseOfDayRule): boolean {
  return trustedOpenedAt !== null && Date.parse(trustedOpenedAt) < rule.dayStartedAt.getTime();
}

/** Bills that look due under `rule`; `issueBillAtClose` checks each again in its own
 * transaction. */
async function dueBills(tx: Transaction, rule: CloseOfDayRule): Promise<string[]> {
  const rows = await tx
    .select({ id: workingOrders.id, openedAt: workingOrders.trustedOpenedAt })
    .from(workingOrders)
    .where(dueCandidate(tx))
    .orderBy(sql`${workingOrders}.rowid`);
  const issuedSales = await readIssuedSales(
    tx,
    rows.map((row) => row.id),
  );
  return rows
    .filter((row) => !issuedSales.has(row.id) && openedInDueSpan(row.openedAt, rule))
    .map((row) => row.id);
}

/** The bills still reopened that were reopened before the business day began, oldest reopening
 * first, or only `billId`; never one still waiting for staff to answer whether it was paid on the
 * old box. */
async function dueReopenings(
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
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    )
    .orderBy(sql`${billReopenings}.rowid`);
  return rows.map(({ id }) => id);
}

const UNTRUSTED = (nodeId: string) =>
  and(
    eq(workingOrders.nodeId, nodeId),
    isNull(workingOrders.trustedOpenedAt),
    inArray(workingOrders.status, ["open", "placed"]),
  );

/** Whether a bill above row `afterRow` still needs a trusted opening time, and the highest row,
 * read in one statement and without the write lock. */
function untrustedAbove(db: Database, nodeId: string, afterRow: number) {
  const [row] = db.all<{ top: number | null; pending: number }>(sql`
    select
      (select max(rowid) from working_orders) as top,
      exists (
        select 1 from ${workingOrders}
        where rowid > ${afterRow} and ${UNTRUSTED(nodeId)}
      ) as pending
  `);
  return { top: row?.top ?? 0, pending: row?.pending === 1 };
}

/** Gives this node's open bills that were opened while the time was unconfirmed `releasedAt`, the
 * trusted clock's reading when the hold ended, as their trusted opening time. */
async function stampReleasedBills(tx: Transaction, nodeId: string, releasedAt: Date) {
  await tx
    .update(workingOrders)
    .set({ trustedOpenedAt: releasedAt.toISOString() })
    .where(UNTRUSTED(nodeId));
}

/** The ids of the money moving on bill `billId`: its pending payments and refunds and its advances'
 * open corrections. A bill with none of these, such as one with a charge no sale records, answers
 * its own id. */
function moneyUnderWay(db: Database, billId: string): string[] {
  const paid = sql`(select id from bill_payments where working_order_id = ${billId})`;
  const rows = db.all<{ id: string }>(sql`
    select id from bill_payments where working_order_id = ${billId} and state = 'pending'
    union all select id from refunds where state = 'pending' and (bill_payment_id in ${paid}
      or tender_id in (select id from tenders where bill_payment_id in ${paid}))
    union all select c.id from invoice_corrections c join bill_advances a
      on a.advance_sale_id = c.original_sale_id where c.state = 'open' and a.bill_payment_id in ${paid}`);
  return rows.length > 0 ? rows.map(({ id }) => id) : [billId];
}

/** How long after each day's end a bill that cannot be closed holds back that day's report, and how
 * long every look must find the same money under way on a bill before it is called stuck. */
export const STUCK_AFTER_MS = 3_600_000;

export interface CloseOfDayJobDeps extends CloseOfDayDeps {
  /** Set by each look that tries every bill: the ids of those whose close failed, that wait on
   * another bill left open, or where one payment, refund or correction has been under way for
   * `STUCK_AFTER_MS` of looks. */
  stuckBills: { current: readonly string[] };
  cfg: TradingContext;
  log: Logger;
  selling: { mode: () => string; role: () => string; fenced: () => boolean };
  clockUnconfirmed: () => boolean;
  /** Grows each time a hold `clockUnconfirmed` covers begins, so a hold between two looks is seen. */
  clockHoldsBegun: () => number;
  /** The trusted clock's reading when the latest hold ended, set as the gate opens; null when
   * unknown, and the pass's own reading stands in. */
  clockReleasedAt: () => Date | null;
}

const LOOK_MS = 60_000;

/**
 * Each minute, closes through `closeReopenedAtClose` the bills still reopened after the business day
 * they were reopened in ended, then issues through `issueBillAtClose` the eligible bills still open
 * after the one they were opened in ended, then ends through `endEmptyBillAtClose` the empty bills
 * left in finished tables, then closes through `closePrintedAtClose` the printed bills nobody
 * finished paying. The bill query runs on the first look, once a day's end
 * has passed since the last, when the clock gate lets go, and after a look that left work for later.
 */
export function closeOfDayJob(deps: CloseOfDayJobDeps): JobDefinition {
  const cfg = closeOfDayConfig(deps.cfg);
  // A start may have waited for its time, and an earlier process may have stopped before its
  // release stamp.
  let held = true;
  let holdsSeen: number | undefined;
  // Rows up to here held no bill needing a stamp when last read. A bill whose transaction read the
  // gate holding but committed after that read has a higher row, as writes take turns.
  let scannedUpTo = 0;
  let queryAgain = true;
  let queriedDayStart = 0;
  /** Since when each look has found a payment, refund or correction under way, by its own id: a bill
   * left open on purpose may take one ordinary payment after another. */
  let movingSince = new Map<string, number>();
  // What was logged as left open since `leftOpenDay` began: a look may repeat each minute.
  let leftOpenDay = 0;
  const leftOpenLogged = new Set<string>();

  function applies(): boolean {
    return (
      deps.selling.mode() === "primary" &&
      deps.selling.role() === "primary" &&
      !deps.selling.fenced()
    );
  }

  /** Why the pass must stop before its next bill: `holds` is the count the pass read at its start,
   * and its cutoff is only good while no hold has begun since. */
  function stopBeforeBill(holds: number, signal: AbortSignal): "hold" | "stepdown" | undefined {
    if (deps.clockUnconfirmed() || deps.clockHoldsBegun() !== holds) return "hold";
    if (signal.aborted || !applies()) return "stepdown";
    return undefined;
  }

  /** Each bill to close, and how. The printed ones are read last when a reopened bill is due: closing
   * it can leave another it closed first printed and owing. */
  async function* dueWork(rule: CloseOfDayRule) {
    const printed = async (tx: Transaction) =>
      (await dueUnpaid(tx, rule)).map((billId) => ({ billId, finish: closePrintedAtClose }));
    try {
      const { reopened, work } = await withTransaction(deps.db, async (tx) => {
        const reopened = await dueReopenings(tx, rule);
        return {
          reopened,
          work: [
            ...reopened.map((billId) => ({ billId, finish: closeReopenedAtClose })),
            ...(await dueBills(tx, rule)).map((billId) => ({ billId, finish: issueBillAtClose })),
            ...(await emptyBillsOfFinishedTables(tx, rule)).map((billId) => ({
              billId,
              finish: endEmptyBillAtClose,
            })),
            ...(reopened.length === 0 ? await printed(tx) : []),
          ],
        };
      });
      yield* work;
      if (reopened.length > 0) yield* await withTransaction(deps.db, printed);
    } catch (error) {
      queryAgain = true;
      throw error;
    }
  }

  /** What failed, and whether the look ended before trying every bill. */
  async function issueDue(
    rule: CloseOfDayRule,
    holds: number,
    signal: AbortSignal,
    at: number,
    cardsOnly: boolean,
  ) {
    let copied: { billId: string; id: string }[];
    try {
      copied = deps.db.all<{ billId: string; id: string }>(sql`
        select w.id as billId, b.id
        from bill_payments b
        join payments p on p.bill_payment_id = b.id
        join working_orders w on w.id = b.working_order_id
        left join bill_reopenings r on r.working_order_id = w.id and r.closed_at is null
        where b.state = 'pending' and (p.state in ('attempting','initiated')
            or (p.state='failed' and p.resolution_outcome is null))
          and w.before_restore = 1 and w.status in ('open','placed')
          and coalesce(r.reopened_at, w.trusted_opened_at) < ${rule.dayStartedAt.toISOString()}
          and exists (select 1 from handover_activations a
            where a.scenario = 'emergency' and a.source_node_id = p.node_id)
        order by w.rowid`);
    } catch (error) {
      if (!cardsOnly) queryAgain = true;
      throw error;
    }
    const failures: unknown[] = [];
    const stuck: string[] = [];
    const unfinished: string[] = [];
    const moving = new Map<string, number>();
    const closeFailed = (billId: string, error: unknown) => {
      const errorCode = codeOf(error);
      deps.log("warn", "close_of_day.issue_failed", { workingOrderId: billId, errorCode });
      unfinished.push(billId);
      stuck.push(billId);
      failures.push(error);
    };
    const observe = (billId: string, id: string) => {
      const since = movingSince.get(id) ?? at;
      moving.set(id, since);
      if (at - since >= STUCK_AFTER_MS) stuck.push(billId);
    };
    // A copied bill needs the same hour of checks but never holds up a report.
    for (const { billId, id } of copied) observe(billId, id);
    const waitForMoney = (billId: string, moneyOn = billId) => {
      let underWay: string[];
      try {
        underWay = moneyUnderWay(deps.db, moneyOn);
      } catch (error) {
        closeFailed(billId, error);
        return;
      }
      queryAgain = true;
      unfinished.push(billId);
      for (const id of underWay) observe(billId, id);
    };
    for await (const { billId, finish } of cardsOnly ? [] : dueWork(rule)) {
      let stop = stopBeforeBill(holds, signal);
      try {
        if (stop === undefined) {
          // Checked again under the write lock: a hold or a stepdown may have begun while this
          // waited for it.
          await withIssuanceTransaction(
            deps.db,
            async (tx) => {
              stop = stopBeforeBill(holds, signal);
              if (stop !== undefined) return null;
              return finish(tx, deps, cfg, billId, rule);
            },
            deps.log,
          );
        }
      } catch (error) {
        if (clockUnconfirmedRefusal(error)) {
          endUntilRelease();
          return { failures, cutShort: true };
        }
        if (codeOf(error) === "venue.time_zone_not_ready") {
          queryAgain = true;
          return { failures, cutShort: true };
        }
        const moneyOn = moneyMovingOn(error);
        if (moneyOn !== undefined) {
          waitForMoney(billId, moneyOn);
          continue;
        }
        const left = leftOpenBy(error);
        if (left !== undefined) {
          logLeftOpen(left, rule);
          if (left.workingOrderId !== billId) {
            unfinished.push(billId);
            stuck.push(billId);
            queryAgain = true;
          }
          continue;
        }
        closeFailed(billId, error);
      }
      if (stop === "hold") {
        endUntilRelease();
        return { failures, cutShort: true };
      }
      if (stop === "stepdown") {
        queryAgain = true;
        return { failures, cutShort: true };
      }
    }
    if (failures.length > 0) queryAgain = true;
    movingSince = moving;
    deps.stuckBills.current = stuck;
    return { failures, unfinished, cutShort: false };
  }

  function logLeftOpen(left: { workingOrderId: string; reason: string }, rule: CloseOfDayRule) {
    if (rule.dayStartedAt.getTime() !== leftOpenDay) {
      leftOpenDay = rule.dayStartedAt.getTime();
      leftOpenLogged.clear();
    }
    const key = `${left.workingOrderId} ${left.reason}`;
    if (leftOpenLogged.has(key)) return;
    leftOpenLogged.add(key);
    deps.log("info", "close_of_day.left_open", left);
  }

  function endUntilRelease(): void {
    held = true;
    queryAgain = true;
  }

  return {
    name: "bills.close_of_day",
    applies,
    wakeOn: ["day_cutover_changes", "settings.business_day"],
    // The pass reads the trusted clock; the runner sleeps on the wall clock.
    minSleepMs: 500,
    maxSleepMs: LOOK_MS,
    backoff: { firstMs: 5_000, maxMs: 300_000 },
    async pass({ signal }) {
      const holds = deps.clockHoldsBegun();
      if (deps.clockUnconfirmed()) {
        held = true;
        return { nextDueAt: null };
      }
      if (holds !== holdsSeen) held = true;
      holdsSeen = holds;
      const reading = deps.clock.now().instant;
      const scan = untrustedAbove(deps.db, cfg.nodeId, scannedUpTo);
      if (scan.pending) {
        // Checked again under the write lock: a hold begun since the count was read may have
        // opened bills after the release read here, so the stamp waits for that hold's own.
        const stop = await withTransaction(deps.db, async (tx) => {
          const before = stopBeforeBill(holds, signal);
          if (before === undefined)
            await stampReleasedBills(tx, cfg.nodeId, deps.clockReleasedAt() ?? reading);
          return before;
        });
        if (stop === "hold") held = true;
        if (stop !== undefined) return { nextDueAt: null };
        queryAgain = true;
      }
      scannedUpTo = scan.top;
      if (held) {
        held = false;
        queryAgain = true;
      }
      const venueClock = await readVenueClock(deps.db);
      const dayStartedAt = dayStartAt(venueClock, reading);
      // Watching a switched card must not issue a bill staff have since returned to service.
      const cardsOnly = !queryAgain && dayStartedAt.getTime() <= queriedDayStart;
      if (cardsOnly && movingSince.size === 0) return { nextDueAt: null };
      queryAgain = false;
      queriedDayStart = dayStartedAt.getTime();
      const rule = { dayStartedAt, venueClock };
      const at = reading.getTime();
      const { failures, cutShort, unfinished } = await issueDue(rule, holds, signal, at, cardsOnly);
      const late = at - queriedDayStart >= STUCK_AFTER_MS;
      const end = () => {
        if (failures.length > 0) throw failures[0];
        return { nextDueAt: null };
      };
      if (cardsOnly || cutShort || (queryAgain && !late)) return end();
      try {
        const { doc } = await readSettings(deps.db, DAILY_REPORT_MAIL_SETTINGS);
        const businessDay = businessDayAt(venueClock, new Date(queriedDayStart - 1));
        const saved = await deps.db
          .select({ day: tipOpenings.businessDay })
          .from(tipOpenings)
          .where(eq(tipOpenings.businessDay, businessDay))
          .get();
        if (saved && !doc.enabled) return end();
        await withTransaction(deps.db, async (tx) => {
          if (stopBeforeBill(holds, signal) !== undefined) {
            queryAgain = true;
            return;
          }
          if (!saved) await saveTipOpenings(tx, venueClock, businessDay);
          if (doc.enabled) await queueDailyReportMail(tx, businessDay, reading, unfinished);
        });
      } catch (error) {
        queryAgain = true;
        throw error;
      }
      return end();
    },
  };
}
