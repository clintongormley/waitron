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

interface BookingFloorLayout extends ScheduledFloorLayout {
  groupId: string | null;
  groupLabel: string | null;
  tableLabel: string;
}

export async function bookingFloorLayouts(
  tx: Transaction,
  slots: readonly FloorBookingSlot[],
  schedule?: readonly (ScheduledFloorLayout | undefined)[],
): Promise<readonly (BookingFloorLayout | undefined)[]> {
  if (slots.length === 0) return [];
  const group = alias(floorPlanTables, "booking_group");
  const rows = await tx
    .select({
      tableId: diningTables.id,
      zoneId: diningTables.zoneId,
      setId: floorPlans.setId,
      liveLabel: diningTables.label,
      planLabel: floorPlanTables.label,
      groupId: group.id,
      groupLabel: group.label,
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
  const tableOf = new Map(rows.map((row) => [row.tableId, row]));
  const placedGroup = new Map(rows.map((row) => [`${row.tableId}/${row.setId}`, row]));
  const layouts =
    schedule ??
    (await VENUE_SERVICE.scheduledFloorLayouts(
      tx,
      slots.map((slot) => ({
        ...slot,
        zoneId: tableOf.get(slot.tableId)?.zoneId ?? "",
      })),
    ));
  return layouts.map((layout, index) => {
    const tableId = slots[index]!.tableId;
    const table = tableOf.get(tableId);
    if (layout === undefined || table === undefined) return undefined;
    const group = layout.inEffect ? placedGroup.get(`${tableId}/${layout.setId}`) : undefined;
    return {
      ...layout,
      groupId: group?.groupId ?? null,
      groupLabel: group?.groupLabel ?? null,
      tableLabel: table.planLabel ?? table.liveLabel,
    };
  });
}
