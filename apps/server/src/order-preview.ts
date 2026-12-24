import { readStaffDishUnits, staffUnitColumns } from "./staff-unit-names.js";
import { and, eq, inArray } from "drizzle-orm";
import {
  lineServiceCancellations,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import { thousandthsToDecimal } from "@waitron/shared";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import { keptCancelledAmong } from "./kept-cancelled-dishes.js";
import { notSetMenuLine } from "./set-menu-bill.js";

export interface OrderPreviewItem {
  lineId: string;
  name: string;
  quantity: string;
  unitName?: Record<string, string>;
  note: string | null;
  extras: { lineId: string; name: string; quantity: string; unitName?: Record<string, string> }[];
}

/** Each order's dishes and their extras. Cancelled quantities come off a settled order, one wholly
 * cancelled left out. Any other order keeps them, as their charge was kept, except a dish its
 * receipt lists that now charges nothing (`keptCancelledAmong`). */
export async function readOrderPreviewItems(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<Map<string, OrderPreviewItem[]>> {
  const result = new Map(orderIds.map((id) => [id, [] as OrderPreviewItem[]]));
  if (orderIds.length === 0) return result;
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      orderId: workingOrderLines.workingOrderId,
      status: workingOrders.status,
      parentLineId: workingOrderLines.parentLineId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      quantity: workingOrderLines.quantity,
      cancelledLineId: lineServiceCancellations.lineId,
      ...staffUnitColumns,
      note: workingOrderLines.note,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(and(inArray(workingOrderLines.workingOrderId, [...orderIds]), notSetMenuLine()))
    .orderBy(workingOrderLines.lineNo);
  const units = await readStaffDishUnits(tx, rows);
  const settled = rows.filter((row) => row.status === "settled");
  const cancelled = await readLineCancellations(
    tx,
    settled.some((row) => row.cancelledLineId !== null) ? settled.map((row) => row.id) : [],
  );
  const unsettledCancelled = rows.filter(
    (row) => row.status !== "settled" && row.cancelledLineId !== null,
  );
  const removed =
    unsettledCancelled.length > 0
      ? await keptCancelledAmong(
          tx,
          unsettledCancelled.map((row) => row.id),
        )
      : new Set<string>();
  // An extra is listed only under its dish, so a removed dish takes its extras with it.
  const left = (row: (typeof rows)[number]) =>
    removed.has(row.id) ? 0 : serviceQuantities(row.quantity, 0, cancelled.get(row.id) ?? 0).active;
  const children = new Map<string, OrderPreviewItem["extras"]>();
  for (const row of rows) {
    if (row.parentLineId === null || left(row) === 0) continue;
    const extras = children.get(row.parentLineId) ?? [];
    extras.push({
      lineId: row.id,
      name: staffPresentationName(row),
      quantity: thousandthsToDecimal(left(row)),
      ...(units.has(row.id) && { unitName: units.get(row.id)! }),
    });
    children.set(row.parentLineId, extras);
  }
  for (const row of rows) {
    if (row.parentLineId !== null || left(row) === 0) continue;
    result.get(row.orderId)!.push({
      lineId: row.id,
      name: staffPresentationName(row),
      quantity: thousandthsToDecimal(left(row)),
      ...(units.has(row.id) && { unitName: units.get(row.id)! }),
      note: row.note,
      extras: children.get(row.id) ?? [],
    });
  }
  return result;
}
