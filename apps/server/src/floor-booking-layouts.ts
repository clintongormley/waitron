import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  diningTables,
  floorPlanPlacements,
  floorPlans,
  floorPlanTables,
  type Transaction,
} from "@waitron/db";
import type { FloorBookingSlot, ScheduledFloorLayout } from "@waitron/module";
import { VENUE_SERVICE } from "./modules.js";

export async function bookingFloorLayouts(
  tx: Transaction,
  slots: readonly FloorBookingSlot[],
): Promise<readonly ((ScheduledFloorLayout & { groupLabel: string | null }) | undefined)[]> {
  if (slots.length === 0) return [];
  const group = alias(floorPlanTables, "booking_group");
  const rows = await tx
    .select({
      tableId: diningTables.id,
      zoneId: diningTables.zoneId,
      setId: floorPlans.setId,
      label: group.label,
    })
    .from(diningTables)
    .leftJoin(floorPlanTables, eq(floorPlanTables.id, diningTables.planTableId))
    .leftJoin(group, eq(group.id, floorPlanTables.partOfTableId))
    .leftJoin(
      floorPlanPlacements,
      and(eq(floorPlanPlacements.planTableId, group.id), isNotNull(floorPlanPlacements.x)),
    )
    .leftJoin(floorPlans, eq(floorPlans.id, floorPlanPlacements.planId))
    .where(inArray(diningTables.id, [...new Set(slots.map(({ tableId }) => tableId))]));
  const zoneOf = new Map(rows.map(({ tableId, zoneId }) => [tableId, zoneId]));
  const placedGroup = new Map(
    rows.flatMap(({ tableId, setId, label }) =>
      setId === null || label === null ? [] : [[`${tableId}/${setId}`, label] as const],
    ),
  );
  const layouts = await VENUE_SERVICE.scheduledFloorLayouts(
    tx,
    slots.map((slot) => ({
      ...slot,
      zoneId: zoneOf.get(slot.tableId) ?? "",
    })),
  );
  return layouts.map(
    (layout, index) =>
      layout && {
        ...layout,
        groupLabel: placedGroup.get(`${slots[index]!.tableId}/${layout.setId}`) ?? null,
      },
  );
}
