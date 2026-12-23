import { eq } from "drizzle-orm";
import { diningTables, floorZones, tableMerges, type Transaction } from "@waitron/db";
import type { FloorAnnotator } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { currentGuestMenu } from "./customer-menu-public-view.js";
import { VENUE_SERVICE } from "./modules.js";
import { tableCondition } from "./working-order-table-state.js";

export async function guestTableHeader(
  tx: Transaction,
  visit: { tableId: string; partyId: string | null },
  at: Date,
  hours: (zoneId: string) => Promise<"open" | "area_closed" | "outside_hours"> = async (zoneId) =>
    (await currentGuestMenu(tx, zoneId, at)).state,
  booking?: NonNullable<FloorAnnotator["seating"]>["read"],
) {
  const [row] = await tx
    .select({
      place: floorZones.id,
      area: floorZones.name,
      mode: floorZones.tableOrdering,
      label: diningTables.label,
      today: diningTables.todayName,
      group: tableMerges.name,
      mergeId: diningTables.mergeId,
      needsClearingSince: diningTables.needsClearingSince,
    })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .leftJoin(tableMerges, eq(tableMerges.id, diningTables.mergeId))
    .where(eq(diningTables.id, visit.tableId));
  if (!row) throw new AppError("table.not_found", { tableId: visit.tableId });
  const { tablePayFirst } = await VENUE_SERVICE.resolveZoneContext(tx, row.place);
  const header = (state: string, bookedFor: string | null = null) => ({
    place: row.place,
    table: { name: row.group ?? row.today ?? row.label, area: row.area },
    payFirst: tablePayFirst,
    ordering: { state, bookedFor },
  });
  if (row.mode === "off") return header("menu_only");
  const service = await hours(row.place);
  if (service !== "open") return header(service);
  const members =
    row.mergeId === null
      ? [{ id: visit.tableId, needsClearingSince: row.needsClearingSince }]
      : await tx
          .select({ id: diningTables.id, needsClearingSince: diningTables.needsClearingSince })
          .from(diningTables)
          .where(eq(diningTables.mergeId, row.mergeId));
  const times: string[] = [];
  for (const member of members) {
    if (tableCondition({ ...member, held: visit.partyId !== null }) === "needs_clearing")
      return header("to_clear");
    const due = await booking?.(tx, at, member.id);
    if (due) times.push(due.time);
  }
  if (times.length) return header("booked_soon", times.sort()[0]);
  return header(row.mode === "once_seated" && visit.partyId === null ? "not_seated" : "open");
}
