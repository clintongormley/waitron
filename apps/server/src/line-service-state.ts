import { eq, inArray, sql } from "drizzle-orm";
import { lineServiceCancellations, nowIso, workingOrderLines, type Transaction } from "@waitron/db";
import {
  AppError,
  decimal,
  divideDecimal,
  multiplyDecimal,
  thousandthsToDecimal,
} from "@waitron/shared";

function componentCancellation(
  quantity: number,
  parentQuantity: number,
  cancelled: number,
): number {
  // Divide last so a recurring parent fraction cannot round the extra count early.
  return Number(
    divideDecimal(
      multiplyDecimal(decimal(String(quantity)), decimal(String(cancelled))),
      decimal(String(parentQuantity)),
      0,
    ),
  );
}

export function serviceQuantities(
  quantity: number,
  served: number,
  cancelled: number,
): {
  active: number;
  served: number;
  remaining: number;
} {
  const active = Math.max(0, quantity - cancelled);
  const actualServed = Math.min(served, active);
  return { active, served: actualServed, remaining: active - actualServed };
}

export function serviceCompletedAt(line: {
  quantity: number;
  servedQuantity: number;
  servedAt: string | null;
  cancelledQuantity: number;
  cancelledAt: string | null;
}): string | null {
  const quantities = serviceQuantities(line.quantity, line.servedQuantity, line.cancelledQuantity);
  if (quantities.remaining > 0) return null;
  if (quantities.active === 0) return line.cancelledAt;
  const servedAt = line.servedAt;
  const cancelledAt = line.cancelledAt;
  if (servedAt === null) return cancelledAt;
  if (cancelledAt === null) return servedAt;
  return Date.parse(servedAt) > Date.parse(cancelledAt) ? servedAt : cancelledAt;
}

export async function readLineCancellations(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<Map<string, number>> {
  if (lineIds.length === 0) return new Map();
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
      parentId: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .where(
      inArray(workingOrderLines.id, sql`(select value from json_each(${JSON.stringify(lineIds)}))`),
    );
  const parentIds = [
    ...new Set(lines.flatMap((line) => (line.parentId === null ? [] : [line.parentId]))),
  ];
  const parents =
    parentIds.length === 0
      ? []
      : await tx
          .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
          .from(workingOrderLines)
          .where(
            inArray(
              workingOrderLines.id,
              sql`(select value from json_each(${JSON.stringify(parentIds)}))`,
            ),
          );
  const parentQuantities = new Map(parents.map((parent) => [parent.id, parent.quantity]));
  const rows = await tx
    .select()
    .from(lineServiceCancellations)
    .where(
      inArray(
        lineServiceCancellations.lineId,
        sql`(select value from json_each(${JSON.stringify(lines.map((line) => line.parentId ?? line.id))}))`,
      ),
    );
  const byParent = new Map(rows.map((row) => [row.lineId, row.quantity]));
  const result = new Map<string, number>();
  for (const line of lines) {
    const count = byParent.get(line.parentId ?? line.id);
    if (count !== undefined)
      result.set(
        line.id,
        line.parentId === null
          ? count
          : componentCancellation(line.quantity, parentQuantities.get(line.parentId)!, count),
      );
  }
  return result;
}

export type PortionServiceState = "served" | "unserved";

// The target row exists; the source still holds its pre-split quantity, in whole thousandths.
export async function splitLineServiceState(
  tx: Transaction,
  sourceLineId: string,
  targetLineId: string,
  moved: number,
  portionState?: PortionServiceState,
): Promise<void> {
  const [source] = await tx
    .select({
      quantity: workingOrderLines.quantity,
      billId: workingOrderLines.workingOrderId,
      lineNo: workingOrderLines.lineNo,
      served: workingOrderLines.servedQuantity,
      servedAt: workingOrderLines.servedAt,
      lastServedAt: workingOrderLines.lastServedAt,
      parentId: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, sourceLineId));
  const [cancellation] = await tx
    .select()
    .from(lineServiceCancellations)
    .where(eq(lineServiceCancellations.lineId, sourceLineId));
  let cancelled = cancellation?.quantity ?? 0;
  if (source!.parentId !== null) {
    const [target] = await tx
      .select({ parentId: workingOrderLines.parentLineId })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, targetLineId));
    // The parent has already split, while this extra still has its original quantity.
    const parents = await tx
      .select({
        id: workingOrderLines.id,
        quantity: workingOrderLines.quantity,
        cancelled: lineServiceCancellations.quantity,
      })
      .from(workingOrderLines)
      .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
      .where(inArray(workingOrderLines.id, [source!.parentId, target!.parentId!]));
    const left = parents.find((parent) => parent.id === source!.parentId)!;
    const right = parents.find((parent) => parent.id === target!.parentId)!;
    cancelled =
      componentCancellation(source!.quantity - moved, left.quantity, left.cancelled ?? 0) +
      componentCancellation(moved, right.quantity, right.cancelled ?? 0);
  }
  const movedCancelled = portionState === undefined ? Math.min(moved, cancelled) : 0;
  const leftCancelled = cancelled - movedCancelled;
  const actual = serviceQuantities(source!.quantity, source!.served, cancelled);
  if (
    portionState !== undefined &&
    source!.parentId === null &&
    moved > (portionState === "served" ? actual.served : actual.remaining)
  ) {
    throw new AppError("tab.transfer_quantity_invalid", {
      tabId: source!.billId,
      lineNo: source!.lineNo,
      quantity: thousandthsToDecimal(moved),
    });
  }
  const leftActive = source!.quantity - moved - leftCancelled;
  const movedActive = moved - movedCancelled;
  const movedServed =
    portionState === "served"
      ? Math.min(actual.served, movedActive)
      : actual.served - Math.min(actual.served, leftActive);
  const leftServed = actual.served - movedServed;
  const servedAt = source!.servedAt ?? source!.lastServedAt ?? nowIso();
  await tx
    .update(workingOrderLines)
    .set({
      servedQuantity: leftServed,
      lastServedAt: leftServed > 0 ? servedAt : null,
      servedAt: leftServed > 0 && leftServed === leftActive ? servedAt : null,
    })
    .where(eq(workingOrderLines.id, sourceLineId));
  await tx
    .update(workingOrderLines)
    .set({
      servedQuantity: movedServed,
      lastServedAt: movedServed > 0 ? servedAt : null,
      servedAt: movedServed > 0 && movedServed === movedActive ? servedAt : null,
    })
    .where(eq(workingOrderLines.id, targetLineId));
  if (cancellation !== undefined && portionState === undefined) {
    if (leftCancelled > 0) {
      await tx
        .update(lineServiceCancellations)
        .set({ quantity: leftCancelled })
        .where(eq(lineServiceCancellations.lineId, sourceLineId));
    } else {
      await tx
        .delete(lineServiceCancellations)
        .where(eq(lineServiceCancellations.lineId, sourceLineId));
    }
    await tx
      .insert(lineServiceCancellations)
      .values({ ...cancellation, lineId: targetLineId, quantity: movedCancelled });
  }
}
