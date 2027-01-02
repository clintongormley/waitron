import { and, eq, exists, gt, inArray, isNotNull, isNull, lt, not, or, sql } from "drizzle-orm";
import { withIssuanceTransaction } from "@waitron/core";
import {
  billPayments,
  dayReports,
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
import { endKitchenPaperBefore } from "@waitron/printing";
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
import { excessPayments } from "./bill-overpaid.js";
import { closeAndDeliverReopenedBill, correctAdvances } from "./bill-reopen-close.js";
import { billsWithFoundRefund } from "./late-deposit-refund.js";
import { billsTakingOffTooMuch, correctReceiptTakingOffTooMuch } from "./copied-bill-return.js";
import {
  latestHeldAcceptance,
  partPaymentTenders,
  settleEmptyBill,
  settlingPayments,
} from "./bill-payment-settlement.js";
import {
  advancesTakenOff,
  heldBookingPayments,
  readBillFigures,
  readHeld,
  stillOwedOf,
} from "./bill-payment-rows.js";
import { CANCELLED } from "./cancelled-bill.js";
import { issuedBillStanding, overpaidBy } from "./bill-payment-money.js";
import { queueDailyReportMail } from "./daily-report-mail.js";
import { saveTipOpenings } from "./tip-shares.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { pinnedAt } from "./issue-moment.js";
import type { JobDefinition } from "./job-runner.js";
import type { Logger } from "./logger.js";
import { abandonBill } from "./settle-empty-bill.js";
import { handOverFinishedBills } from "./party-close.js";
import { bumpPartyRevision } from "./parties.js";
import { deliverDayCloseReceipt } from "./receipt-undelivered.js";
import { bookedMealEnd, latestAcceptance } from "./sale-day.js";
import { readIssuedSales } from "./sale-due.js";
import { refuseBillPaymentInFlight, settleIssuedOrder } from "./till-sale.js";
import { sentCounterOrderWithoutReceipt } from "./sent-order-open.js";
import { servedOrCharged } from "./served-dishes.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import { handOverOrder, markOrderPlaced } from "./working-order-counter.js";
import { issueUnpaidInvoice, priceForIssuance } from "./working-order-invoice.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import {
  closePrintedAtClose,
  dueTables,
  dueUnpaid,
  freeTableAtClose,
  leaveOwing,
} from "./day-close-finish.js";
import { cancelHeldDishes } from "./day-close-held.js";
import {
  dayStartAt,
  dueReopenings,
  notForLaterDay,
  openedOrPaidBy,
  openedOrPaidSql,
  readyForDayClose,
  refuseMoneyMoving,
  setAside,
  setTipsAside,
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
  return undefined;
}

export type CloseOfDayOutcome =
  | { kind: "issued"; saleId: string }
  | { kind: "closed_empty" }
  | { kind: "reopened_closed" }
  | { kind: "printed_closed" }
  | { kind: "empty_ended" }
  | { kind: "table_freed" }
  | { kind: "not_due" };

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
 * Takes a bill's dishes never sent to the kitchen off it at the end of the business day, every
 * unserved dish when it holds no money, then issues its ticket for the rest, paid or not, as Print
 * the bill does, but sending nothing to the kitchen, its receipt going by
 * {@link deliverDayCloseReceipt}, and marks one that still owes left unpaid ({@link leaveOwing}). A bill left with nothing to charge files nothing: its unsent basket is
 * discarded and it ends, or settles when it holds money or a tip. A bill below its advances is
 * issued at 0.00, they taking off no more than it comes to. Refuses while its money is moving. The
 * caller undoes what a refusal leaves written.
 */
export async function issueBillAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  const bill = await readDueBill(tx, billId, rule);
  if (bill === undefined) return { kind: "not_due" };
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  const settledAt = new Date(Date.parse(dayEndedAt(rule.venueClock, bill.openedAt)) - 1);
  await refuseBillPaymentInFlight(tx, billId, bill.status);
  await refuseMoneyMoving(tx, billId);
  const paidOnAccount = await readBillAdvances(tx, [billId]);
  if (paidOnAccount.credits.has(billId)) await refuseWhileAdvanceCorrectionOpen(tx, billId);
  const paid = await readHeld(tx, [billId], paidOnAccount);
  const holdsNothing =
    settlingPayments(paid).length === 0 &&
    compareDecimal(advancesTakenOff(paidOnAccount, billId), ZERO) === 0;
  // The database keeps every dish on an order placed at the Counter and since moved to a table.
  const canTakeOff =
    bill.status === "open" || (await sentCounterOrderWithoutReceipt(tx, billId, bill));
  const charged = holdsNothing ? await servedOrCharged(tx, billId) : undefined;
  const takenOff = await cancelHeldDishes(tx, cfg, billId, canTakeOff ? charged : undefined);
  const lines =
    charged?.length ??
    (await tx.$count(workingOrderLines, eq(workingOrderLines.workingOrderId, billId)));
  const figures = await readBillFigures(tx, billId, paidOnAccount);
  const below = compareDecimal(figures.due, ZERO) < 0;
  const due = below ? ZERO : figures.due;
  const advances = below ? advancesWithin(paidOnAccount, billId, figures.meal) : paidOnAccount;
  const owed = stillOwedOf(paid, billId, due);
  const standing = issuedBillStanding(due, owed);
  if (standing === "overpaid") {
    await setAside(tx, await excessPayments(tx, billId, paid, overpaidBy(owed)!));
  }
  if (lines === 0) {
    await setTipsAside(tx, billId);
    takenOff.push(...(await discardDayCloseDraft(tx, billId)));
    if (holdsNothing) await abandonBill(tx, billId);
    else await settleEmptyBill(tx, billId, settledAt.toISOString(), false, deps.log);
    if (!holdsNothing || bill.partyId !== null) await finishPaidBill(tx, cfg, billId, bill);
    const counts = !holdsNothing || everOrdered(tx, billId);
    if (counts) await leaveOwing(tx, deps, cfg, billId, takenOff);
    const kind = holdsNothing ? "empty_ended" : "closed_empty";
    deps.log?.("info", "close_of_day.ended", { workingOrderId: billId, kind });
    return { kind };
  }

  const bookingPayments = heldBookingPayments(paid.held);
  const counter = bill.partyId === null && standing !== "overpaid";
  const paidByBooking = bookingPayments.length > 0 && !below && compareDecimal(owed, ZERO) === 0;
  const received = settlingPayments(paid)
    .concat(bookingPayments)
    .map(({ row }) => row);
  const mealEndedAt =
    counter || paidByBooking
      ? ((await (counter ? latestAcceptance(tx, received) : bookedMealEnd(tx, billId, received))) ??
        dayEndedAt(rule.venueClock, bill.openedAt))
      : undefined;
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
  takenOff.push(...(await discardDayCloseDraft(tx, billId)));
  if (paidInFull) {
    const tenders = partPaymentTenders(await readHeld(tx, [billId]));
    const atLastPayment = bill.partyId === null && standing === "nothing_owed";
    await settleIssuedOrder(
      tx,
      { workingOrderId: billId, saleId, paid: true },
      tenders,
      atLastPayment ? new Date(mealEndedAt!) : settledAt,
      deps.log,
    );
    await finishPaidBill(tx, cfg, billId, bill);
  } else if (decimalToCents(total) === 0) {
    await settleIssuedOrder(tx, { workingOrderId: billId, saleId }, [], settledAt, deps.log);
    if (bill.partyId === null) await finishPaidBill(tx, cfg, billId, bill);
  }
  await leaveOwing(tx, deps, cfg, billId, takenOff);
  // After the settlement: laid out before it, an overpaid bill's receipt leaves out the payment.
  await deliverDayCloseReceipt(tx, deps.backend, cfg, saleId, bill.openedBy);
  if (!paidInFull && bill.partyId !== null) await bumpPartyRevision(tx, bill.partyId);
  deps.log?.("info", "close_of_day.issued", { workingOrderId: billId, saleId });
  return { kind: "issued", saleId };
}

/**
 * Closes the bill `billId`, reopened before the business day began, naming nobody: files what
 * changed, then any waiting customer's documents ({@link closeAndDeliverReopenedBill}), then marks it
 * left unpaid if it owes ({@link leaveOwing}). Its table is left as it was. An online order wanted on
 * a later day is left alone. Refuses what {@link readyForDayClose} does.
 */
async function closeReopenedAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
  rule: CloseOfDayRule,
): Promise<CloseOfDayOutcome> {
  if ((await dueReopenings(tx, rule, billId)).length === 0) return { kind: "not_due" };
  const takenOff = await readyForDayClose(tx, cfg, billId);
  await closeAndDeliverReopenedBill(tx, deps, cfg, billId, null, () => "day_close", undefined, {
    asked: false,
  });
  await leaveOwing(tx, deps, cfg, billId, takenOff);
  deps.log?.("info", "close_of_day.reopened_closed", { workingOrderId: billId });
  return { kind: "reopened_closed" };
}

/** Corrects the advances of `billId` for money found back at the card provider, in the name
 * {@link openedOrPaidBy} answers, else {@link lastTookDishOff}; with nobody to name, its alert is
 * all there is. */
async function correctFoundAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<CloseOfDayOutcome> {
  await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
  await refuseMoneyMoving(tx, billId);
  await refuseWhileAdvanceCorrectionOpen(tx, billId);
  const named = (await openedOrPaidBy(tx, billId)) ?? lastTookDishOff(tx, billId);
  if (named !== null) await correctAdvances(tx, deps, cfg, billId, null, named);
  return { kind: "not_due" };
}

/** The member of staff who last cancelled a dish on the bill or moved one to another bill. */
function lastTookDishOff(tx: Transaction, billId: string): string | null {
  const last = tx.get<{ by: string }>(sql`select actor_id as by from order_events
    where from_order_id = ${billId} and kind like 'dish.%' and actor_id is not null
    order by at desc, rowid desc limit 1`);
  return last?.by ?? null;
}

/** Corrects the receipt of `billId` that could not be when the old box's records came back. */
async function correctAtClose(
  tx: Transaction,
  deps: CloseOfDayDeps,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<CloseOfDayOutcome> {
  for (const id of billsTakingOffTooMuch(tx, billId))
    await correctReceiptTakingOffTooMuch(tx, deps, cfg, id);
  return { kind: "not_due" };
}

async function finishPaidBill(
  tx: Transaction,
  cfg: SaleOriginConfig,
  billId: string,
  bill: { partyId: string | null; kitchenTicketed: boolean },
) {
  if (bill.partyId === null) {
    if (bill.kitchenTicketed) await handOverOrder(tx, cfg, billId);
    return;
  }
  const [party] = await tx
    .select({ state: parties.state })
    .from(parties)
    .where(eq(parties.id, bill.partyId));
  if (party!.state === "closed") await handOverFinishedBills(tx, bill.partyId, undefined, nowIso());
  await bumpPartyRevision(tx, bill.partyId);
}

/** Whether anybody ordered or typed a dish on the bill, though none is left on it. */
function everOrdered(tx: Transaction, billId: string): boolean {
  return (
    tx.get<{ ordered: number }>(sql`select
    exists (select 1 from order_events where from_order_id = ${billId})
    or exists (select 1 from order_amendments where working_order_id = ${billId})
    or exists (select 1 from working_orders w join order_drafts d on d.party_id = w.party_id
      where w.id = ${billId} and d.bill_id = w.id) as ordered`)!.ordered === 1
  );
}

/** Never a cancelled bill with a dish on it, which would be issued a receipt. A function: imports run
 * in a loop here, and `CANCELLED` may not be set yet as this file loads. */
const unfinished = (tx: Transaction) =>
  and(
    inArray(workingOrders.status, ["open", "placed"]),
    eq(workingOrders.beforeRestore, false),
    or(not(CANCELLED), not(hasDish(tx))),
  );

const hasDish = (tx: Transaction) =>
  exists(
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, workingOrders.id)),
  );

/** Every unfinished bill, but an online order for a later day and a bill whose receipt the box this
 * one took over from issued since the last copy. */
function dueCandidate(tx: Transaction, rule: CloseOfDayRule) {
  return and(
    notForLaterDay(rule),
    unfinished(tx),
    sql`not exists (select 1 from returned_sale_bills where working_order_id = ${workingOrders.id})`,
  );
}

/** An unfinished table bill with a dish on it, or any unfinished bill that received money still
 * applied to it or set aside. */
function closeCandidate(tx: Transaction) {
  return and(
    unfinished(tx),
    or(
      and(isNotNull(workingOrders.partyId), hasDish(tx)),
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
    })
    .from(workingOrders)
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(and(eq(workingOrders.id, billId), candidate));
  if (bill === undefined || bill.openedAt === null) return undefined;
  return { ...bill, openedAt: bill.openedAt };
}

/** {@link readCloseableBill}'s bill when it is due under `rule`. */
async function readDueBill(tx: Transaction, billId: string, rule: CloseOfDayRule) {
  const bill = await readCloseableBill(tx, billId, dueCandidate(tx, rule));
  return bill !== undefined && (await isDue(tx, billId, bill.openedAt, rule)) ? bill : undefined;
}

/** Opened before the day began, by its trusted opening time, and with no sale yet. */
async function isDue(
  tx: Transaction,
  billId: string,
  openedAt: string,
  rule: CloseOfDayRule,
): Promise<boolean> {
  return (
    Date.parse(openedAt) < rule.dayStartedAt.getTime() &&
    !(await readIssuedSales(tx, [billId])).has(billId)
  );
}

/**
 * The end of the business day `billId` was opened in, the latest moment its meal can have ended, when
 * that day has ended by `issuedAt` and the bill is {@link closeCandidate}'s with no sale yet.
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

/** The end of the business day the bill was opened in. */
function dayEndedAt(venueClock: BusinessDayClock, openedAt: string): string {
  return businessDayBounds(venueClock, businessDayAt(venueClock, new Date(openedAt))).endAt;
}

/** Bills that look due under `rule`; `issueBillAtClose` checks each again in its own
 * transaction. */
async function dueBills(tx: Transaction, rule: CloseOfDayRule): Promise<string[]> {
  const rows = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        dueCandidate(tx, rule),
        lt(workingOrders.trustedOpenedAt, rule.dayStartedAt.toISOString()),
        sql`not exists (select 1 from sales where working_order_id = ${workingOrders}.id)`,
      ),
    )
    .orderBy(sql`${workingOrders}.rowid`);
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
   * another left open, or where one payment, refund or correction was moving for `STUCK_AFTER_MS`,
   * and of tables it did not free. */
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
 * Each minute, corrects through `correctFoundAtClose` the advances of bills opened before the
 * business day began, with no invoice, whose money was found back at the card provider, then closes
 * through `closeReopenedAtClose` the bills still reopened after the business day they were reopened
 * in ended, then issues or ends through `issueBillAtClose` the bills still open after the one they
 * were opened in ended, then corrects through `correctAtClose` the receipts that take off too much,
 * then closes through `closePrintedAtClose` the printed bills still waiting for their money, then
 * frees tables through `freeTableAtClose`. The queries run on the first look, once a day's end has
 * passed since the last, when the clock gate lets go, and after a look that left work for later.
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
   * may take one ordinary payment after another. */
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

  /** Each bill to correct or close, and how, then each table to free. The printed ones are read once
   * the others are closed: closing a reopened bill can leave another it closed first printed and owing. */
  async function* dueWork(rule: CloseOfDayRule, holds: number, signal: AbortSignal) {
    // Before the bills are issued: each takes off what its advance's receipt then stands at.
    for (const billId of billsWithFoundRefund(deps.db, rule.dayStartedAt))
      yield { billId, finish: correctFoundAtClose };
    yield* await withTransaction(deps.db, async (tx) => {
      if (stopBeforeBill(holds, signal) === undefined) endKitchenPaperBefore(tx, rule.dayStartedAt);
      return [
        ...(await dueReopenings(tx, rule)).map((billId) => ({
          billId,
          finish: closeReopenedAtClose,
        })),
        ...(await dueBills(tx, rule)).map((billId) => ({ billId, finish: issueBillAtClose })),
      ];
    });
    // Read without the write lock: each is checked again in its own transaction.
    for (const billId of billsTakingOffTooMuch(deps.db)) yield { billId, finish: correctAtClose };
    for (const { id } of await dueUnpaid(deps.db, rule))
      yield { billId: id, finish: closePrintedAtClose };
    for (const id of dueTables(deps.db, rule)) yield { billId: id, finish: freeTableAtClose };
  }

  /** What failed, and whether the look ended before trying every bill. */
  async function issueDue(
    rule: CloseOfDayRule,
    holds: number,
    signal: AbortSignal,
    at: number,
    cardsOnly: boolean,
  ) {
    const copied = deps.db.all<{ billId: string; id: string }>(sql`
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
    const failures: unknown[] = [];
    const stuck: string[] = [];
    const unfinished: string[] = [];
    const moving = new Map<string, number>();
    const closeFailed = (billId: string, error: unknown, named: string) => {
      deps.log("warn", "close_of_day.issue_failed", { [named]: billId, errorCode: codeOf(error) });
      unfinished.push(billId);
      stuck.push(billId);
      failures.push(error);
    };
    const observe = (billId: string, id: string) => {
      const since = movingSince.get(id) ?? at;
      moving.set(id, since);
      if (at - since >= STUCK_AFTER_MS) stuck.push(billId);
    };
    // Most copied bills are not due below, but their cards need the same hour of checks.
    for (const { billId, id } of copied) observe(billId, id);
    const waitForMoney = (billId: string, moneyOn: string, named: string) => {
      let underWay: string[];
      try {
        underWay = moneyUnderWay(deps.db, moneyOn);
      } catch (error) {
        closeFailed(billId, error, named);
        return;
      }
      queryAgain = true;
      unfinished.push(billId);
      for (const id of underWay) observe(billId, id);
    };
    let processedBills = false;
    for await (const { billId, finish } of cardsOnly ? [] : dueWork(rule, holds, signal)) {
      processedBills = true;
      const named = finish === freeTableAtClose ? "partyId" : "workingOrderId";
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
          waitForMoney(billId, moneyOn, named);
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
        closeFailed(billId, error, named);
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
    if (processedBills) {
      await withTransaction(deps.db, async (tx) => {
        if (stopBeforeBill(holds, signal) === undefined)
          endKitchenPaperBefore(tx, rule.dayStartedAt);
      });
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
      const { failures, cutShort, unfinished } = await issueDue(
        rule,
        holds,
        signal,
        at,
        cardsOnly,
      ).catch((error: unknown) => {
        if (!cardsOnly) queryAgain = true;
        throw error;
      });
      const late = at - queriedDayStart >= STUCK_AFTER_MS;
      const end = () => {
        if (failures.length > 0) throw failures[0];
        return { nextDueAt: null };
      };
      if (cardsOnly || cutShort || (queryAgain && !late)) return end();
      try {
        const { doc } = await readSettings(deps.db, DAILY_REPORT_MAIL_SETTINGS);
        const businessDay = businessDayAt(venueClock, new Date(queriedDayStart - 1));
        const endAt = dayStartedAt.toISOString();
        const written = (await deps.db.$count(dayReports, eq(dayReports.endAt, endAt))) > 0;
        if (written && !doc.enabled) return end();
        await withTransaction(deps.db, async (tx) => {
          if (stopBeforeBill(holds, signal) !== undefined) {
            queryAgain = true;
            return;
          }
          if (!written) {
            await saveTipOpenings(tx, venueClock, businessDay);
            const writtenAt = deps.clock.now().instant.toISOString();
            await tx.insert(dayReports).values({ endAt, writtenAt }).onConflictDoNothing();
          }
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
