import { priceStoredOrderForIssuance } from "./stored-order-lines.js";
import { collectionPricing, collectionRouting } from "./collection-pricing.js";
import { guestBasket, quoteGuestBasket, refused } from "./guest-order.js";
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
  pricing: CollectionPricing & { countedAt: string },
  collection: CollectionGuest,
) {
  const { orderNumber, billNumber } = await createOpenOrder(
    tx,
    { ...cfg, origin: { source: "customer", deviceId: null } },
    orderId,
    lines,
    null,
    { zoneId, keepDining: "takeaway", collection: pricing },
  );
  await saveCollection(tx, orderId, pricing, collection);
  return {
    orderNumber,
    billNumber,
    ...(await priceStoredOrderForIssuance(tx, orderId)),
    collection,
  };
}

export async function checkCollectionOrder(
  tx: Transaction,
  cfg: TradingContext,
  input: Parameters<typeof collectionPricing>[2] & { zoneId: string; basket: unknown },
  at: Date,
  send?: { orderId: string; guest: CollectionGuest; countedAt: string },
) {
  const basket = guestBasket(input.basket);
  const { zoneId } = input;
  const pricing = await collectionPricing(tx, zoneId, input, at);
  if (!pricing || !pricing.offers.defaultMenuId)
    return { quote: refused("time_closed"), order: null };
  const { quote, requested } = await quoteGuestBasket(
    tx,
    cfg,
    zoneId,
    basket,
    pricing.offers.defaultMenuId,
    pricing.offers,
    collectionRouting(tx, pricing),
    true,
  );
  const order =
    send && !quote.differences.length
      ? await createCollectionOrder(
          tx,
          cfg,
          send.orderId,
          zoneId,
          requested,
          { ...pricing, countedAt: send.countedAt },
          send.guest,
        )
      : null;
  return { quote, order };
}
