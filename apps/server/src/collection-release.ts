import {
  collectionSchedule,
  sales,
  saleSettlements,
  workingOrders,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import { beforeCurrentBusinessDay } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { TradingContext } from "./trading-context.js";
import { fireLines, routingOnce, unsentDishLines } from "./working-order-kitchen-fire.js";

export async function releaseCollection(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  now: Date,
) {
  const [schedule] = await tx
    .select({
      prepareAt: collectionSchedule.prepareAt,
      wantedAt: collectionSchedule.wantedAt,
      releasedAt: collectionSchedule.releasedAt,
      cancelledAt: collectionSchedule.cancelledAt,
      status: workingOrders.status,
      paid: saleSettlements.saleId,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(collectionSchedule.orderId, orderId));
  // An unscheduled customer order still follows its usual service mode.
  if (!schedule) return undefined;
  // At payment the sale settles before the working order does.
  if (
    !schedule.paid ||
    (!("customerPayment" in cfg) && schedule.status !== "settled") ||
    schedule.releasedAt !== null ||
    schedule.cancelledAt !== null ||
    cfg.clockUnconfirmed?.()
  )
    return null;
  const { prepareAt, wantedAt } = schedule;
  const releasedAt = now.toISOString();
  if (prepareAt > releasedAt || beforeCurrentBusinessDay(await readVenueClock(tx), prepareAt, now))
    return null;

  const unsent = await unsentDishLines(tx, orderId);
  const unrouted = await fireLines(tx, { ...cfg, sendingDeviceId: undefined }, orderId, unsent, {
    unroutable: "skip",
    routing: routingOnce(tx, now, new Date(wantedAt)),
  });
  await tx
    .update(collectionSchedule)
    .set({ releasedAt })
    .where(eq(collectionSchedule.orderId, orderId));
  return unrouted.length ? { productIds: unrouted.map((line) => line.productId!) } : null;
}
