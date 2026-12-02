import { sql } from "drizzle-orm";
import { billAdvances, billPayments, sales, workingOrders, type Transaction } from "@waitron/db";
import type { Dining } from "@waitron/shared";

/**
 * The heading the advance behind `sale` was issued under (`bill_advances.order_label`), with the
 * order number and takeaway mark of the bill its payment is on, which is the bill the screen's
 * view names: for the advance's receipt, its credit, its full invoice (`sale_reissues`), and every
 * correction or replacement of any of them, however deep; undefined for any other sale. Its bill's
 * own heading may move until the bill's invoice.
 */
export async function readAdvanceOrderLabel(
  tx: Transaction,
  sale: Pick<typeof sales.$inferSelect, "id" | "workingOrderId">,
): Promise<{ orderLabel: string | null; orderNumber: number; takeAway?: true } | undefined> {
  // An advance's receipt, its credit, its full invoice and their correctives are all written on no
  // bill; a bill's one sale (`sales_working_order_id_key`) is its own invoice.
  if (sale.workingOrderId !== null) return undefined;
  const { rows } = await tx.execute<{
    order_label: string | null;
    order_number: number;
    dining: Dining;
  }>(sql`
    with recursive originals(id) as (
      select ${sale.id}
      union
      select coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) from ${sales} s
        join originals o on s.id = o.id
        left join sale_reissues ri indexed by sale_reissues_invoice_key on ri.invoice_sale_id = s.id
        where coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) is not null
    )
    select ba.order_label, wo.order_number, wo.dining from originals o
      join ${billAdvances} ba on ba.advance_sale_id = o.id
      join ${billPayments} bp on bp.id = ba.bill_payment_id
      join ${workingOrders} wo on wo.id = bp.working_order_id
    limit 1
  `);
  const [advance] = rows;
  if (advance === undefined) return undefined;
  return {
    orderLabel: advance.order_label,
    orderNumber: advance.order_number,
    ...(advance.dining === "takeaway" ? { takeAway: true as const } : {}),
  };
}
