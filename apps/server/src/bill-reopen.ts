import { withWriteUndone } from "./undone-write.js";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { correctionTargetFor, earlierCorrectionTotalsOf, latestVersionOf } from "@waitron/core";
import {
  billReopenings,
  collectionSchedule,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  holds,
  readPersonAuthority,
  signedInPerson,
  type Override,
  type Permission,
  type PersonAuthority,
  type PinAttempts,
} from "@waitron/identity";
import { AppError, isZeroDecimal, saleId as brandSaleId } from "@waitron/shared";
import { isByDayClose, type ByDayClose } from "./by-day-close.js";
import { requireDashboardPermission, type ActingConfig } from "./acting-person.js";
import { approverOf } from "./approver-pin.js";
import { readBillAdvances } from "./bill-advances.js";
import { readBillBalance } from "./bill-balance.js";
import { isCancelled } from "./cancelled-bill.js";
import { refuseWhileCorrectionOpen } from "./invoice-correction-legs.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { bumpPartyRevision } from "./parties.js";
import { isLeftUnpaid } from "./bill-reopen-state.js";
import { refuseSplitMoney } from "./split-after-print-money.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { bumpRevisionKeepingPayment } from "./working-order-edit-state.js";
import { VENUE_SERVICE } from "./modules.js";
import "./errors.js";

/** Who reopens: `attempts` counts an approver's wrong PINs. */
export interface ReopenOperator {
  personId: string;
  sessionId: string;
  attempts?: PinAttempts;
  /** Permission required to reopen a bill closed on the current trading day. */
  sameDay?: Permission;
  /** What a person signed in to the Dashboard may do, where no approver is asked. */
  dashboard?: PersonAuthority;
}

/**
 * Whether any of the bills holding `lineIds` would reopen as closed on the current trading day
 * (or is not closed at all), so not as an earlier day's bill.
 */
export async function anyReopensAsToday(
  tx: Transaction,
  lineIds: readonly string[],
  now: Date,
): Promise<boolean> {
  if (lineIds.length === 0) return false;
  const rows = await tx
    .select({ issuedAt: sales.issuedAt })
    .from(workingOrderLines)
    .leftJoin(sales, eq(sales.workingOrderId, workingOrderLines.workingOrderId))
    .where(inArray(workingOrderLines.id, [...lineIds]));
  for (const { issuedAt } of rows)
    if (issuedAt === null || !(await receivedOnEarlierDay(tx, issuedAt, now))) return true;
  return false;
}

/**
 * Reopens the closed bill `billId` in place: it goes back to `open` under a new `bill_reopenings`
 * row, keeping its receipt, payments and party. Files nothing. A bill whose own receipt is from
 * before the current trading day needs `sale.rectify`, the operator's or `approver`'s.
 */
export async function reopenBill(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "admission" | "backend" | "clock">,
  cfg: ActingConfig,
  billId: string,
  expectedRevision: number,
  operator: ReopenOperator,
  approver?: Override,
): Promise<{ partyId: string | null; authorizedBy: string | null }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const now = deps.clock.now();
  // An unconfirmed clock could date an earlier day's bill as today's.
  await deps.backend.refuseUntilRecordable(tx, now);
  const bill = await checkReopening(tx, billId, expectedRevision);
  const earlier = await receivedOnEarlierDay(tx, bill.sale.issuedAt, now.instant);
  const permission = earlier ? "sale.rectify" : operator.sameDay;
  if (operator.dashboard) {
    if (permission) requireDashboardPermission(operator.dashboard, permission);
    if (!(await clearOfHandover(tx, billId)))
      throw new AppError("bill.not_closed", { workingOrderId: billId });
  }
  const authorizedBy =
    permission === undefined || operator.dashboard
      ? null
      : await approverOf(
          tx,
          { sessionId: operator.sessionId, permission, override: approver },
          operator.attempts,
        );

  return openCheckedBill(tx, billId, bill, operator.personId, now.instant, authorizedBy);
}

/** Whether the bill `billId` is no Counter order still waiting: one handed over, left unpaid, or
 * with nothing to hand over. */
export async function clearOfHandover(tx: Transaction, billId: string): Promise<boolean> {
  const [bill] = await tx
    .select({
      partyId: workingOrders.partyId,
      status: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
      scheduled: collectionSchedule.orderId,
    })
    .from(workingOrders)
    .leftJoin(collectionSchedule, eq(collectionSchedule.orderId, workingOrders.id))
    .where(eq(workingOrders.id, billId));
  return (
    bill!.partyId !== null ||
    (bill!.status === "settled" && (bill!.collectedAt !== null || bill!.scheduled === null)) ||
    (await isLeftUnpaid(tx, billId))
  );
}

export function previewReopenedBill<T>(
  tx: Transaction,
  billId: string,
  expectedRevision: number,
  personId: string,
  instant: Date,
  price: () => Promise<T>,
) {
  // A price must never leave a bill open without the operator's authority.
  return withWriteUndone(tx, async () => {
    const bill = await checkReopening(tx, billId, expectedRevision);
    await openCheckedBill(tx, billId, bill, personId, instant, null);
    return price();
  });
}

/** Reopens the closed bill `billId` in place for the refund of an advance its receipt took off,
 * standing on that refund's approval, or for the box itself, naming nobody; no screen showed the
 * bill, so no revision is asked. */
export async function reopenForAdvance(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "clock">,
  billId: string,
  who: { requestedBy: string; authorizedBy: string } | ByDayClose,
): Promise<void> {
  const bill = await refuseUnreopenable(tx, billId);
  const { instant } = deps.clock.now();
  if (isByDayClose(who)) await openCheckedBill(tx, billId, bill, null, instant, null);
  else await openCheckedBill(tx, billId, bill, who.requestedBy, instant, who.authorizedBy);
}

async function checkReopening(tx: Transaction, billId: string, expectedRevision: number) {
  const bill = await refuseUnlessClosed(tx, billId);
  if (bill.revision !== expectedRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: bill.revision,
    });
  return refuseUnreopenable(tx, billId, bill);
}

/** The closed bill `billId`, refused unless its state and its money let it be reopened in place. */
export async function refuseUnreopenable(
  tx: Transaction,
  billId: string,
  read?: ClosedBill,
): Promise<ClosedBill> {
  const bill = read ?? (await refuseUnlessClosed(tx, billId));
  await refuseUnansweredCopiedBill(tx, [billId]);
  await refuseSplitMoney(tx, billId);
  await refuseClosedAtZero(tx, billId, bill.sale, { mayHoldTip: true });
  // A correction opens only on a settled sale (`checkCorrectionOpenable`), never on the full invoice
  // or replacement of the bill's own. Filed while reopened, it would postdate `reopenedVersionId`.
  await refuseWhileCorrectionOpen(tx, bill.sale.id);
  return bill;
}

async function openCheckedBill(
  tx: Transaction,
  billId: string,
  bill: ClosedBill,
  /** Null for the day close, and only for it. */
  personId: string | null,
  instant: Date,
  authorizedBy: string | null,
) {
  const standing = await correctionTargetFor(tx, brandSaleId(bill.sale.id));
  await tx.insert(billReopenings).values({
    workingOrderId: billId,
    reopenedAt: instant.toISOString(),
    reopenedBy: personId,
    reopenedByClose: personId === null,
    authorizedBy,
    statusBefore: bill.status,
    settledAtBefore: bill.settledAt,
    reopenedVersionId: await latestVersionOf(tx, standing),
    partyAtReopening: bill.partyId,
  });
  // Two updates: the trigger reopens a bill only with every other column unchanged.
  await tx
    .update(workingOrders)
    .set({ status: "open", settledAt: null })
    .where(eq(workingOrders.id, billId));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  await bumpRevisionKeepingPayment(tx, [billId]);
  if (bill.partyId !== null) await bumpPartyRevision(tx, bill.partyId);
  return { partyId: bill.partyId, authorizedBy };
}

/**
 * Whether {@link reopenBill} would refuse `billId` for want of `sale.rectify`: its receipt is from
 * before the current trading day, no `approver` is sent, and the session's person does not hold it.
 */
export async function reopenWantsRectify(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "clock">,
  billId: string,
  sessionId: string,
  approver: Override | undefined,
): Promise<boolean> {
  if (approver !== undefined) return false;
  const [sale] = await tx
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  if (
    sale === undefined ||
    !(await receivedOnEarlierDay(tx, sale.issuedAt, deps.clock.now().instant))
  )
    return false;
  return !holds(await readPersonAuthority(tx, await signedInPerson(tx, sessionId)), "sale.rectify");
}

interface ClosedBill {
  status: "placed" | "settled";
  settledAt: string | null;
  revision: number;
  partyId: string | null;
  sale: { id: string; issuedAt: string; total: number };
}

/** The closed bill and its own receipt; an unknown bill, one already reopened, and one open,
 * abandoned or with no receipt are refused. */
async function refuseUnlessClosed(tx: Transaction, billId: string): Promise<ClosedBill> {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      settledAt: workingOrders.settledAt,
      revision: workingOrders.revision,
      partyId: workingOrders.partyId,
      sale: { id: sales.id, issuedAt: sales.issuedAt, total: sales.total },
      reopeningId: billReopenings.id,
      cancelledAt: collectionSchedule.cancelledAt,
    })
    .from(workingOrders)
    .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .leftJoin(collectionSchedule, eq(collectionSchedule.orderId, workingOrders.id))
    .leftJoin(
      billReopenings,
      and(eq(billReopenings.workingOrderId, workingOrders.id), isNull(billReopenings.closedAt)),
    )
    .where(eq(workingOrders.id, billId));
  if (bill === undefined) throw new AppError("working_order.not_found", { workingOrderId: billId });
  const { reopeningId, sale, status, cancelledAt, ...rest } = bill;
  if (cancelledAt !== null)
    throw new AppError("bill.collection_cancelled", { workingOrderId: billId });
  if (reopeningId !== null) throw new AppError("bill.reopened", { workingOrderId: billId });
  if ((status !== "placed" && status !== "settled") || sale === null)
    throw new AppError("bill.not_closed", { workingOrderId: billId });
  return { ...rest, status, sale };
}

/** Refuses a bill corrected to 0.00, unless `mayHoldTip` and it still holds a tip. A cancelled
 * bill's tip does not count: its own refund gives it back. */
export async function refuseClosedAtZero(
  tx: Transaction,
  billId: string,
  sale: Pick<ClosedBill["sale"], "id" | "total">,
  { mayHoldTip = false } = {},
): Promise<void> {
  const corrections = await earlierCorrectionTotalsOf(tx, brandSaleId(sale.id));
  if (corrections.length === 0) return;
  if (corrections.reduce((sum, { total }) => sum + total, sale.total) !== 0) return;
  // A payment on account is charged on its own receipt, which the bill's takes off.
  const onAccount = (await readBillAdvances(tx, [billId])).credits.get(billId) ?? [];
  if (!onAccount.every(({ gross }) => isZeroDecimal(gross))) return;
  if (mayHoldTip && !(await isCancelled(tx, billId))) {
    const { tips } = await readBillBalance(tx, billId, { now: null });
    if (!isZeroDecimal(tips)) return;
  }
  throw new AppError("bill.closed_at_zero", { workingOrderId: billId });
}
