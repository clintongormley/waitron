import { readSaleDepartmentPrinter } from "./department-printers.js";
import { queueCollectionNumber } from "./joined-receipt.js";
import { readTabLines } from "./stored-order-lines.js";
import {
  collectionSchedule,
  sales,
  saleSettlements,
  workingOrders,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import { beforeCurrentBusinessDay, formatQuantityName } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import type { Logger } from "./logger.js";
import type { TradingContext } from "./trading-context.js";
import { fireLines, routingOnce, unsentDishLines } from "./working-order-kitchen-fire.js";

export async function releaseCollection(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  now: Date,
  mode: "automatic" | "manual" = "automatic",
  log?: Logger,
) {
  const [schedule] = await tx
    .select({
      name: collectionSchedule.name,
      orderNumber: workingOrders.orderNumber,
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
  if (
    mode === "automatic" &&
    (prepareAt > releasedAt || beforeCurrentBusinessDay(await readVenueClock(tx), prepareAt, now))
  )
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
  const printer = await readSaleDepartmentPrinter(tx, schedule.paid);
  if (printer) {
    const { timeZone } = await readVenueClock(tx);
    const lines = await readTabLines(tx, orderId);
    await queueCollectionNumber(tx, printer, schedule.orderNumber, undefined, {
      name: schedule.name,
      wantedAt,
      timeZone,
      dishes: lines.map((line) => formatQuantityName(line.quantity, line.customerName)),
    });
  }
  if (!unrouted.length) return null;
  const missed = { productIds: unrouted.map((line) => line.productId!) };
  if ("customerPayment" in cfg) return missed;
  await raiseDishesNotSent(
    tx,
    { origin: { source: "customer", deviceId: null } },
    schedule.paid,
    orderId,
    missed,
    now,
    log,
  );
  return null;
}
