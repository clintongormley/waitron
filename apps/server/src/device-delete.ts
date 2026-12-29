import "./errors.js";
import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { AppError, type DeleteImpact, type DeleteImpactItem } from "@waitron/shared";
import {
  refunds,
  billPayments,
  deviceNotDeleted,
  departments,
  devices,
  floorZones,
  isReceiptPrinter,
  nowIso,
  printers,
  readOrderPlaces,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { endDeviceSessions, tillSessions } from "@waitron/identity";
import { IN_PROGRESS_PAYMENT_STATES, cardReaders, payments } from "@waitron/payments";
import { named } from "./delete-impact.js";
import { refusalOrderName } from "./current-order-label.js";
import { releaseDevice } from "./device-equipment.js";
import { endReturningRequest, hasReturningRequest } from "./join-requests.js";
import type { TradingContext } from "./trading-context.js";

const counted = (key: string, count: number): DeleteImpactItem => ({ key, count, targets: [] });

async function deviceDeleteRules(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
): Promise<DeleteImpact> {
  const [device] = await tx
    .select({
      id: devices.id,
      name: devices.label,
    })
    .from(devices)
    .where(and(eq(devices.id, id), deviceNotDeleted()));
  if (device === undefined) throw new AppError("device.not_found", { deviceId: id });

  const orderColumns = {
    id: workingOrders.id,
    orderNumber: workingOrders.orderNumber,
  };
  const cardOrders = await tx
    .select(orderColumns)
    .from(payments)
    .innerJoin(workingOrders, eq(workingOrders.id, payments.workingOrderId))
    .where(and(eq(payments.deviceId, id), inArray(payments.state, IN_PROGRESS_PAYMENT_STATES)));
  const billOrders = await tx
    .select(orderColumns)
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(and(eq(billPayments.deviceId, id), eq(billPayments.state, "pending")));
  const refundOrders = await tx
    .select(orderColumns)
    .from(refunds)
    .innerJoin(billPayments, eq(billPayments.id, refunds.billPaymentId))
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(and(eq(refunds.deviceId, id), eq(refunds.state, "pending")));
  const orders = [...cardOrders, ...billOrders, ...refundOrders];
  const places = await readOrderPlaces(
    tx,
    orders.map((row) => row.id),
  );
  const unfinished = named(
    "device.payment_in_progress",
    orders.map(({ id, orderNumber }) => ({
      id,
      name: refusalOrderName(orderNumber, places.get(id)),
    })),
  );

  const openSessions = await tx
    .select({ id: tillSessions.id })
    .from(tillSessions)
    .where(
      and(
        eq(tillSessions.deviceId, id),
        isNull(tillSessions.endedAt),
        or(isNull(tillSessions.visitExpiresAt), gt(tillSessions.visitExpiresAt, nowIso())),
      ),
    );
  const heldPrinters = await tx
    .select({ id: printers.id, name: printers.name })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.heldByDeviceId, id)));
  const heldReaders = await tx
    .select({ id: cardReaders.id, name: cardReaders.name })
    .from(cardReaders)
    .where(eq(cardReaders.heldByDeviceId, id));
  const returning = await hasReturningRequest(tx, cfg, id);

  const ends: DeleteImpactItem[] = [
    counted("sessions", openSessions.length),
    named("held_printers", heldPrinters),
    named("held_readers", heldReaders),
    counted("join_request", returning ? 1 : 0),
  ];
  return {
    target: { id: device.id, name: device.name },
    refusals:
      unfinished.count === 0
        ? []
        : [{ code: "device.payment_in_progress", params: {}, targets: unfinished.targets }],
    ends: ends.filter((item) => item.count > 0),
    removes: [],
  };
}

export async function readDeviceDeleteImpact(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
): Promise<DeleteImpact> {
  return deviceDeleteRules(tx, cfg, id);
}

export async function disableDevice(tx: Transaction, id: string): Promise<void> {
  const updated = await tx
    .update(devices)
    .set({ active: false })
    .where(and(eq(devices.id, id), deviceNotDeleted()))
    .returning({ id: devices.id });
  if (updated.length === 0) throw new AppError("device.not_found", { deviceId: id });
  await endDeviceSessions(tx, id);
  await releaseDevice(tx, id);
}

export async function deleteDevice(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
): Promise<DeleteImpact> {
  const impact = await deviceDeleteRules(tx, cfg, id);
  if (impact.refusals.length > 0) throw new AppError("device.payment_in_progress", {});
  await disableDevice(tx, id);
  for (const table of [departments, floorZones] as const) {
    for (const row of await tx.select({ id: table.id, ids: table.orderDeviceIds }).from(table)) {
      if (row.ids?.includes(id))
        await tx
          .update(table)
          .set({ orderDeviceIds: row.ids.filter((other) => other !== id) })
          .where(eq(table.id, row.id));
    }
  }
  await endReturningRequest(tx, cfg, id);
  return impact;
}
