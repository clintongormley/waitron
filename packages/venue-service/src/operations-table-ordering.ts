import { floorZones, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { and, eq } from "drizzle-orm";
import { resolveZoneContext } from "./operations.js";

export async function saveTableOrdering(tx: Transaction, zoneId: string, mode: unknown) {
  if (
    (mode !== "off" && mode !== "once_seated" && mode !== "on_their_own") ||
    (await resolveZoneContext(tx, zoneId)).serviceMode !== "table_tab"
  )
    throw new AppError("management.request_invalid", { field: "mode" });
  const [saved] = await tx
    .update(floorZones)
    .set({ tableOrdering: mode })
    .where(
      and(
        eq(floorZones.id, zoneId),
        mode === "off" ? undefined : eq(floorZones.tablePayFirst, false),
      ),
    )
    .returning({ id: floorZones.id });
  if (!saved) throw new AppError("management.request_invalid", { field: "mode" });
}
