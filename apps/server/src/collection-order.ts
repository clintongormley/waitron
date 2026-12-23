import { saveCollection, type CollectionGuest } from "@waitron/orders-sales/collection.js";
import type { Transaction } from "@waitron/db";
import type { CollectionPricing } from "./collection-pricing.js";
import type { TradingContext } from "./trading-context.js";
import { createOpenOrder, type ParkOrderRequest } from "./working-order-open.js";

export async function createCollectionOrder(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  zoneId: string,
  lines: ParkOrderRequest["lines"],
  pricing: CollectionPricing,
  collection: CollectionGuest,
) {
  const order = await createOpenOrder(
    tx,
    { ...cfg, origin: { source: "customer", deviceId: null } },
    orderId,
    lines,
    null,
    { zoneId, keepDining: "takeaway", collection: pricing },
  );
  await saveCollection(tx, orderId, pricing, collection);
  return { ...order, collection };
}
