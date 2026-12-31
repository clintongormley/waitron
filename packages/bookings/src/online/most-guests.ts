import { and, eq, isNotNull } from "drizzle-orm";
import {
  floorPlanPlacements,
  floorPlans,
  floorPlanTables,
  floorZones,
  tableTypes,
  type Transaction,
} from "@waitron/db";
import { lineSeats } from "@waitron/shared";
import { MAX_PARTY } from "./profile.js";

/** The most guests one table, or one join of tables, takes in any layout of the department's
 *  active zones, at most `MAX_PARTY`; null without tables. Joins follow `arrange/join-tables.ts`. */
export async function readMostGuests(
  tx: Transaction,
  departmentId: string,
): Promise<number | null> {
  return Math.max(0, ...(await zoneCapacities(tx, departmentId)).values()) || null;
}

export async function zoneCapacities(tx: Transaction, departmentId: string) {
  const rows = await tx
    .select({
      zoneId: floorZones.id,
      planId: floorPlanPlacements.planId,
      table: floorPlanTables,
      type: tableTypes,
    })
    .from(floorPlanPlacements)
    .innerJoin(floorPlans, eq(floorPlans.id, floorPlanPlacements.planId))
    .innerJoin(floorZones, eq(floorZones.id, floorPlans.zoneId))
    .innerJoin(floorPlanTables, eq(floorPlanTables.id, floorPlanPlacements.planTableId))
    .leftJoin(tableTypes, eq(tableTypes.id, floorPlanTables.typeId))
    .where(
      and(
        eq(floorZones.departmentId, departmentId),
        eq(floorZones.active, true),
        isNotNull(floorPlanPlacements.x),
      ),
    );
  const layouts = new Map<string, typeof rows>();
  for (const row of rows) {
    const layout = layouts.get(row.planId);
    if (layout === undefined) layouts.set(row.planId, [row]);
    else layout.push(row);
  }
  const capacities = new Map<string, number>();
  for (const layout of layouts.values()) {
    const { zoneId } = layout[0]!;
    let most = capacities.get(zoneId) ?? 0;
    const placed = new Set(layout.map(({ table }) => table.id));
    // A layout that places a joined table reads its parts as off.
    const tables = layout.filter(
      ({ table: { partOfTableId } }) => partOfTableId === null || !placed.has(partOfTableId),
    );
    for (const { table } of tables) most = Math.max(most, table.seats ?? 0);
    // Only a table joined in the plan has no type, and it joins no other.
    const figures = (fixed: boolean) =>
      tables.flatMap(({ table, type }) => (type !== null && table.fixed === fixed ? [type] : []));
    const moveable = figures(false);
    // From two tables on, one more never makes a line seat fewer, so the whole line is the best.
    for (const anchor of [[], ...figures(true).map((type) => [type])])
      if (moveable.length + anchor.length > 1)
        most = Math.max(most, lineSeats([...moveable, ...anchor]));
    capacities.set(zoneId, Math.min(most, MAX_PARTY));
  }
  return capacities;
}
