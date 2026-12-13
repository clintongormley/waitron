import { and, eq, exists, gte, isNull } from "drizzle-orm";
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
 * lists is: it then differs from a kept dish in nothing stored, and holds no money and no service.
 * A dish in a set menu is not one: the menu's row charges for it.
 */
export async function keptCancelledDishIds(tx: Transaction, billId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .innerJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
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
