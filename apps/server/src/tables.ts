// Side-effect only: keeps this host's error registry (errors.ts) reachable from a file that throws
// its codes.
import "./errors.js";
import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import { compareNamedLabels, cutoverForBusinessDay, AppError } from "@waitron/shared";
import {
  departments,
  tableInService,
  diningTables,
  floorZones,
  readVenueClock,
  refusalOn,
  UNIQUE_VIOLATION,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import type { SQL, SQLWrapper } from "drizzle-orm";

/** `createdAt` is an ISO string. */
export interface DiningTable {
  id: string;
  label: string;
  zoneId: string;
  zone: string;
  orderStart: "table" | "counter";
  /** Seats on today's floor, or null when it is not on it. */
  seats: number | null;
  department: { id: string; name: string };
  planTableId: string | null;
  createdAt: string;
  /** The one business day a table deleted from its zone's plan can still be booked for. */
  onlyOn?: string;
  /** The local time `onlyOn` starts. */
  dayStart?: string;
}

export function tableOnlyOn(tableId: SQLWrapper): SQL<string | null> {
  return sql`(
    select z.today_business_day
    from dining_tables t
    inner join floor_zones z on z.id = t.zone_id
    where t.id = ${tableId} and t.plan_table_id is null
      and exists (select 1 from floor_plans p where p.zone_id = z.id)
  )`;
}

export async function listTables(
  tx: Transaction,
  _now: Date,
  options: { includeDisabled?: boolean | "planned" } = {},
): Promise<DiningTable[]> {
  const rows = await tx
    .select({
      id: diningTables.id,
      department: { id: departments.id, name: departments.name },
      label: diningTables.label,
      zoneId: sql<string>`${diningTables.zoneId}`,
      zone: floorZones.name,
      orderStart: floorZones.orderStart,
      seats: diningTables.todaySeats,
      planTableId: diningTables.planTableId,
      createdAt: diningTables.createdAt,
      onlyOn: tableOnlyOn(diningTables.id),
    })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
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
  const clock = rows.some(({ onlyOn }) => onlyOn !== null) ? await readVenueClock(tx) : null;
  return rows.map(({ onlyOn, ...table }) => ({
    ...table,
    ...(onlyOn !== null && { onlyOn, dayStart: cutoverForBusinessDay(clock!, onlyOn) }),
  }));
}

export interface FloorZone {
  id: string;
  name: string;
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
      active: floorZones.active,
    })
    .from(floorZones)
    .where(eq(floorZones.active, true))
    .then((rows) => rows.sort(compareNamedLabels));
}

export async function updateZone(
  tx: Transaction,
  id: string,
  patch: { name: string },
): Promise<void> {
  const [target] = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(and(eq(floorZones.id, id), eq(floorZones.active, true)));
  if (target === undefined) throw new AppError("zone.not_found", { zoneId: id });
  let updated: { id: string }[];
  try {
    updated = await tx
      .update(floorZones)
      .set({ name: patch.name })
      .where(eq(floorZones.id, id))
      .returning({ id: floorZones.id });
  } catch (error) {
    if (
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
