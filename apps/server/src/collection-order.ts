import { priceStoredOrderForIssuance } from "./stored-order-lines.js";
import { collectionPricing, collectionRouting } from "./collection-pricing.js";
import { guestBasket, quoteGuestBasket, refused } from "./guest-order.js";
import { saveCollection, type CollectionGuest } from "@waitron/orders-sales/collection.js";
import type { Transaction } from "@waitron/db";
import { matchLanguage } from "@waitron/shared";
import type { readCollectionTimes } from "@waitron/venue-service";
import type { CollectionPricing } from "./collection-pricing.js";
import type { TradingContext } from "./trading-context.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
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
  const receiptLocale = matchLanguage([collection.language], await readOfferedReceiptLanguages(tx));
  const { orderNumber, billNumber } = await createOpenOrder(
    tx,
    { ...cfg, origin: { source: "customer", deviceId: null } },
    orderId,
    lines,
    null,
    {
      zoneId,
      keepDining: "takeaway",
      collection: pricing,
      ...(receiptLocale && { receiptLocale }),
    },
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
  input: Parameters<typeof collectionPricing>[2] & {
    zoneId: string;
    basket: unknown;
    problem?: "time_full" | "time_closed" | null;
  },
  at: Date,
  send?: { orderId: string; guest: CollectionGuest; countedAt: string },
) {
  const basket = guestBasket(input.basket);
  const { zoneId, problem } = input;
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
  if (problem) {
    const differences = [{ key: null, what: problem, now: null }, ...quote.differences];
    return { quote: { ...quote, differences }, order: null };
  }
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

/**
 * Checks, and with `send` places, a basket for the time the guest chose; `wantedAt` null is Now.
 * `day` must have been read at `at`, which Now is worked out from.
 */
export async function checkCollectionAt(
  tx: Transaction,
  cfg: TradingContext,
  day: NonNullable<Awaited<ReturnType<typeof readCollectionTimes>>>,
  input: { wantedAt: string | null; basket: unknown },
  at: Date,
  send?: { orderId: string; guest: CollectionGuest },
) {
  const { zoneId, preparationMinutes, times, full, menus } = day;
  const { menuVersionId } = guestBasket(input.basket);
  const chosen = ({ now, wantedAt }: (typeof times)[number]) =>
    input.wantedAt === null ? now : !now && wantedAt === input.wantedAt;
  const offered = times.find(chosen);
  const taken = full.find(chosen);
  const menuId = menus.find(({ versionId }) => versionId === menuVersionId)?.menuId;
  const time = offered ?? taken ?? times.find((left) => left.menuId === menuId);
  if (!zoneId || !time) return { quote: refused("time_closed"), order: null };
  return checkCollectionOrder(
    tx,
    cfg,
    {
      zoneId,
      preparationMinutes,
      now: time.now,
      wantedAt: new Date(time.wantedAt),
      basket: input.basket,
      problem: offered ? null : taken ? "time_full" : "time_closed",
    },
    at,
    send && { ...send, countedAt: time.countedAt },
  );
}
