import { placeLineDiscount } from "@waitron/adjustments";
import { billDiscounts, workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, isUuid } from "@waitron/shared";
import { eq, inArray, or } from "drizzle-orm";
import { invalid } from "./bill-allocation.js";
import "./errors.js";

/** A save's answer for a held amount off a dish it changes to another variant. */
export interface ChangedDishDiscountAnswer {
  discountId: string;
  keep: boolean;
}

/** `changedDishDiscounts` from a body, or undefined when it is absent, in discount id order: a
 * payment's retry fingerprint reads the list, so answers sent in another order are one request. */
export function parseChangedDishDiscounts(value: unknown): ChangedDishDiscountAnswer[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw invalid("changedDishDiscounts");
  const answers = new Map<string, boolean>();
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) throw invalid("changedDishDiscounts");
    const { discountId, keep } = entry as { discountId?: unknown; keep?: unknown };
    if (typeof discountId !== "string" || !isUuid(discountId) || typeof keep !== "boolean")
      throw invalid("changedDishDiscounts");
    const id = discountId.toLowerCase();
    if (answers.has(id) && answers.get(id) !== keep) throw invalid("changedDishDiscounts");
    answers.set(id, keep);
  }
  return [...answers]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([discountId, keep]) => ({ discountId, keep }));
}

interface ExtraRow {
  id?: string;
  parentLineId?: string | null;
  extraListId?: string | null;
  productId?: string | null;
}

/** Names an extra of dish `dishId` by its list and product. */
const extraKey = (dishId: string, extra: ExtraRow) =>
  `${dishId}|${extra.extraListId}|${extra.productId}`;

/** The id of each extra among `rows` (the first, where two match) by {@link extraKey}, under the
 * dish `dishOf` answers for it. */
function extrasByKey(rows: readonly ExtraRow[], dishOf: (extra: ExtraRow) => string) {
  const ids = new Map<string, string>();
  for (const row of rows) {
    if (row.parentLineId === null || row.parentLineId === undefined) continue;
    const key = extraKey(dishOf(row), row);
    if (!ids.has(key)) ids.set(key, row.id!);
  }
  return ids;
}

/**
 * Moves the held discounts on each swapped dish (`fromId`) and its extras to the fresh line that
 * replaces it (`toId`), before the swapped dish is deleted and its rows with it (spec 6.4). A comp,
 * a percentage or a share of a whole-bill discount follows the dish; the dish's own amount follows
 * only when `answers` says keep, goes when it says remove, and with no answer refuses
 * `adjustment.amount_on_changed_dish`. An extra's discount follows to the fresh line's extra of the
 * same list and product, or goes with the old extra. An answer naming any other discount is
 * ignored.
 */
export async function carrySwappedDishDiscounts(
  tx: Transaction,
  orderId: string,
  swaps: readonly { fromId: string; toId: string }[],
  answers: readonly ChangedDishDiscountAnswer[] = [],
): Promise<void> {
  if (swaps.length === 0) return;
  const toOf = new Map(swaps.map(({ fromId, toId }) => [fromId, toId]));
  const swapped = [...toOf.keys()];
  const held = await tx
    .select({
      id: billDiscounts.id,
      action: billDiscounts.action,
      amount: billDiscounts.amount,
      origin: billDiscounts.origin,
      lineId: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      extraListId: workingOrderLines.extraListId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
    })
    .from(billDiscounts)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
    .where(
      or(inArray(workingOrderLines.id, swapped), inArray(workingOrderLines.parentLineId, swapped)),
    );
  if (held.length === 0) return;
  const freshIds = [...toOf.values()];
  const fresh = await tx
    .select({
      id: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      extraListId: workingOrderLines.extraListId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
    })
    .from(workingOrderLines)
    .where(
      or(
        inArray(workingOrderLines.id, freshIds),
        inArray(workingOrderLines.parentLineId, freshIds),
      ),
    );
  const freshDish = new Map(fresh.map((line) => [line.id, line]));
  const freshExtra = extrasByKey(fresh, (extra) => extra.parentLineId!);
  const keepOf = new Map(answers.map(({ discountId, keep }) => [discountId, keep]));
  const unanswered = [];
  const moves: HeldDiscountMove[] = [];
  for (const row of held) {
    if (row.parentLineId !== null) {
      const extra = freshExtra.get(extraKey(toOf.get(row.parentLineId)!, row));
      if (extra !== undefined) moves.push({ id: row.id, toId: extra });
      continue;
    }
    const toId = toOf.get(row.lineId)!;
    if (row.action !== "discount_amount" || row.origin === "bill_share") {
      moves.push({ id: row.id, toId });
      continue;
    }
    const keep = keepOf.get(row.id);
    if (keep === undefined) {
      const to = freshDish.get(toId)!;
      unanswered.push({
        discountId: row.id,
        amount: centsToDecimal(row.amount!),
        from: { name: row.name, variantName: row.variantName },
        to: { name: to.name, variantName: to.variantName },
      });
    } else if (keep) moves.push({ id: row.id, toId });
  }
  if (unanswered.length > 0) {
    throw new AppError("adjustment.amount_on_changed_dish", {
      workingOrderId: orderId,
      discounts: unanswered,
    });
  }
  await moveHeldDiscounts(tx, moves);
}

/** A held discount and the line it moves to. */
export interface HeldDiscountMove {
  id: string;
  toId: string;
}

/**
 * Parks on its dish each held discount on one of a dish's `removed` extras that the edit writes
 * again among its `added` rows (the same list and product: its count changed), and answers where
 * each goes. The removed row's delete would cascade to its held discounts, and the added row is not
 * yet written, so the caller parks them before any delete and hands the answer to
 * {@link moveHeldDiscounts} once the added rows are written. A held discount on an extra removed
 * outright is left to go with it.
 */
export async function parkRewrittenExtraDiscounts(
  tx: Transaction,
  rewrites: readonly {
    dishId: string;
    removed: readonly ExtraRow[];
    added: readonly ExtraRow[];
  }[],
): Promise<HeldDiscountMove[]> {
  const parkOn = new Map<string, { dishId: string; toId: string }>();
  for (const { dishId, removed, added } of rewrites) {
    const addedExtra = extrasByKey(added, () => dishId);
    for (const extra of removed) {
      const toId = addedExtra.get(extraKey(dishId, extra));
      if (toId !== undefined) parkOn.set(extra.id!, { dishId, toId });
    }
  }
  if (parkOn.size === 0) return [];
  const held = await tx
    .select({ id: billDiscounts.id, lineId: billDiscounts.lineId })
    .from(billDiscounts)
    .where(inArray(billDiscounts.lineId, [...parkOn.keys()]));
  const moves: HeldDiscountMove[] = [];
  for (const { id, lineId } of held) {
    const { dishId, toId } = parkOn.get(lineId!)!;
    await placeLineDiscount(tx, id, dishId);
    moves.push({ id, toId });
  }
  return moves;
}

export async function moveHeldDiscounts(
  tx: Transaction,
  moves: readonly HeldDiscountMove[],
): Promise<void> {
  for (const { id, toId } of moves) await placeLineDiscount(tx, id, toId);
}
