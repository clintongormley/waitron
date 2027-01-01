import { and, eq, inArray } from "drizzle-orm";
import { kitchenStations } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";

/** Refuses `route.station_inactive`, naming the first of the stations that is missing, or
 * switched off when only `active` ones are accepted; one query however many are named. */
export async function requireMakeAtStation(
  tx: Transaction,
  stationIds: string | readonly string[],
  accepts: "active" | "existing" = "active",
): Promise<void> {
  const named = [...new Set(typeof stationIds === "string" ? [stationIds] : stationIds)];
  if (named.length === 0) return;
  const found = await tx
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(
      accepts === "active"
        ? and(inArray(kitchenStations.id, named), eq(kitchenStations.active, true))
        : inArray(kitchenStations.id, named),
    );
  const kept = new Set(found.map((station) => station.id));
  const missing = named.find((stationId) => !kept.has(stationId));
  if (missing !== undefined) throw new AppError("route.station_inactive", { stationId: missing });
}

export async function availableStations(
  tx: Transaction,
  at: Date,
): Promise<readonly { id: string; name: string; open: boolean }[]> {
  const states = await VENUE_SERVICE.stationStates(tx, at);
  return [...states].map(([id, { name, open }]) => ({ id, name, open }));
}
