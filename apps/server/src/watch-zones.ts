import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { diningTables, partySurvivors, partyTables, workingOrders } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { inIds } from "./in-ids.js";
import { VENUE_SERVICE } from "./modules.js";

/** What {@link orderWatchZones} reads of an order. */
export interface ZonedOrder {
  id: string;
  partyId: string | null;
  deliveryTableId: string | null;
}

export async function pickupZones(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<Map<string, string>> {
  if (orderIds.length === 0) return new Map();
  const eligible = await tx
    .select({
      id: workingOrders.id,
      departmentId: workingOrders.departmentId,
      serviceMode: workingOrders.serviceMode,
    })
    .from(workingOrders)
    .where(
      and(
        inIds(workingOrders.id, orderIds),
        eq(workingOrders.status, "settled"),
        isNull(workingOrders.partyId),
        isNull(workingOrders.deliveryTableId),
      ),
    );
  if (eligible.length === 0) return new Map();
  const paid = await VENUE_SERVICE.paidTransferDestinations(
    tx,
    eligible.map((row) => row.id),
  );
  const firstCounter = new Map<string, string>();
  const counters = new Set<string>();
  for (const zone of await VENUE_SERVICE.listServiceZones(tx)) {
    if (zone.serviceMode === "table_tab") continue;
    counters.add(zone.id);
    if (!firstCounter.has(zone.departmentId)) firstCounter.set(zone.departmentId, zone.id);
  }
  const zones = new Map<string, string>();
  for (const order of eligible) {
    const destination = paid.get(order.id);
    if (destination && counters.has(destination.zoneId)) {
      zones.set(order.id, destination.zoneId);
      continue;
    }
    if (!destination && order.serviceMode !== "table_tab") continue;
    const departmentId = destination?.departmentId ?? order.departmentId;
    const zone = departmentId === null ? undefined : firstCounter.get(departmentId);
    if (zone !== undefined) zones.set(order.id, zone);
  }
  return zones;
}

/** The current zone of each order's food, keyed by order. */
export async function orderWatchZones(
  tx: Transaction,
  orders: readonly ZonedOrder[],
): Promise<Map<string, string | null>> {
  if (orders.length === 0) return new Map();
  const partyTablesById = await partyWatchZones(
    tx,
    orders.flatMap((order) => order.partyId ?? []),
  );

  const deliveryIds = [...new Set(orders.flatMap((order) => order.deliveryTableId ?? []))];
  const deliveryRows =
    deliveryIds.length === 0
      ? []
      : await tx
          .select({ id: diningTables.id, zoneId: diningTables.zoneId })
          .from(diningTables)
          .where(inArray(diningTables.id, deliveryIds));
  const deliveryZones = new Map(deliveryRows.map((row) => [row.id, row.zoneId]));
  const zones = new Map<string, string | null>();
  const unresolved: string[] = [];
  for (const order of orders) {
    const partyZone = order.partyId === null ? null : partyTablesById.get(order.partyId);
    const deliveryZone =
      order.deliveryTableId === null ? null : deliveryZones.get(order.deliveryTableId);
    const zone = partyZone ?? deliveryZone;
    if (zone === null || zone === undefined) unresolved.push(order.id);
    else zones.set(order.id, zone);
  }
  if (unresolved.length > 0) {
    const pickup = await pickupZones(tx, unresolved);
    const recorded = await VENUE_SERVICE.findOrderZones(tx, unresolved);
    for (const id of unresolved) zones.set(id, pickup.get(id) ?? recorded.get(id) ?? null);
  }
  return zones;
}

/** Each party's zone, read from its first active table, or its survivor's once it has none; a
 *  party absent from the map sits at no table. */
export async function partyWatchZones(
  tx: Transaction,
  ids: readonly string[],
): Promise<Map<string, string | null>> {
  const partyIds = [...new Set(ids)];
  const partyTablesById = await activePartyZones(tx, partyIds);
  const seatless = partyIds.filter((id) => !partyTablesById.has(id));
  if (seatless.length > 0) {
    const survivors = await partySurvivors(tx, seatless);
    const unread = [...new Set(survivors.values())].filter((id) => !partyTablesById.has(id));
    const survivorTables = await activePartyZones(tx, unread);
    for (const id of seatless) {
      const survivor = survivors.get(id);
      if (survivor !== undefined) {
        const zone = partyTablesById.get(survivor) ?? survivorTables.get(survivor);
        if (zone !== undefined) partyTablesById.set(id, zone);
      }
    }
  }
  return partyTablesById;
}

async function activePartyZones(
  tx: Transaction,
  partyIds: readonly string[],
): Promise<Map<string, string | null>> {
  if (partyIds.length === 0) return new Map();
  const rows = await tx
    .select({ partyId: partyTables.partyId, zoneId: diningTables.zoneId })
    .from(partyTables)
    .innerJoin(diningTables, eq(diningTables.id, partyTables.tableId))
    .where(and(inArray(partyTables.partyId, [...partyIds]), isNull(partyTables.leftAt)))
    .orderBy(partyTables.joinedAt, sql`${partyTables}.rowid`);
  const zones = new Map<string, string | null>();
  for (const row of rows) if (!zones.has(row.partyId)) zones.set(row.partyId, row.zoneId);
  return zones;
}
