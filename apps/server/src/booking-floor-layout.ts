import { diningTables } from "@waitron/db";
import type { CoreServices, CustomerBookings, TableRemoval } from "@waitron/module";
import { bookingRoom, bookingRoomFor } from "./booking-room.js";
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
  if (table === undefined) return undefined;
  const arrival = await bookingRoom.arrival(tx, { date, time });
  if (!arrival) return undefined;

  const { zoneId, planTableId } = table;
  const day = planTableId === null ? arrival.businessDay : null;
  const { rows, states } = await zoneLayoutsOn(tx, [zoneId], arrival.instant, day);
  const plan = rows.get(zoneId);
  if (plan === undefined) return undefined;

  const { recorded, due } = states.get(zoneId)!;
  if (planTableId === null) {
    // Deleted from the plan: it stands only until its zone is laid out again.
    const sameService = recorded?.occurrence == null || recorded.occurrence === due?.occurrence;
    if (recorded?.setId === due?.setId && sameService) return undefined;
  } else {
    const tables = await layoutTables(tx, zoneId, plan.id);
    const placements = new Map(tables.map((entry) => [entry.id, entry]));
    if (placeOf(placements.get(planTableId), placements) !== undefined) return undefined;
  }
  return due?.setName;
};

export function bookingFloorFor(
  removals: readonly TableRemoval[],
  now: () => Date,
  customers?: CustomerBookings,
) {
  const moveZoneBookings: CoreServices["moveZoneBookings"] = async (tx, zoneId, departmentId) => {
    const at = now();
    for (const module of removals) await module.moveZoneBookings?.(tx, zoneId, departmentId, at);
  };
  return { bookingRoom: bookingRoomFor(now, customers), bookingTableOffLayout, moveZoneBookings };
}
