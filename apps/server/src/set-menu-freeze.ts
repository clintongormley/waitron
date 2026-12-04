import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  adjustments,
  billDiscounts,
  lineServiceCancellations,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import type { FrozenLineSources } from "@waitron/orders-sales/set-menu-grouping-plan.js";

/**
 * What freezes `lineIds` by name (D30): `reduced`, a dish holding a discount given on it; `held`,
 * what a kept-charge cancel or service cancellation names.
 */
export async function frozenLineIdSources(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<FrozenLineSources> {
  if (lineIds.length === 0) return { reduced: new Set(), held: new Set() };
  const ids = sql`(select value from json_each(${JSON.stringify(lineIds)}))`;
  const held = await tx
    .select({ lineId: adjustments.lineId })
    .from(adjustments)
    .where(
      and(
        inArray(adjustments.lineId, ids),
        eq(adjustments.action, "cancel"),
        eq(adjustments.chargeKept, true),
      ),
    )
    .union(
      tx
        .select({ lineId: lineServiceCancellations.lineId })
        .from(lineServiceCancellations)
        .where(inArray(lineServiceCancellations.lineId, ids)),
    );
  const given = await tx
    .select({ lineId: workingOrderLines.id })
    .from(billDiscounts)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
    .where(
      and(
        inArray(billDiscounts.lineId, ids),
        eq(billDiscounts.origin, "given"),
        isNull(workingOrderLines.parentLineId),
      ),
    );
  return {
    reduced: new Set(given.map(({ lineId }) => lineId)),
    held: new Set(held.flatMap(({ lineId }) => (lineId === null ? [] : [lineId]))),
  };
}
