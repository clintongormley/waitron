import "./errors.js";
import { and, eq, sql } from "drizzle-orm";
import { sales, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { listedWithoutOrder } from "./orders-list.js";

/** Orders uses the sale ID when staff see the invoice on its own, including booking advances. */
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
