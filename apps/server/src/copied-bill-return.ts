import { and, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import {
  handoverActivations,
  withRecoverableWrite,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { readPendingOff } from "./bill-discounts-off-sql.js";
import {
  endCopiedBillAsPaid,
  recordSoldOnOldBox,
  refuseEndingCopiedBill,
} from "./copied-bill-answer.js";
import type { Logger } from "./logger.js";
import type { OriginConfig } from "./trading-context.js";
import type { WorkingOrderStatus } from "./working-order-context.js";
import "./errors.js";

type SoldBill = {
  billId: string;
  saleId: string;
  status: WorkingOrderStatus;
  revision: number;
  partyId: string;
};

/**
 * Each table bill still asking "Has this table paid?" (of `billIds`, when given) with the old box's
 * settled ordinary sale for what it comes to here, and that sale: the latest issued, when more than
 * one qualifies. A sale counts as the bill's when it names the bill itself or its returned link
 * does. A bill any of whose sales has a refund still pending is left out; it closes by itself only
 * if a returned batch arrives after the refund's outcome. So is a bill whose dishes may have
 * changed here since the emergency switch: the old box's sale of the same total may then be for
 * other dishes.
 */
async function soldBills(
  db: Database | Transaction,
  billIds?: readonly string[],
): Promise<SoldBill[]> {
  const marked = await db
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.status, ["open", "placed"]),
        eq(workingOrders.beforeRestore, true),
        isNotNull(workingOrders.partyId),
        billIds === undefined ? undefined : inArray(workingOrders.id, [...billIds]),
      ),
    );
  if (marked.length === 0) return [];
  // When the bills were marked: an emergency takeover marks them in the transaction that records it
  // (`handover-activation.ts`). A restore's mark records no time, and dating it by an earlier
  // takeover only counts more dishes as changed; with no takeover, nothing closes.
  const [{ switchedAt } = { switchedAt: null }] = await db
    .select({ switchedAt: max(handoverActivations.activatedAt) })
    .from(handoverActivations)
    .where(eq(handoverActivations.scenario, "emergency"));
  if (switchedAt === null) return [];
  const bills = marked.map(({ id }) => id);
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
          and exists (select 1 from sale_settlements st where st.sale_id = s.id)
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
        -- A dish sent here since the switch, or not yet sent: a held dish's quantity can be raised
        -- here leaving no time on any line.
        and not exists (select 1 from working_order_lines l where l.working_order_id = bill.id
                        and (l.sent_at is null or l.sent_at >= ${switchedAt}))
    )
    where saleId is not null
      and billId not in (select from_order_id from order_events
                         where kind = 'dish.cancelled' and at >= ${switchedAt})
    order by billId`);
  return rows;
}

function logCloseFailed(log: Logger, billId: string, error: unknown): void {
  log("error", "copied_bill.return_close_failed", { billId, errorCode: codeOf(error) });
}

/**
 * The ids of the table bills the old box sold that nothing here holds open ({@link heldHere}):
 * {@link closeBillsSoldOnOldBox}'s candidates, so a batch that can close nothing opens no write. A
 * bill whose check fails is logged and left out.
 */
export async function billsSoldOnOldBox(db: Database, log: Logger): Promise<string[]> {
  const closable: string[] = [];
  for (const { billId, status } of await soldBills(db)) {
    try {
      if (!(await heldHere(db, billId, status))) closable.push(billId);
    } catch (error) {
      logCloseFailed(log, billId, error);
    }
  }
  return closable;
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
  for (const sold of await soldBills(tx, billIds)) {
    const ended = await withRecoverableWrite(
      tx,
      async () => {
        if (await heldHere(tx, sold.billId, sold.status)) return false;
        await recordSoldOnOldBox(tx, sold.billId, sold.revision, sold.saleId);
        await endCopiedBillAsPaid(tx, cfg, sold.billId, sold.partyId);
        return true;
      },
      (error) => {
        logCloseFailed(log, sold.billId, error);
        return false;
      },
    );
    if (ended) closed.push(sold.billId);
  }
  return closed;
}
