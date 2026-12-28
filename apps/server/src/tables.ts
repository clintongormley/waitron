// Side-effect only: keeps this host's error registry (errors.ts) reachable from a file that throws
// its codes.
import "./errors.js";
import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import { tableInService, diningTables, floorZones, refusalOn, UNIQUE_VIOLATION } from "@waitron/db";
import type { Transaction } from "@waitron/db";

/** `createdAt` is an ISO string. */
export interface DiningTable {
  id: string;
  label: string;
  zoneId: string;
  planTableId: string | null;
  createdAt: string;
}

export async function listTables(
  tx: Transaction,
  _now: Date,
  options: { includeDisabled?: boolean | "planned" } = {},
): Promise<DiningTable[]> {
  return tx
    .select({
      id: diningTables.id,
      label: diningTables.label,
      zoneId: sql<string>`${diningTables.zoneId}`,
      planTableId: diningTables.planTableId,
      createdAt: diningTables.createdAt,
    })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .where(
      and(
        eq(floorZones.active, true),
        options.includeDisabled === "planned"
          ? or(eq(diningTables.onFloor, true), isNotNull(diningTables.planTableId))
          : options.includeDisabled
            ? undefined
            : tableInService(diningTables.id),
      ),
    )
    .orderBy(diningTables.label);
}

export interface FloorZone {
  id: string;
  name: string;
  displayOrder: number;
  active: boolean;
}

export async function listZones(
  tx: Transaction,
  _options: { includeInactive?: boolean } = {},
): Promise<FloorZone[]> {
  void _options;
  return tx
    .select({
      id: floorZones.id,
      name: floorZones.name,
      displayOrder: floorZones.displayOrder,
      active: floorZones.active,
    })
    .from(floorZones)
    .where(eq(floorZones.active, true))
    .orderBy(floorZones.name, floorZones.id);
}

export async function updateZone(
  tx: Transaction,
  id: string,
  patch: { name?: string; displayOrder?: number },
): Promise<void> {
  const [target] = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(and(eq(floorZones.id, id), eq(floorZones.active, true)));
  if (target === undefined) throw new AppError("zone.not_found", { zoneId: id });
  const set: { name?: string; displayOrder?: number } = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.displayOrder !== undefined) set.displayOrder = patch.displayOrder;

  let updated: { id: string }[];
  try {
    updated = await tx
      .update(floorZones)
      .set(set)
      .where(eq(floorZones.id, id))
      .returning({ id: floorZones.id });
  } catch (error) {
    if (
      patch.name !== undefined &&
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "floor_zones",
        columns: ["name"],
      })
    ) {
      throw new AppError("zone.name_taken", { name: patch.name });
    }
    throw error;
  }
  if (updated.length === 0) {
    throw new AppError("zone.not_found", { zoneId: id });
  }
}
