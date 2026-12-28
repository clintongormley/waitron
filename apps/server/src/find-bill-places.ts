import { sql, type SQL } from "drizzle-orm";
import type { TransactionsQuery } from "./find-bill-types.js";
import type { OrderZoneCondition } from "./zone-access.js";

export type Place = Pick<TransactionsQuery, "departmentId" | "zoneId">;

export function recordedPlace({ departmentId, zoneId }: Place): SQL {
  return sql`1
    ${departmentId ? sql`and place.department_id = ${departmentId}` : sql.empty()}
    ${zoneId ? sql`and place.zone_id = ${zoneId}` : sql.empty()}`;
}

export function orderAtPlace(id: SQL, place: Place): SQL {
  return sql`exists(select 1 from working_orders place where place.id = ${id} and ${recordedPlace(place)})`;
}

export function visibleAtPlace(
  place: Place,
  inZones?: OrderZoneCondition,
): OrderZoneCondition | undefined {
  if (!place.departmentId && !place.zoneId) return inZones;
  return (id) => sql`(${inZones?.(id) ?? sql`1`}) and ${orderAtPlace(id, place)}`;
}
