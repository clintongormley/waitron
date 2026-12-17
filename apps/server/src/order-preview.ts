import { readStaffDishUnits, staffUnitColumns } from "./staff-unit-names.js";
import { and, inArray } from "drizzle-orm";
import { workingOrderLines, type Transaction } from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import { thousandthsToDecimal } from "@waitron/shared";
import { notSetMenuLine } from "./set-menu-bill.js";

export interface OrderPreviewItem {
  lineId: string;
  name: string;
  quantity: string;
  unitName?: Record<string, string>;
  note: string | null;
  extras: { lineId: string; name: string; quantity: string; unitName?: Record<string, string> }[];
}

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
      parentLineId: workingOrderLines.parentLineId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      quantity: workingOrderLines.quantity,
      ...staffUnitColumns,
      note: workingOrderLines.note,
    })
    .from(workingOrderLines)
    .where(and(inArray(workingOrderLines.workingOrderId, [...orderIds]), notSetMenuLine()))
    .orderBy(workingOrderLines.lineNo);
  const units = await readStaffDishUnits(tx, rows);
  const children = new Map<string, OrderPreviewItem["extras"]>();
  for (const row of rows) {
    if (row.parentLineId === null) continue;
    const extras = children.get(row.parentLineId) ?? [];
    extras.push({
      lineId: row.id,
      name: staffPresentationName(row),
      quantity: thousandthsToDecimal(row.quantity),
      ...(units.has(row.id) && { unitName: units.get(row.id)! }),
    });
    children.set(row.parentLineId, extras);
  }
  for (const row of rows) {
    if (row.parentLineId !== null) continue;
    result.get(row.orderId)!.push({
      lineId: row.id,
      name: staffPresentationName(row),
      quantity: thousandthsToDecimal(row.quantity),
      ...(units.has(row.id) && { unitName: units.get(row.id)! }),
      note: row.note,
      extras: children.get(row.id) ?? [],
    });
  }
  return result;
}
