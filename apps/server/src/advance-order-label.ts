import { sql } from "drizzle-orm";
import { billAdvances, billPayments, sales, workingOrders, type Transaction } from "@waitron/db";
import type { Dining } from "@waitron/shared";
import { originalsOf } from "./sale-originals.js";

/** The advance receipt omits the bill heading. Its credit, full invoice and their
 * corrections keep the label frozen when the advance was issued. */
export async function readAdvanceOrderLabel(
  tx: Transaction,
  sale: Pick<typeof sales.$inferSelect, "id" | "workingOrderId">,
): Promise<{ orderLabel: string | null; orderNumber: number; takeAway?: true } | undefined> {
  // An advance's receipt, its credit, its full invoice and their correctives are all written on no
  // bill; a bill's one sale (`sales_working_order_id_key`) is its own invoice.
  if (sale.workingOrderId !== null) return undefined;
  const { rows } = await tx.execute<{
    advance_sale_id: string;
    order_label: string | null;
    order_number: number;
    dining: Dining;
  }>(sql`
    ${originalsOf(sale.id)}
    select ba.advance_sale_id, ba.order_label, wo.order_number, wo.dining from originals o
      join ${billAdvances} ba on ba.advance_sale_id = o.id
      join ${billPayments} bp on bp.id = ba.bill_payment_id
      join ${workingOrders} wo on wo.id = bp.working_order_id
    limit 1
  `);
  const [advance] = rows;
  if (advance === undefined) return undefined;
  return {
    ...(advance.advance_sale_id === sale.id
      ? { orderLabel: null, orderNumber: 0 }
      : { orderLabel: advance.order_label, orderNumber: advance.order_number }),
    ...(advance.dining === "takeaway" ? { takeAway: true as const } : {}),
  };
}
