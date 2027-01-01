import {
  floorZones,
  kitchenStations,
  persons,
  type ActivityEntry,
  type Transaction,
} from "@waitron/db";
import { inArray } from "drizzle-orm";

export async function activityNames(tx: Transaction, entries: readonly ActivityEntry[]) {
  const stations = new Set<string>();
  const zones = new Set<string>();
  const approvers = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "zone.closed_action_confirmed") zones.add(entry.subjectId);
    if (entry.kind === "station.closed_for_day" || entry.kind === "station.reopened") {
      stations.add(entry.subjectId);
      if (entry.data.sendsTo) stations.add(entry.data.sendsTo);
      if (entry.data.authorizedBy !== entry.personId) approvers.add(entry.data.authorizedBy);
    }
  }

  async function names(
    table: typeof floorZones | typeof kitchenStations | typeof persons,
    ids: Set<string>,
  ) {
    if (!ids.size) return new Map<string, string>();
    const name = "displayName" in table ? table.displayName : table.name;
    const rows = await tx
      .select({ id: table.id, name })
      .from(table)
      .where(inArray(table.id, [...ids]));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  return {
    stations: await names(kitchenStations, stations),
    zones: await names(floorZones, zones),
    approvers: await names(persons, approvers),
  };
}
