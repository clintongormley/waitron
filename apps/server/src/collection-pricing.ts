import { collectionTimes, type CollectionTimes } from "@waitron/orders-sales/collection.js";
import { venueMomentAt } from "@waitron/reporting";
import { readVenueClock, type Transaction } from "@waitron/db";
import { collectionOffers } from "@waitron/venue-service";
import { readOnce, routingOnce } from "./working-order-kitchen-fire.js";

export type CollectionPricing = Awaited<ReturnType<typeof collectionOffers>> & CollectionTimes;

export function collectionRouting(tx: Transaction, pricing: CollectionPricing) {
  const routing = routingOnce(tx, pricing.wantedAt);
  return Object.assign(routing, {
    lastOrdersAt: pricing.lastOrdersAt,
    once: readOnce(),
    departmentService: async () => pricing.service,
  });
}

export async function collectionPricing(
  tx: Transaction,
  zoneId: string,
  request: Parameters<typeof collectionTimes>[0],
  at: Date,
): Promise<CollectionPricing | null> {
  const times = collectionTimes(request, at);
  if (!times) return null;
  const snapshot = await collectionOffers(tx, zoneId, times.wantedAt);
  const { service, offers } = snapshot;
  if (!service.open || !offers.service.zoneOpen || offers.defaultMenuId === null) return null;
  const today = venueMomentAt(at, await readVenueClock(tx));
  if (!today || service.lastOrders?.clock.businessDay !== today.businessDay) return null;
  return { ...snapshot, ...times };
}
