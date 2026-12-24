import { diningTables, floorZones, guestTableOrders, type Transaction } from "@waitron/db";
import { sql, and, eq, or, isNotNull } from "drizzle-orm";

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

export async function tableGuestOrders(tx: Transaction) {
  const orders = guestTableOrders;
  const rows = await tx
    .select({
      submissionId: orders.submissionId,
      tableId: orders.tableId,
      zoneId: diningTables.zoneId,
      room: floorZones.name,
      table: diningTables.label,
      cents: orders.cents,
      reason: orders.reason,
      pending: orders.pending,
    })
    .from(orders)
    .innerJoin(diningTables, eq(diningTables.id, orders.tableId))
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .where(or(isNotNull(orders.pending), eq(orders.reason, "declined")))
    .orderBy(sql`${orders}.rowid`);
  return rows.map(({ pending, ...row }) =>
    pending
      ? { ...row, ...pending.details }
      : {
          tableId: row.tableId,
          submissionId: row.submissionId,
          reason: row.reason,
          zoneId: row.zoneId,
        },
  );
}
