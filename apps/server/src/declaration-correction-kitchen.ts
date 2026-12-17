import { and, eq, isNull, isNotNull, or, sql } from "drizzle-orm";
import {
  menuVersions,
  partyTables,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { linesReadingChange, type LiveDeclarationChange } from "@waitron/menu";
import { onUncollectedBill } from "./kitchen-ticket-state.js";
import { inIds } from "./in-ids.js";
import { refreshKitchenAllergyClashes } from "./kitchen-allergy.js";
import { publishedLineColumns } from "./line-nutrition.js";
import type { TradingContext } from "./trading-context.js";

const dishId = sql<string>`coalesce(${workingOrderLines.parentLineId}, ${workingOrderLines.id})`;

// A held dish can already have a confirmation before its first kitchen copy.
export async function refreshCorrectedKitchenLines(
  tx: Transaction,
  cfg: TradingContext,
  changes: readonly LiveDeclarationChange[],
): Promise<void> {
  if (changes.length === 0) return;
  // A party holds `party_tables` rows from its seating until it closes (`closePartyTables`), so
  // these are the open parties, read through the table's own small index.
  const openParties = tx.selectDistinct({ id: partyTables.partyId }).from(partyTables);
  const recorded = await tx
    .selectDistinct({ orderId: workingOrderLines.workingOrderId, dishId })
    .from(workingOrders)
    .innerJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      and(
        or(
          sql`${workingOrders.partyId} in ${openParties}`,
          and(isNull(workingOrders.partyId), onUncollectedBill()),
        ),
        or(isNotNull(ticketItems.allergyCurrent), eq(ticketItems.allergyFrozen, false)),
      ),
    );
  if (recorded.length === 0) return;
  const dishes = recorded.map((row) => row.dishId);
  const candidates = await tx
    .select({ ...publishedLineColumns, dishId, menuId: menuVersions.menuId })
    .from(workingOrderLines)
    .innerJoin(menuVersions, eq(menuVersions.id, workingOrderLines.menuVersionId))
    .where(
      and(
        or(inIds(workingOrderLines.id, dishes), inIds(workingOrderLines.parentLineId, dishes)),
        or(
          ...changes.map(({ menuId, productIds }) =>
            and(eq(menuVersions.menuId, menuId), inIds(workingOrderLines.productId, productIds)),
          ),
        ),
      ),
    );
  const hit = new Set<string>();
  for (const change of changes) {
    const lines = candidates.filter(({ menuId }) => menuId === change.menuId);
    if (lines.length === 0) continue;
    const changed = new Set(await linesReadingChange(tx, change, lines));
    for (const line of lines) if (changed.has(line.id)) hit.add(line.dishId);
  }
  const byOrder = new Map<string, string[]>();
  for (const { orderId, dishId: id } of recorded)
    if (hit.has(id)) byOrder.set(orderId, [...(byOrder.get(orderId) ?? []), id]);
  for (const [orderId, lineIds] of byOrder)
    await refreshKitchenAllergyClashes(tx, cfg, orderId, lineIds);
}
