import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { billDiscounts, workingOrderLines, type Transaction } from "@waitron/db";

export async function readGivenDiscountDishIds(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<Set<string>> {
  if (lineIds.length === 0) return new Set();
  const ids = sql`(select value from json_each(${JSON.stringify(lineIds)}))`;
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
  return new Set(given.map(({ lineId }) => lineId));
}
