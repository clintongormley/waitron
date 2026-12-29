import { collectionCounterNames } from "./collection-counter-names.js";
import { resolveDevicePrinterIds } from "@waitron/layouts";
import { VENUE_SERVICE } from "./modules.js";
import { readChosenPrinters } from "./venue-printers.js";
import { readSaleDepartmentPrinter } from "./department-printers.js";
import { queueCollectionNumber } from "./joined-receipt.js";
import { customerOptionSnapshotLabels, readReceiptLanguage, type LockedLine } from "@waitron/menu";
import { extraLabel } from "./kitchen-ticket-items.js";
import { readLockedLines, type StoredOrderLine } from "./stored-order-lines.js";
import {
  collectionSchedule,
  devices,
  sales,
  saleSettlements,
  workingOrders,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  beforeCurrentBusinessDay,
  decimal,
  divideDecimal,
  QUANTITY_SCALE,
  joinCustomerPresentationText,
  resolveSnapshotText,
} from "@waitron/shared";
import { eq } from "drizzle-orm";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import type { Logger } from "./logger.js";
import type { TradingContext } from "./trading-context.js";
import {
  fireLines,
  noDefaultStation,
  routingOnce,
  unsentDishLines,
} from "./working-order-kitchen-fire.js";

async function counterPrinter(tx: Transaction, zoneId: string | null) {
  if (zoneId === null) return;
  const active = await tx.select({ id: devices.id }).from(devices).where(eq(devices.active, true));
  const choices = await resolveDevicePrinterIds(
    tx,
    active.map(({ id }) => id),
    "receipt",
  );
  let receiptPrinterId: string | null = null;
  for (const [deviceId, printer] of choices) {
    if (
      !printer ||
      (await VENUE_SERVICE.readDeviceZoneSelection(tx, deviceId)).startingZoneId !== zoneId
    )
      continue;
    if (receiptPrinterId && receiptPrinterId !== printer) return;
    receiptPrinterId = printer;
  }
  return (await readChosenPrinters(tx, { receiptPrinterId, invoicePrinterId: null })).receipt;
}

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
      zoneId: workingOrders.zoneId,
      orderNumber: workingOrders.orderNumber,
      prepareAt: collectionSchedule.prepareAt,
      wantedAt: collectionSchedule.wantedAt,
      releasedAt: collectionSchedule.releasedAt,
      cancelledAt: collectionSchedule.cancelledAt,
      status: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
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
    schedule.collectedAt !== null ||
    (!("customerPayment" in cfg) && schedule.status !== "settled") ||
    (schedule.releasedAt !== null && mode !== "manual") ||
    schedule.cancelledAt !== null
  )
    return null;
  if (cfg.clockUnconfirmed?.()) {
    if (mode === "manual") throw new AppError("clock.unconfirmed", {});
    return null;
  }
  const { prepareAt, wantedAt } = schedule;
  const releasedAt = now.toISOString();
  if (
    mode === "automatic" &&
    (prepareAt > releasedAt || beforeCurrentBusinessDay(await readVenueClock(tx), prepareAt, now))
  )
    return null;

  const unsent = await unsentDishLines(tx, orderId);
  if (schedule.releasedAt !== null && !unsent.length) return null;
  const unrouted = await fireLines(tx, { ...cfg, sendingDeviceId: undefined }, orderId, unsent, {
    unroutable: "skip",
    routing: Object.assign(routingOnce(tx, now, new Date(wantedAt)), {
      lastOrdersAt: new Date(prepareAt),
    }),
  });
  const missed = unrouted.length
    ? {
        dishes: unrouted,
        refusal: mode === "manual" ? await noDefaultStation(tx, unrouted) : undefined,
      }
    : null;
  if (schedule.releasedAt !== null) return missed;
  await tx
    .update(collectionSchedule)
    .set({ releasedAt })
    .where(eq(collectionSchedule.orderId, orderId));
  const printer =
    (await readSaleDepartmentPrinter(tx, schedule.paid)) ??
    (await counterPrinter(tx, schedule.zoneId));
  if (printer) {
    const { timeZone } = await readVenueClock(tx);
    const { locale } = await readReceiptLanguage(tx);
    const lines = await readLockedLines(tx, orderId);
    const nameOf = (line: LockedLine) =>
      resolveSnapshotText(
        joinCustomerPresentationText(
          line.descriptions,
          line.variantDescriptions ?? null,
          line.variantName ?? null,
        ),
        locale,
        locale,
      );
    const each = await VENUE_SERVICE.readLinesSoldInEach(
      tx,
      lines.map(({ identity }) => identity.id),
    );
    const unitOf = ({ identity, locked }: StoredOrderLine): string | undefined =>
      locked.unitName == null || each.has(identity.id)
        ? undefined
        : resolveSnapshotText(locked.unitName, locale, locale);
    const extras = new Map<number, string[]>();
    for (const stored of lines) {
      const line = stored.locked;
      const parent = line.parentLineNo;
      if (parent == null) continue;
      const labels = extras.get(parent) ?? [];
      const dishes = decimal(lines[parent - 1]!.locked.quantity);
      const quantity = decimal(line.quantity);
      const unit = unitOf(stored);
      labels.push(
        extraLabel(
          nameOf(line),
          unit === undefined ? quantity : divideDecimal(quantity, dishes, QUANTITY_SCALE),
          dishes,
          locale,
          unit,
          line.hardwareUnit,
        ),
      );
      extras.set(parent, labels);
    }
    await queueCollectionNumber(
      tx,
      printer,
      schedule.orderNumber,
      undefined,
      {
        departmentName: (await collectionCounterNames(tx, [orderId])).get(orderId),
        name: schedule.name,
        wantedAt,
        timeZone,
        language: locale,
        dishes: lines.flatMap(({ locked: line }, index) =>
          line.parentLineNo != null || line.setMenuRole === "set_menu"
            ? []
            : [
                {
                  qty: line.quantity,
                  unit: unitOf(lines[index]!),
                  hardwareUnit: line.hardwareUnit,
                  name: nameOf(line),
                  modifiers: [
                    ...customerOptionSnapshotLabels(line.optionSnapshots ?? [], locale),
                    ...(extras.get(index + 1) ?? []),
                  ],
                },
              ],
        ),
      },
      orderId,
    );
  }
  if (!missed) return null;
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
  return mode === "manual" ? missed : null;
}
