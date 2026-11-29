import { diningTables, readVenueClock } from "@waitron/db";
import type { CoreServices } from "@waitron/module";
import { isLocalDate, localTimeOccurrences } from "@waitron/venue-service";
import { eq } from "drizzle-orm";
import { placeOf } from "./floor-booking-warnings.js";
import { zoneLayoutsOn } from "./floor-layout-due.js";
import { layoutTables } from "./floor-plan.js";

export const bookingTableOffLayout: CoreServices["bookingTableOffLayout"] = async (
  tx,
  { tableId, date, time },
) => {
  const [table] = await tx
    .select({ zoneId: diningTables.zoneId, planTableId: diningTables.planTableId })
    .from(diningTables)
    .where(eq(diningTables.id, tableId));
  if (table?.planTableId == null || !isLocalDate(date)) return undefined;

  const { timeZone } = await readVenueClock(tx);
  const [instant] = localTimeOccurrences(date, time, timeZone);
  if (instant === undefined) return undefined;

  const { zoneId, planTableId } = table;
  const { rows, states } = await zoneLayoutsOn(tx, [zoneId], instant, null);
  const plan = rows.get(zoneId);
  if (plan === undefined) return undefined;

  const tables = await layoutTables(tx, zoneId, plan.id);
  const placements = new Map(tables.map((entry) => [entry.id, entry]));
  if (placeOf(placements.get(planTableId), placements) !== undefined) return undefined;
  return states.get(zoneId)?.due?.setName;
};
