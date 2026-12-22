import "./errors.js";
import { and, eq, sql } from "drizzle-orm";
import { sales, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { listedWithoutOrder } from "./orders-list.js";

/** The sale of Orders row `id`: the order's own, or `id` itself when Orders lists it as a sale with
 * no order. Any other id is refused, a sale's own id included when it belongs to an order. */
export async function saleOfOrder(
  tx: Transaction,
  id: string,
): Promise<{ saleId: string; workingOrderId: string | null }> {
  const columns = { saleId: sales.id, workingOrderId: sales.workingOrderId };
  const [ofOrder] = await tx.select(columns).from(sales).where(eq(sales.workingOrderId, id));
  if (ofOrder !== undefined) return ofOrder;
  const [own] = await tx
    .select(columns)
    .from(sales)
    .where(and(eq(sales.id, id), listedWithoutOrder(sql`${sales}`)));
  if (own === undefined) throw new AppError("working_order.not_found", { workingOrderId: id });
  return own;
}
