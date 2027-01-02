import { savePaymentDifference } from "./return-payment-differences.js";
import { linkBookingAdvance, paidNoAdvance } from "./bill-advances.js";
import { linkCardBillPayments, type PaymentRow } from "./bill-payment-rows.js";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import {
  billPayments,
  correctivesOf,
  returnWholeSql,
  standingDeduction,
  withRecoverableWrite,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import { findPaymentByBillPayment } from "@waitron/payments";
import { codeOf } from "@waitron/server-kit";
import { AppError, jobOrigin } from "@waitron/shared";
import { closeAndDeliverReopenedBill } from "./bill-reopen-close.js";
import { reopenForAdvance } from "./bill-reopen.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { readPendingOff } from "./bill-discounts-off-sql.js";
import { billFingerprints } from "./copied-bill-fingerprint.js";
import {
  oldPayments,
  endCopiedBillAsPaid,
  recordSoldOnOldBox,
  refuseEndingCopiedBill,
} from "./copied-bill-answer.js";
import type { Logger } from "./logger.js";
import { oldBoxPaid } from "./old-box-paid-sql.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import type { TillSaleDeps, WorkingOrderStatus } from "./working-order-context.js";
import "./errors.js";

type SoldBill = {
  billId: string;
  saleId: string;
  status: WorkingOrderStatus;
  revision: number;
  partyId: string | null;
};

/** Whether the box `nodeId` filed a receipt or full invoice for the bill of the query. */
const filedBy = (nodeId: string) => sql`exists (select 1 from sales own join sales mine
  on mine.id = own.id
    or mine.id in (select ri.invoice_sale_id from sale_reissues ri where ri.original_sale_id = own.id)
  where own.working_order_id = ${workingOrders.id} and mine.node_id = ${nodeId})`;

// A table's total alone cannot identify its dishes. Counter orders also need a matching payment.
async function soldBills(
  db: Database | Transaction,
  nodeId: string,
  billIds?: readonly string[],
): Promise<SoldBill[]> {
  const marked = await db
    .select({ id: workingOrders.id, fingerprint: workingOrders.copiedFingerprint })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.status, ["open", "placed"]),
        or(eq(workingOrders.beforeRestore, true), sql`not ${filedBy(nodeId)}`),
        isNotNull(workingOrders.copiedFingerprint),
        billIds === undefined ? undefined : inArray(workingOrders.id, [...billIds]),
      ),
    );
  if (marked.length === 0) return [];
  const sold = await billsWithSales(
    db,
    marked.map(({ id }) => id),
  );
  if (sold.length === 0) return [];
  // `billsWithSales` works out each bill's row from that bill alone, so only the bills it returns
  // need a fingerprint.
  const now = await billFingerprints(
    db,
    sold.map(({ billId }) => billId),
  );
  const held = new Map(marked.map(({ id, fingerprint }) => [id, fingerprint]));
  return sold.filter(
    ({ billId, partyId, saleId }) =>
      held.get(billId) === now.get(billId) &&
      (partyId !== null || oldPayments(db, billId).some((p) => p.saleId === saleId && p.matches)),
  );
}

// A pending refund prevents closure until a later reconciliation checks the bill again.
async function billsWithSales(
  db: Database | Transaction,
  bills: readonly string[],
): Promise<SoldBill[]> {
  const ids = sql`(select value from json_each(${JSON.stringify(bills)}))`;
  const off = await readPendingOff(db, { bills });
  const { rows } = await db.execute<SoldBill>(sql`
    with bill_sales(bill_id, sale_id) as (
      select working_order_id, id from sales where working_order_id in ${ids}
      union all
      select working_order_id, sale_id from returned_sale_bills where working_order_id in ${ids}
    )
    select billId, saleId, status, revision, partyId from (
      select bill.id as billId, bill.status, bill.revision, bill.party_id as partyId, (
        select s.id from sales s
        where s.id in (select sale_id from bill_sales where bill_id = bill.id)
          and s.corrects_sale_id is null and s.credits_sale_id is null
          and ${oldBoxPaid(sql`s.id`)}
          and s.total = bill.owed
        order by s.issued_at desc, s.id desc
        limit 1
      ) as saleId
      from (
        select wo.id, wo.status, wo.revision, wo.party_id, coalesce(
          (select held.total from sales held where held.working_order_id = wo.id),
          (select coalesce(sum(l.line_total), 0) from working_order_lines l
            where l.working_order_id = wo.id) - ${off.of(sql`wo.id`)}
            - (select coalesce(sum(min(bp.applied, a.total + coalesce(
                (select sum(c.total) from sales c where ${correctivesOf(sql`c`, sql`a.id`)}), 0))), 0)
              from bill_payments bp
              join bill_advances ba on ba.bill_payment_id = bp.id
              join sales a on a.id = ba.advance_sale_id where bp.working_order_id = wo.id)
        ) as owed
        from working_orders wo
        where wo.id in ${ids}
      ) bill
      where not exists (select 1 from bill_sales b cross join refunds rf on rf.sale_id = b.sale_id
                        where b.bill_id = bill.id and rf.state = 'pending')
    )
    where saleId is not null
    order by billId`);
  return rows;
}

function logCloseFailed(log: Logger | undefined, billId: string, error: unknown): void {
  log?.("error", "copied_bill.return_close_failed", { billId, errorCode: codeOf(error) });
}

// A returned payment can need a difference recorded even when the bill cannot close.
export async function billsSoldOnOldBox(
  db: Database,
  nodeId: string,
  log: Logger,
): Promise<string[]> {
  const closable: string[] = [];
  for (const { billId, status } of await soldBills(db, nodeId)) {
    try {
      if (!(await heldHere(db, billId, status))) closable.push(billId);
    } catch (error) {
      logCloseFailed(log, billId, error);
    }
  }
  return [...new Set([...closable, ...oldPayments(db).map((p) => p.billId)])];
}

/** Whether a payment under way, money held or unsent dishes keep the bill open here. */
async function heldHere(
  reader: Transaction,
  billId: string,
  status: WorkingOrderStatus,
): Promise<boolean> {
  try {
    await refuseEndingCopiedBill(reader, billId, status);
    return false;
  } catch (error) {
    if (error instanceof AppError) return true;
    throw error;
  }
}

/** The printed, unpaid bills, or only `billId`, whose receipt takes more off for an advance than is
 * left of it since another box's correction of it came back. Leaves out one while only part of that
 * box's records is known to be here: its own correction of the receipt can still come. */
export function billsTakingOffTooMuch(db: Database | Transaction, billId?: string): string[] {
  const correction = correctivesOf(sql`c`, sql`advance.id`);
  const rows = db.all<{ id: string }>(sql`select distinct w.id from working_orders w
    cross join sales own on own.working_order_id = w.id
    cross join bill_payments p on p.working_order_id = w.id
    cross join bill_advances a on a.bill_payment_id = p.id
    cross join sales advance on advance.id = a.advance_sale_id
    where w.status = 'placed'
      ${billId === undefined ? sql`` : sql`and w.id = ${billId}`}
      and exists (select 1 from sales c join returned_rows b on b.row_id = c.id where ${correction}
        and ${returnWholeSql(sql`c.node_id`)})
      and advance.total + (select coalesce(sum(c.total), 0) from sales c where ${correction})
        + ${standingDeduction(sql`own.id`, sql`advance.id`)} < 0`);
  return rows.map(({ id }) => id);
}

/** Corrects the receipt of the bill `id`, one of {@link billsTakingOffTooMuch}, naming nobody, as the
 * day close corrects one: the database takes no sale from the return itself. */
export async function correctReceiptTakingOffTooMuch(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  id: string,
): Promise<void> {
  await reopenForAdvance(tx, deps, id, BY_DAY_CLOSE);
  const own = { ...cfg, origin: jobOrigin(BY_DAY_CLOSE.source) };
  const how = () => "day_close" as const;
  await closeAndDeliverReopenedBill(tx, deps, own, id, null, how, undefined, { asked: false });
}

/** {@link correctReceiptTakingOffTooMuch} for each of {@link billsTakingOffTooMuch}. A refused one
 * is logged and stays as it is until it is asked for again. */
export async function correctReceiptsTakingOffTooMuch(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  billId?: string,
): Promise<void> {
  for (const id of billsTakingOffTooMuch(tx, billId))
    await withRecoverableWrite(
      tx,
      () => correctReceiptTakingOffTooMuch(tx, deps, cfg, id),
      (error) => logCloseFailed(deps.log, id, error),
    );
}

/**
 * Closes each of `billIds` that still qualifies, and that nothing here holds open, as paid on the
 * old box, in a savepoint of its own: a bill that fails is logged and left asking, and the others
 * still close. An unmatched payment can record a difference instead. An error that ended
 * the whole transaction escapes. Returns the ids it closed.
 */
export async function closeBillsSoldOnOldBox(
  tx: Transaction,
  cfg: OriginConfig,
  billIds: readonly string[],
  log: Logger | undefined,
): Promise<string[]> {
  const closed: string[] = [];
  const sales = new Map((await soldBills(tx, cfg.nodeId, billIds)).map((s) => [s.billId, s]));
  for (const id of new Set(billIds)) {
    const ended = await withRecoverableWrite(
      tx,
      () => reconcilePayment(tx, cfg, id, sales.get(id), log),
      (error) => {
        logCloseFailed(log, id, error);
        return false;
      },
    );
    if (ended) closed.push(id);
  }
  return closed;
}

async function reconcilePayment(
  tx: Transaction,
  cfg: OriginConfig,
  id: string,
  sold: SoldBill | undefined,
  log: Logger | undefined,
) {
  const payments = oldPayments(tx, id);
  const [filed] = payments;
  const rows = filed
    ? await tx
        .select()
        .from(billPayments)
        .where(and(eq(billPayments.workingOrderId, id), paidNoAdvance))
    : [];
  for (const p of payments) {
    // Printing here can already have linked the card to this box's receipt.
    if (p.matches && (await findPaymentByBillPayment(tx, p.id))?.saleId === null)
      await linkCardBillPayments(
        tx,
        rows.filter((row) => row.id === p.id),
        p.saleId,
        new Set(),
      );
  }
  if (sold && payments.every((p) => p.matches) && !(await heldHere(tx, id, sold.status))) {
    await recordSoldOnOldBox(tx, id, sold.revision, sold.saleId);
    await endCopiedBillAsPaid(tx, cfg, id, sold.partyId, sold.saleId, log);
    return true;
  }
  if (!filed || rows.some((row) => row.state === "pending")) return false;
  const { operationId, saleId } = filed;
  type Figure = { method: string; amount: number; tip: number; at: string; outcome: null };
  await savePaymentDifference(
    tx,
    operationId,
    {
      saleId,
      differenceKey: "payment",
      oldBox: tx.all<Figure>(
        sql`select method,amount-tip_amount as amount,tip_amount as tip,settled_at as at,null as outcome from tenders where sale_id=${saleId}`,
      ),
      newBox: rows
        .filter((row) => row.state === "received")
        .map((row) => ({
          method: row.method,
          amount: row.applied,
          tip: row.tip,
          at: row.receivedAt!,
          outcome: null,
        })),
    },
    new Date(),
  );
  return false;
}

/** Links `payment` to the advance receipt the old box issued for it, if that came back first: a
 * returned advance names no bill. */
async function linkReturnedAdvance(
  tx: Transaction,
  payment: PaymentRow,
  clock: TillSaleDeps["clock"],
): Promise<boolean> {
  if (!payment.ownReceipt || payment.state !== "received") return false;
  const [advance] = tx.all<{ id: string }>(sql`select s.id from tenders t
    join sales s on s.id = t.sale_id
    where t.bill_payment_id = ${payment.id} and s.working_order_id is null
      and t.amount = ${payment.applied + payment.tip} and t.tip_amount = ${payment.tip}
      and ${oldBoxPaid(sql`s.id`)}
      and not exists (select 1 from returned_sale_bills r where r.sale_id = s.id)`);
  if (advance === undefined) return false;
  const { id: billPaymentId, workingOrderId } = payment;
  const link = { workingOrderId, billPaymentId };
  await linkBookingAdvance(tx, link, advance.id, clock.now().instant);
  await linkCardBillPayments(tx, [payment], advance.id, new Set());
  return true;
}

export async function reconcileOldReceipt(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  payment: PaymentRow,
) {
  const { log } = deps;
  const id = payment.workingOrderId;
  // Refused while this payment was under way.
  await correctReceiptsTakingOffTooMuch(tx, deps, cfg, id);
  const advance = await linkReturnedAdvance(tx, payment, deps.clock);
  const filed = oldPayments(tx, id);
  if (!advance && payment.state !== "failed" && !filed.some((p) => p.id === payment.id))
    return false;
  const origin = { ...cfg, origin: jobOrigin("payment_check") };
  if (advance || payment.state === "failed") {
    await closeBillsSoldOnOldBox(tx, origin, [id], log);
    return true;
  }
  const [sold] = await soldBills(tx, cfg.nodeId, [id]);
  await reconcilePayment(tx, origin, id, sold, log);
  return true;
}
