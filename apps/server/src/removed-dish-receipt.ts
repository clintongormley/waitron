import { and, eq } from "drizzle-orm";
import { removedLine, workingOrderLines, type Transaction } from "@waitron/db";
import { filedFamilyOf, type BillFiling, type FilingPairs } from "./cancellation-refund-value.js";

/**
 * The lines of bill `billId` taken off it (`removedLine`) when its receipt did not share its money
 * with them: every other dish's family charges what its receipt rows sold for. Otherwise none, since
 * a dish given free on the receipt took a share of what the others were charged, and only the
 * receipt's own rows say how much.
 */
export async function removedUnshared(
  tx: Transaction,
  billId: string,
  filing: BillFiling,
  pairs: FilingPairs,
): Promise<Set<string>> {
  const rows = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(and(eq(workingOrderLines.workingOrderId, billId), removedLine(workingOrderLines.id)));
  const removed = new Set(rows.map(({ id }) => id));
  if (removed.size === 0) return removed;
  for (const [lineId, family] of pairs.familyOf) {
    if (removed.has(lineId)) continue;
    const filed = filedFamilyOf(filing, pairs, lineId);
    const charged = family.reduce((sum, line) => sum + line.lineTotal, 0);
    if (filed?.reduce((sum, row) => sum + row.sold, 0) !== charged) return new Set();
  }
  return removed;
}
