import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  adjustments,
  lineServiceCancellations,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { frozenLineIdSources } from "./set-menu-freeze.js";
import "./errors.js";

/**
 * Refuses moving these set-menu dishes away from their set menu when that would unfreeze them
 * (D18): `set_menu.moves_with_set_menu` for a dish whose cancel kept its charge or whose service
 * was cancelled, itself or through an extra (D30, D34), or one holding a discount given on it,
 * which the grouping leaves in place on any bill.
 */
export async function refuseMovingFrozenDishes(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<void> {
  if (lineIds.length === 0) return;
  const ids = sql`(select value from json_each(${JSON.stringify(lineIds)}))`;
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      name: workingOrderLines.name,
      parentLineId: workingOrderLines.parentLineId,
      cancellationLineId: lineServiceCancellations.lineId,
      keptChargeId: adjustments.id,
    })
    .from(workingOrderLines)
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .leftJoin(
      adjustments,
      and(
        eq(adjustments.lineId, workingOrderLines.id),
        eq(adjustments.action, "cancel"),
        eq(adjustments.chargeKept, true),
      ),
    )
    .where(or(inArray(workingOrderLines.id, ids), inArray(workingOrderLines.parentLineId, ids)))
    .orderBy(workingOrderLines.lineNo);
  const dishes = rows.filter(({ parentLineId }) => parentLineId === null);
  const cancelled = dishes.find(
    ({ cancellationLineId, keptChargeId }) => cancellationLineId !== null || keptChargeId !== null,
  );
  if (cancelled !== undefined)
    throw new AppError("set_menu.moves_with_set_menu", { dishName: cancelled.name });
  const { reduced, held } = await frozenLineIdSources(
    tx,
    rows.map(({ id }) => id),
  );
  const heldDishIds = new Set(
    rows.flatMap(({ id, parentLineId }) => (held.has(id) ? [parentLineId ?? id] : [])),
  );
  const heldDish = dishes.find(({ id }) => heldDishIds.has(id) || reduced.has(id));
  if (heldDish !== undefined)
    throw new AppError("set_menu.moves_with_set_menu", { dishName: heldDish.name });
}
