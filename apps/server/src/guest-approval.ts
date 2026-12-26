import { endedGuestVisit } from "./guest-visit.js";
import { diningTables, floorZones, guestTableOrders, type Transaction } from "@waitron/db";
import { sql, inArray, and, eq, or, isNotNull } from "drizzle-orm";

export function recentTableOrders(tx: Transaction, tableId: string, at: Date) {
  const cutoff = new Date(at.getTime() - 600000).toISOString();
  return tx.get<{ dishes: number; cents: number }>(sql`
    select coalesce(sum(dishes), 0) as dishes, coalesce(sum(cents), 0) as cents
    from guest_table_orders
    where sent_at > ${cutoff} and sent_at <= ${at.toISOString()}
      and table_id in ${approvalTables(tableId)}`)!;
}

export function approvalTables(tableId: string) {
  return sql`(
    select ${tableId}
    union
    select sibling.id from dining_tables scanned
    join dining_tables sibling on sibling.merge_id = scanned.merge_id
    where scanned.id = ${tableId}
    union
    select joined.table_id from party_tables current
    join party_tables joined on joined.party_id = current.party_id
    where current.table_id = ${tableId} and current.left_at is null and joined.left_at is null)`;
}

export async function waitingAt(tx: Transaction, ids: readonly string[], now: Date) {
  const waiting = new Map<string, string>();
  const rows = await tx
    .select()
    .from(guestTableOrders)
    .where(and(inArray(guestTableOrders.tableId, [...ids]), isNotNull(guestTableOrders.pending)));
  for (const row of rows)
    if (row.pending && !(await endedGuestVisit(tx, row.pending.visit, now.getTime())))
      waiting.set(row.tableId, row.submissionId);
  return waiting;
}

export async function releaseTableOrders(tx: Transaction, ids: readonly string[]) {
  await tx
    .update(guestTableOrders)
    .set({ pending: null, reason: "visit.ended" })
    .where(and(inArray(guestTableOrders.tableId, [...ids]), isNotNull(guestTableOrders.pending)));
  for (const id of ids) await allowTableOrders(tx, id);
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

export async function closeEndedOrders(tx: Transaction, at: Date, tableId?: string) {
  const orders = guestTableOrders;
  const rows = await tx
    .select({ id: orders.submissionId, pending: orders.pending })
    .from(orders)
    .where(
      and(
        isNotNull(orders.pending),
        tableId === undefined ? undefined : inArray(orders.tableId, approvalTables(tableId)),
      ),
    );
  for (const { id, pending } of rows) {
    if (pending && (await endedGuestVisit(tx, pending.visit, at.getTime()))) {
      await tx
        .update(orders)
        .set({ pending: null, reason: "visit.ended" })
        .where(eq(orders.submissionId, id));
    }
  }
}

export async function tableGuestOrders(tx: Transaction, at: Date) {
  await closeEndedOrders(tx, at);
  const orders = guestTableOrders;
  const rows = await tx
    .select({
      submissionId: orders.submissionId,
      tableId: orders.tableId,
      zoneId: diningTables.zoneId,
      room: floorZones.name,
      table: diningTables.label,
      dishes: orders.dishes,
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
