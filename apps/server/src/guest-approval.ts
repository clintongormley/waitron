import { bumpPartyRevision } from "./parties.js";
import { VENUE_SERVICE } from "./modules.js";
import type { DeviceBinding } from "./device-session.js";
import { endedGuestVisit } from "./guest-visit.js";
import {
  workingOrders,
  workingOrderLines,
  orderDrafts,
  billPayments,
  diningTables,
  floorZones,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { type SQL, isNull, notExists, sql, inArray, and, eq, or, isNotNull } from "drizzle-orm";

export function awaitingReview() {
  const { pending } = guestTableOrders;
  return and(isNotNull(pending), sql`${pending} ->> '$.payBy' is null`);
}

export function recentTableOrders(tx: Transaction, tableId: string, at: Date) {
  const cutoff = new Date(at.getTime() - 600000).toISOString();
  return tx.get<{ dishes: number; cents: number }>(sql`
    select coalesce(sum(dishes), 0) as dishes, coalesce(sum(cents), 0) as cents
    from guest_table_orders
    where ((sent_at > ${cutoff} and sent_at <= ${at.toISOString()})
           or (sent_at is null and pending is not null
               and (accepted_bill_id is not null or pending ->> '$.payBy' > ${at.toISOString()})))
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
  await endGuestOrders(tx, inArray(guestTableOrders.tableId, [...ids]));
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
  return endGuestOrders(
    tx,
    tableId === undefined ? undefined : inArray(guestTableOrders.tableId, approvalTables(tableId)),
    at,
  );
}

export async function endGuestOrders(tx: Transaction, scope: SQL | undefined, checkVisitAt?: Date) {
  const orders = guestTableOrders;
  // A reserved round belongs to payment recovery even after the phone loses access.
  const rows = await tx
    .select({ id: orders.submissionId, pending: orders.pending })
    .from(orders)
    .where(and(isNotNull(orders.pending), isNull(orders.acceptedBillId), scope));
  for (const { id, pending } of rows) {
    if (
      !pending ||
      (checkVisitAt && !(await endedGuestVisit(tx, pending.visit, checkVisitAt.getTime())))
    )
      continue;
    await tx
      .update(orders)
      .set({ pending: null, reason: "visit.ended" })
      .where(eq(orders.submissionId, id));
    if (pending.payBy) await abandonUnusedSeat(tx, pending);
  }
}

export async function waitingTables(tx: Transaction, device: DeviceBinding, now: number) {
  if (device.formFactor !== "pos" || !device.capabilities.includes("take-orders")) return [];
  const rows = await tx
    .select({
      table: diningTables.label,
      zoneId: diningTables.zoneId,
      pending: guestTableOrders.pending,
    })
    .from(guestTableOrders)
    .innerJoin(diningTables, eq(diningTables.id, guestTableOrders.tableId))
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .where(and(awaitingReview(), eq(floorZones.orderDeviceId, device.deviceId)))
    .orderBy(sql`${guestTableOrders}.rowid`);
  if (!rows.length) return [];
  const { selectedZoneIds } = await VENUE_SERVICE.readDeviceZoneSelection(tx, device.deviceId);
  const labels: string[] = [];
  for (const { table, zoneId, pending } of rows)
    if (
      pending &&
      selectedZoneIds.includes(zoneId) &&
      !(await endedGuestVisit(tx, pending.visit, now))
    )
      labels.push(table);
  return labels;
}

export async function tableGuestOrders(tx: Transaction, at: Date, deviceId?: string) {
  await closeEndedOrders(tx, at);
  const orders = guestTableOrders;
  const rows = await tx
    .select({
      submissionId: orders.submissionId,
      tableId: orders.tableId,
      zoneId: diningTables.zoneId,
      orderDeviceId: floorZones.orderDeviceId,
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
    .where(or(awaitingReview(), eq(orders.reason, "declined")))
    .orderBy(sql`${orders}.rowid`);
  const selected =
    deviceId && rows.length
      ? (await VENUE_SERVICE.readDeviceZoneSelection(tx, deviceId)).selectedZoneIds
      : [];
  return rows.map(({ pending, orderDeviceId, ...row }) =>
    pending
      ? {
          ...row,
          ...pending.details,
          alert:
            selected.includes(row.zoneId) &&
            (orderDeviceId === deviceId ||
              at.getTime() - Date.parse(pending.details.arrivedAt) >= 90000),
        }
      : {
          tableId: row.tableId,
          submissionId: row.submissionId,
          reason: row.reason,
          zoneId: row.zoneId,
        },
  );
}

export async function expireGuestApprovals(
  tx: Transaction,
  trigger: Date | "copy",
  cancelledBill?: string,
) {
  const { pending, acceptedBillId } = guestTableOrders;
  const due = await tx
    .select()
    .from(guestTableOrders)
    .where(
      and(
        isNotNull(pending),
        cancelledBill
          ? eq(acceptedBillId, cancelledBill)
          : trigger === "copy"
            ? sql`${pending} ->> '$.payBy' is not null`
            : sql`${pending} ->> '$.payBy' <= ${trigger.toISOString()}`,
      ),
    );
  for (const row of due) {
    if (row.acceptedBillId) {
      const bill = workingOrders;
      const ended = await tx
        .update(bill)
        .set({ status: "abandoned" })
        .where(
          and(
            eq(bill.id, row.acceptedBillId),
            eq(bill.status, "open"),
            eq(bill.beforeRestore, false),
            notExists(
              tx
                .select()
                .from(billPayments)
                .where(
                  and(
                    eq(billPayments.workingOrderId, bill.id),
                    or(
                      isNull(billPayments.phoneId),
                      trigger === "copy"
                        ? eq(billPayments.state, "received")
                        : inArray(billPayments.state, ["received", "pending"]),
                    ),
                  ),
                ),
            ),
          ),
        )
        .returning({ partyId: bill.partyId })
        .get();
      if (!ended) continue;
      if (ended.partyId) await bumpPartyRevision(tx, ended.partyId);
      await tx
        .update(guestTableOrders)
        .set({ acceptedBillId: null })
        .where(eq(guestTableOrders.submissionId, row.submissionId));
      if (trigger !== "copy" && row.pending?.payBy && row.pending.payBy > trigger.toISOString())
        continue;
    }
    await tx
      .update(guestTableOrders)
      .set({ pending: null, reason: trigger === "copy" ? "withdrawn" : "expired" })
      .where(eq(guestTableOrders.submissionId, row.submissionId));
    await abandonUnusedSeat(tx, row.pending);
  }
}

export async function abandonUnusedSeat(
  tx: Transaction,
  pending: typeof guestTableOrders.$inferSelect.pending,
) {
  const partyId = pending?.partyId;
  if (!partyId || pending.visit.partyId) return;
  const bill = workingOrders;
  const abandoned = await tx
    .update(bill)
    .set({ status: "abandoned" })
    .where(and(eq(bill.source, "customer"), unusedSeat(tx, partyId)))
    .returning({ id: bill.id })
    .get();
  if (abandoned) await bumpPartyRevision(tx, partyId);
}

export function unusedSeat(tx: Transaction, partyId: string) {
  const bill = workingOrders;
  return and(
    eq(bill.partyId, partyId),
    eq(bill.billNumber, 1),
    notExists(
      tx
        .select()
        .from(guestTableOrders)
        .where(
          and(
            awaitingReview(),
            sql`${guestTableOrders.pending} ->> '$.body.table.bill.billId' = ${bill.id}`,
          ),
        ),
    ),
    eq(bill.status, "open"),
    notExists(
      tx.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, bill.id)),
    ),
    notExists(
      tx
        .select()
        .from(orderDrafts)
        .where(and(eq(orderDrafts.billId, bill.id), eq(orderDrafts.state, "open"))),
    ),
    notExists(tx.select().from(billPayments).where(eq(billPayments.workingOrderId, bill.id))),
  );
}
