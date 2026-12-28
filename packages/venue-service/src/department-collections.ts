import { collectionSchedule, floorZones, workingOrders, type Transaction } from "@waitron/db";
import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";

export async function waitingCollections(
  tx: Transaction,
  zoneIds: string[],
  now: Date,
  action: "delete" | "table",
) {
  if (!zoneIds.length) return [];
  const rows = await tx
    .select({
      zoneId: floorZones.id,
      zoneName: floorZones.name,
      id: workingOrders.id,
      number: workingOrders.orderNumber,
      guest: collectionSchedule.name,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .innerJoin(floorZones, eq(floorZones.id, workingOrders.zoneId))
    .where(
      and(
        inArray(floorZones.id, zoneIds),
        isNull(collectionSchedule.cancelledAt),
        isNull(workingOrders.collectedAt),
        gt(collectionSchedule.wantedAt, new Date(now.getTime() - 86_400_000).toISOString()),
        inArray(
          workingOrders.status,
          action === "delete" ? ["settled"] : ["settled", "open", "placed"],
        ),
      ),
    )
    .orderBy(asc(workingOrders.orderNumber));
  return rows.map(({ zoneId, zoneName, id, number, guest }) => ({
    code: "zone.collection_waiting" as const,
    params: { zoneId, zoneName },
    targets: [{ id, name: `#${number} · ${guest}` }],
  }));
}
