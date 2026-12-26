import { departments, floorZones, type Transaction } from "@waitron/db";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import { assertNoCounterTables } from "./counter-zone-tables.js";
import { effectiveOrderStart } from "./zone-order-start.js";

export function activeServiceZones(tx: Transaction, affected?: SQL) {
  return tx
    .select({
      id: floorZones.id,
      name: floorZones.name,
      departmentId: departments.id,
      departmentName: departments.name,
      zoneOrderStart: floorZones.orderStart,
      departmentOrderStart: departments.orderStart,
      zonePaidWhen: floorZones.paidWhen,
      departmentPaidWhen: departments.paidWhen,
      tablePayFirst: floorZones.tablePayFirst,
      tableOrdering: floorZones.tableOrdering,
      orderDeviceId: floorZones.orderDeviceId,
      active: floorZones.active,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(and(affected, eq(floorZones.active, true), eq(departments.active, true)))
    .orderBy(floorZones.displayOrder, floorZones.name, floorZones.id);
}

export async function applyCounterService(
  tx: Transaction,
  affected: SQL,
  field: "orderStart" | "departmentId",
) {
  await assertNoCounterTables(tx, affected, field);
  const counters = (await activeServiceZones(tx, affected))
    .filter(
      (row) =>
        row.tableOrdering !== "off" &&
        effectiveOrderStart(row.zoneOrderStart, row.departmentOrderStart) === "counter",
    )
    .map((row) => row.id);
  if (counters.length)
    await tx
      .update(floorZones)
      .set({ tableOrdering: "off" })
      .where(inArray(floorZones.id, counters));
}
