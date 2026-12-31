import { and, eq, exists, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import {
  lineServiceCancellations,
  saleLineDishes,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";

/**
 * The dishes of bill `billId` that its receipt lists, wholly cancelled and charging nothing: what
 * `deleteDishes` keeps in place of deleting.
 *
 * A dish wholly cancelled with its charge kept is not one while it charges. A free one the receipt
 * lists is: it holds no money and no service, and only a `dish.cancelled` event without
 * `quantityBeforeVoid`, and not since put back, tells a dish taken off the bill from a free one
 * cancelled with its charge kept (`removedLine`, `@waitron/db`, which repeats these conditions:
 * change both together).
 * A dish in a set menu is not one: the menu's row charges for it.
 */
export function keptCancelledDishIds(tx: Transaction, billId: string): Promise<Set<string>> {
  return keptCancelled(tx, eq(workingOrderLines.workingOrderId, billId));
}

/** {@link keptCancelledDishIds} among the lines `lineIds`. */
export function keptCancelledAmong(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<Set<string>> {
  return keptCancelled(
    tx,
    inArray(workingOrderLines.id, sql`(select value from json_each(${JSON.stringify(lineIds)}))`),
  );
}

async function keptCancelled(tx: Transaction, scope: SQL): Promise<Set<string>> {
  const rows = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .innerJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(
      and(
        scope,
        isNull(workingOrderLines.parentLineId),
        isNull(workingOrderLines.setMenuRole),
        eq(workingOrderLines.lineTotal, 0),
        gte(lineServiceCancellations.quantity, workingOrderLines.quantity),
        exists(
          tx
            .select({ id: saleLineDishes.dishLineId })
            .from(saleLineDishes)
            .where(eq(saleLineDishes.dishLineId, workingOrderLines.id)),
        ),
      ),
    );
  return new Set(rows.map(({ id }) => id));
}

export async function receiptDishesAmong(tx: Transaction, ids: readonly string[]) {
  if (!ids.length) return [];
  const rows = await tx
    .select({ id: saleLineDishes.dishLineId })
    .from(saleLineDishes)
    .where(
      inArray(
        saleLineDishes.dishLineId,
        sql`(select value from json_each(${JSON.stringify(ids)}))`,
      ),
    );
  return rows.map(({ id }) => id);
}
