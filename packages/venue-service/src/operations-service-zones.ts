import { compareNamedLabels } from "@waitron/shared";
import { departments, floorZones, type Transaction } from "@waitron/db";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { assertNoCounterTables } from "./counter-zone-tables.js";

export const effectiveTableOrdering = sql<"on" | "off">`case
  when ${floorZones.orderStart} = 'counter' then 'off'
  when ${floorZones.tableOrdering} is not null then ${floorZones.tableOrdering}
  when ${departments.phoneOrders} then 'on' else 'off' end`;

export function activeServiceZones(tx: Transaction, affected?: SQL) {
  return tx
    .select({
      id: floorZones.id,
      name: floorZones.name,
      departmentId: departments.id,
      departmentName: departments.name,
      zoneOrderStart: floorZones.orderStart,
      zonePaidWhen: floorZones.paidWhen,
      departmentPaidWhen: departments.paidWhen,
      tablePayFirst: floorZones.tablePayFirst,
      approveEveryOrder: floorZones.approveEveryOrder,
      phonePayment: floorZones.phonePayment,
      departmentPayment: departments.phonePayment,
      tableOrdering: effectiveTableOrdering,
      orderingOverride: floorZones.tableOrdering,
      orderDeviceIds: floorZones.orderDeviceIds,
      active: floorZones.active,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(and(affected, eq(floorZones.active, true), eq(departments.active, true)))
    .then((rows) => rows.sort(compareNamedLabels));
}

export async function applyCounterService(
  tx: Transaction,
  affected: SQL,
  field: "orderStart" | "departmentId",
) {
  await assertNoCounterTables(tx, affected, field);
  const counters = (await activeServiceZones(tx, affected))
    .filter((row) => row.orderingOverride !== "off" && row.zoneOrderStart === "counter")
    .map((row) => row.id);
  if (counters.length)
    await tx
      .update(floorZones)
      .set({ tableOrdering: "off" })
      .where(inArray(floorZones.id, counters));
}

export async function clearLoneCounterOverrides(tx: Transaction, departmentId: string) {
  const counters = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(
      and(
        eq(floorZones.departmentId, departmentId),
        eq(floorZones.active, true),
        eq(floorZones.orderStart, "counter"),
      ),
    )
    .limit(2);
  if (counters.length === 1)
    await tx
      .update(floorZones)
      .set({ paidWhen: null, collectionNumber: null })
      .where(eq(floorZones.id, counters[0]!.id));
}
