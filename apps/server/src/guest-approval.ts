import { survivingParty } from "./party-allergy.js";
import { abandonUnusedSeat, awaitingReview, guestControlsPayment } from "./guest-reservations.js";
import { VENUE_SERVICE } from "./modules.js";
import type { DeviceBinding } from "./device-session.js";
import { endedGuestVisit } from "./guest-visit.js";
import {
  billPayments,
  partyTables,
  departments,
  diningTables,
  floorZones,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { type SQL, isNull, sql, inArray, and, eq, or, isNotNull } from "drizzle-orm";

export function recentTableOrders(tx: Transaction, tableId: string, at: Date) {
  const cutoff = new Date(at.getTime() - 600000).toISOString();
  return tx.get<{ dishes: number; cents: number }>(sql`
    select coalesce(sum(dishes), 0) as dishes, coalesce(sum(cents), 0) as cents
    from guest_table_orders
    where ((sent_at > ${cutoff} and sent_at <= ${at.toISOString()})
           or (sent_at is null and pending is not null
               and pending ->> '$.approved' = 1
               and ((accepted_bill_id is not null and ${guestControlsPayment})
                    or (pending ->> '$.details.arrivedAt' > ${cutoff}
                        and pending ->> '$.details.arrivedAt' <= ${at.toISOString()}))))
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

export async function waitingForPayment(tx: Transaction, partyId: string, now: number) {
  const { submissionId, tableId, pending, acceptedBillId } = guestTableOrders;
  const rows = await tx
    .select({ submissionId, tableId, pending, cents: guestTableOrders.cents })
    .from(guestTableOrders)
    .innerJoin(partyTables, eq(partyTables.tableId, tableId))
    .where(
      and(
        eq(partyTables.partyId, partyId),
        isNull(partyTables.leftAt),
        isNull(acceptedBillId),
        isNotNull(pending),
      ),
    );
  const waiting = [];
  for (const row of rows)
    if (
      row.pending?.approved &&
      row.pending.partyId &&
      (await survivingParty(tx, row.pending.partyId)) === partyId &&
      !(await endedGuestVisit(tx, row.pending.visit, now))
    )
      waiting.push({
        submissionId: row.submissionId,
        tableId: row.tableId,
        cents: row.cents,
        lines: row.pending.details.lines,
      });
  return waiting;
}

export async function floorGuestPayments(tx: Transaction, seated: Set<string>, now: number) {
  const { pending, acceptedBillId } = guestTableOrders;
  const rows = await tx
    .select({ pending, acceptedBillId, phone: billPayments.phoneId, seatedAt: partyTables.partyId })
    .from(guestTableOrders)
    .leftJoin(
      partyTables,
      and(eq(partyTables.tableId, guestTableOrders.tableId), isNull(partyTables.leftAt)),
    )
    .leftJoin(
      billPayments,
      and(
        eq(billPayments.workingOrderId, acceptedBillId),
        eq(billPayments.state, "pending"),
        isNotNull(billPayments.phoneId),
      ),
    )
    .where(
      and(
        isNull(guestTableOrders.sentAt),
        isNotNull(pending),
        or(
          isNotNull(billPayments.phoneId),
          and(isNull(acceptedBillId), inArray(partyTables.partyId, [...seated])),
        ),
      ),
    );
  const states = new Map<string, "waiting" | "online">();
  for (const row of rows) {
    if (!row.pending?.approved || !row.pending.partyId) continue;
    const partyId = await survivingParty(tx, row.pending.partyId);
    if (!seated.has(partyId)) continue;
    if (row.phone) states.set(partyId, "online");
    else if (
      !row.acceptedBillId &&
      row.seatedAt === partyId &&
      !states.has(partyId) &&
      !(await endedGuestVisit(tx, row.pending.visit, now))
    )
      states.set(partyId, "waiting");
  }
  return states;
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
    await abandonUnusedSeat(tx, pending);
  }
}

function assignedTill(deviceId: string) {
  return sql<number>`exists (select 1 from json_each(coalesce(${floorZones.orderDeviceIds}, ${departments.orderDeviceIds})) where value = ${deviceId})`;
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
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(and(awaitingReview(), assignedTill(device.deviceId)))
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
      assigned: deviceId ? assignedTill(deviceId) : sql<number>`0`,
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
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(or(awaitingReview(), eq(orders.reason, "declined")))
    .orderBy(sql`${orders}.rowid`);
  const selected =
    deviceId && rows.length
      ? (await VENUE_SERVICE.readDeviceZoneSelection(tx, deviceId)).selectedZoneIds
      : [];
  return rows.map(({ pending, assigned, ...row }) =>
    pending
      ? {
          ...row,
          ...pending.details,
          arrivedAt: pending.details.reviewedAt ?? pending.details.arrivedAt,
          alert:
            selected.includes(row.zoneId) &&
            (assigned === 1 ||
              at.getTime() - Date.parse(pending.details.reviewedAt ?? pending.details.arrivedAt) >=
                90000),
        }
      : {
          tableId: row.tableId,
          submissionId: row.submissionId,
          reason: row.reason,
          zoneId: row.zoneId,
        },
  );
}
