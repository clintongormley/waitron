import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { workingOrders, type Database, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readPendingOff } from "./bill-discounts-off-sql.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { endCopiedBillAsPaid, recordSoldOnOldBox } from "./copied-bill-answer.js";
import type { Logger } from "./logger.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import type { OriginConfig } from "./trading-context.js";
import "./errors.js";

/**
 * Each table bill still asking "Has this table paid?" with the old box's settled ordinary sale
 * for what it comes to here, and that sale: the latest issued, when more than one qualifies. A
 * sale counts as the bill's when it names the bill itself or its returned link does.
 */
async function soldBills(
  db: Database | Transaction,
  billId?: string,
): Promise<{ billId: string; saleId: string }[]> {
  const marked = await db
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.status, ["open", "placed"]),
        eq(workingOrders.beforeRestore, true),
        isNotNull(workingOrders.partyId),
        billId === undefined ? undefined : eq(workingOrders.id, billId),
      ),
    );
  if (marked.length === 0) return [];
  const bills = marked.map(({ id }) => id);
  const off = await readPendingOff(db, { bills });
  const { rows } = await db.execute<{ billId: string; saleId: string | null }>(sql`
    select bill.id as billId, (
      select s.id from sales s
      where s.id in (select h.id from sales h where h.working_order_id = bill.id
                     union all
                     select r.sale_id from returned_sale_bills r where r.working_order_id = bill.id)
        and s.corrects_sale_id is null and s.credits_sale_id is null
        and exists (select 1 from sale_settlements st where st.sale_id = s.id)
        and s.total = bill.owed
      order by s.issued_at desc, s.id desc
      limit 1
    ) as saleId
    from (
      select wo.id, coalesce(
        (select held.total from sales held where held.working_order_id = wo.id),
        (select coalesce(sum(l.line_total), 0) from working_order_lines l
          where l.working_order_id = wo.id) - ${off.of(sql`wo.id`)}
      ) as owed
      from working_orders wo
      where wo.id in (select value from json_each(${JSON.stringify(bills)}))
    ) bill
    order by bill.id`);
  return rows.flatMap((row) => (row.saleId === null ? [] : [{ ...row, saleId: row.saleId }]));
}

/** The ids of the table bills the old box sold: {@link closeBillsSoldOnOldBox}'s candidates. */
export async function billsSoldOnOldBox(db: Database | Transaction): Promise<string[]> {
  return (await soldBills(db)).map(({ billId }) => billId);
}

/**
 * Closes each of `billIds` that still qualifies, and that nothing here holds open, as paid on the
 * old box, in a savepoint of its own: a bill that fails is logged and left asking, and the others
 * still close. Returns the ids it closed.
 */
export async function closeBillsSoldOnOldBox(
  tx: Transaction,
  cfg: OriginConfig,
  billIds: readonly string[],
  log: Logger,
): Promise<string[]> {
  const closed: string[] = [];
  for (const billId of billIds) {
    try {
      const ended = await tx.transaction(async (part) => {
        const [sold] = await soldBills(part, billId);
        if (sold === undefined) return false;
        const [order] = await part
          .select({
            status: workingOrders.status,
            revision: workingOrders.revision,
            partyId: workingOrders.partyId,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, billId));
        try {
          await refuseBillPaymentInFlight(part, billId, order!.status);
          await refuseBillHoldingMoney(part, [billId]);
          await assertBillHasNoUnsent(part, billId);
        } catch (error) {
          if (error instanceof AppError) return false;
          throw error;
        }
        await recordSoldOnOldBox(part, billId, order!.revision, sold.saleId);
        await endCopiedBillAsPaid(part, cfg, billId, order!.partyId);
        return true;
      });
      if (ended) closed.push(billId);
    } catch (error) {
      log("error", "copied_bill.return_close_failed", {
        billId,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return closed;
}
