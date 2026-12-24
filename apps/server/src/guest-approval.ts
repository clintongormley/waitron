import { guestTableOrders, type Transaction } from "@waitron/db";
import { sql, and, eq } from "drizzle-orm";

export function recentTableOrders(tx: Transaction, tableId: string, at: Date) {
  const cutoff = new Date(at.getTime() - 600000).toISOString();
  return tx.get<{ dishes: number; cents: number }>(sql`
    select coalesce(sum(dishes), 0) as dishes, coalesce(sum(cents), 0) as cents
    from guest_table_orders
    where sent_at > ${cutoff} and sent_at <= ${at.toISOString()}
      and table_id in (
        select ${tableId}
        union
        select joined.table_id from party_tables current
        join party_tables joined on joined.party_id = current.party_id
        where current.table_id = ${tableId} and current.left_at is null and joined.left_at is null
      )`)!;
}

export async function allowTableOrders(tx: Transaction, tableId: string, submissionId?: string) {
  await tx
    .update(guestTableOrders)
    .set({ reason: "declined_reopened" })
    .where(
      and(
        submissionId === undefined ? undefined : eq(guestTableOrders.submissionId, submissionId),
        eq(guestTableOrders.tableId, tableId),
        eq(guestTableOrders.reason, "declined"),
      ),
    );
}
