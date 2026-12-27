import { completePaidGuestOrder } from "./guest-pay-first-settlement.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import { savePaymentDifference } from "./return-payment-differences.js";
import { linkCardBillPayments, type PaymentRow } from "./bill-payment-rows.js";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  billPayments,
  withRecoverableWrite,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { AppError, jobOrigin } from "@waitron/shared";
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
import type { WorkingOrderStatus } from "./working-order-context.js";
import "./errors.js";

type SoldBill = {
  billId: string;
  saleId: string;
  status: WorkingOrderStatus;
  revision: number;
  partyId: string | null;
};

// A table's total alone cannot identify its dishes. Counter orders also need a matching payment.
async function soldBills(
  db: Database | Transaction,
  billIds?: readonly string[],
): Promise<SoldBill[]> {
  const marked = await db
    .select({ id: workingOrders.id, fingerprint: workingOrders.copiedFingerprint })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.status, ["open", "placed"]),
        eq(workingOrders.beforeRestore, true),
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

function logCloseFailed(log: Logger, billId: string, error: unknown): void {
  log("error", "copied_bill.return_close_failed", { billId, errorCode: codeOf(error) });
}

// A returned payment can need a difference recorded even when the bill cannot close.
export async function billsSoldOnOldBox(db: Database, log: Logger): Promise<string[]> {
  const closable: string[] = [];
  for (const { billId, status } of await soldBills(db)) {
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

/**
 * Closes each of `billIds` that still qualifies, and that nothing here holds open, as paid on the
 * old box, in a savepoint of its own: a bill that fails is logged and left asking, and the others
 * still close. An error that ended the whole transaction escapes. Returns the ids it closed.
 */
export async function closeBillsSoldOnOldBox(
  tx: Transaction,
  cfg: OriginConfig,
  billIds: readonly string[],
  log: Logger,
): Promise<string[]> {
  const closed: string[] = [];
  const sales = new Map((await soldBills(tx, billIds)).map((s) => [s.billId, s]));
  for (const id of new Set(billIds)) {
    const ended = await withRecoverableWrite(
      tx,
      () => reconcilePayment(tx, cfg, id, sales.get(id)),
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
) {
  const payments = oldPayments(tx, id);
  const [filed] = payments;
  const rows = filed
    ? await tx.select().from(billPayments).where(eq(billPayments.workingOrderId, id))
    : [];
  for (const p of payments) {
    if (p.matches)
      await linkCardBillPayments(
        tx,
        rows.filter((row) => row.id === p.id),
        p.saleId,
        new Set(),
      );
  }
  if (sold && !(await heldHere(tx, id, sold.status))) {
    await recordSoldOnOldBox(tx, id, sold.revision, sold.saleId);
    await endCopiedBillAsPaid(tx, cfg, id, sold.partyId);
    if (await completePaidGuestOrder(tx, id, null)) {
      const dishes = await unsentDishLines(tx, id);
      const notice = { dishes, paidOnOldBox: true } as const;
      if (dishes.length)
        await raiseDishesNotSent(tx, cfg, sold.saleId, id, notice, new Date(), undefined);
    }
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

export async function reconcileOldReceipt(
  tx: Transaction,
  cfg: TradingContext,
  payment: PaymentRow,
) {
  const id = payment.workingOrderId;
  const filed = oldPayments(tx, id);
  if (!filed.some((p) => payment.state === "failed" || p.id === payment.id)) return false;
  const [sold] = await soldBills(tx, [id]);
  await reconcilePayment(tx, { ...cfg, origin: jobOrigin("payment_check") }, id, sold);
  return true;
}
