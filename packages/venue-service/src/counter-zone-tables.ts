import { and, eq, exists, or, type SQL } from "drizzle-orm";
import { diningTables, floorPlanTables, floorZones, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";

export async function assertNoCounterTables(
  tx: Transaction,
  affectedZones: SQL,
  field: "orderStart" | "departmentId",
): Promise<void> {
  const [counter] = await tx
    .select({
      zoneName: floorZones.name,
    })
    .from(floorZones)
    .where(
      and(
        affectedZones,
        eq(floorZones.orderStart, "counter"),
        eq(floorZones.active, true),
        or(
          exists(
            tx
              .select({ id: floorPlanTables.id })
              .from(floorPlanTables)
              .where(eq(floorPlanTables.zoneId, floorZones.id)),
          ),
          exists(
            tx
              .select({ id: diningTables.id })
              .from(diningTables)
              .where(and(eq(diningTables.zoneId, floorZones.id), eq(diningTables.onFloor, true))),
          ),
        ),
      ),
    )
    .limit(1);
  if (counter !== undefined)
    throw new AppError("zone.counter_has_tables", { field, zoneName: counter.zoneName });
}
