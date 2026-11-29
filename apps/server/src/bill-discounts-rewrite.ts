import { placeLineDiscount } from "@waitron/adjustments";
import { billDiscounts, workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, isUuid } from "@waitron/shared";
import { inArray, or } from "drizzle-orm";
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

async function linesWithExtras(tx: Transaction, dishIds: readonly string[]) {
  return tx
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
        inArray(workingOrderLines.id, [...dishIds]),
        inArray(workingOrderLines.parentLineId, [...dishIds]),
      ),
    );
}

/**
 * Moves the held discounts on each swapped dish (`fromId`) and its extras to the fresh line that
 * replaces it (`toId`), before the swapped dish is deleted and its rows with it (spec 6.4). A comp,
 * a percentage or a share of a whole-bill discount follows the dish; the dish's own amount follows
 * only when `answers` says keep, goes when it says remove, and with no answer refuses
 * `adjustment.amount_on_changed_dish`. An extra's discount
 * follows to the fresh line's extra of the same list and product, or goes with the old extra.
 * An answer naming any other discount is ignored.
 */
export async function carrySwappedDishDiscounts(
  tx: Transaction,
  orderId: string,
  swaps: readonly { fromId: string; toId: string }[],
  answers: readonly ChangedDishDiscountAnswer[] = [],
): Promise<void> {
  if (swaps.length === 0) return;
  const old = await linesWithExtras(
    tx,
    swaps.map(({ fromId }) => fromId),
  );
  const held = await tx
    .select({
      id: billDiscounts.id,
      lineId: billDiscounts.lineId,
      action: billDiscounts.action,
      amount: billDiscounts.amount,
      origin: billDiscounts.origin,
    })
    .from(billDiscounts)
    .where(
      inArray(
        billDiscounts.lineId,
        old.map(({ id }) => id),
      ),
    );
  if (held.length === 0) return;
  const fresh = await linesWithExtras(
    tx,
    swaps.map(({ toId }) => toId),
  );
  const lineOf = new Map([...old, ...fresh].map((line) => [line.id, line]));
  const toOf = new Map(swaps.map(({ fromId, toId }) => [fromId, toId]));
  const keepOf = new Map(answers.map(({ discountId, keep }) => [discountId, keep]));
  const unanswered = [];
  const moves: HeldDiscountMove[] = [];
  for (const row of held) {
    const line = lineOf.get(row.lineId!)!;
    if (line.parentLineId !== null) {
      const toId = toOf.get(line.parentLineId)!;
      const extra = fresh.find(
        (candidate) =>
          candidate.parentLineId === toId &&
          candidate.extraListId === line.extraListId &&
          candidate.productId === line.productId,
      );
      if (extra !== undefined) moves.push({ id: row.id, toId: extra.id });
      continue;
    }
    const toId = toOf.get(line.id)!;
    if (row.action !== "discount_amount" || row.origin === "bill_share") {
      moves.push({ id: row.id, toId });
      continue;
    }
    const keep = keepOf.get(row.id);
    if (keep === undefined) {
      const to = lineOf.get(toId)!;
      unanswered.push({
        discountId: row.id,
        amount: centsToDecimal(row.amount!),
        from: { name: line.name, variantName: line.variantName },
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

interface ExtraRow {
  id?: string;
  extraListId?: string | null;
  productId?: string | null;
}

/**
 * Parks on `dishId` each held discount on one of its `removed` extras that the edit writes again
 * among `added` (the same list and product: its count changed), and answers where each goes. The
 * removed row's delete would cascade to its held discounts, and the added row is not yet written,
 * so the caller hands the answer to {@link moveHeldDiscounts} once it is. A held discount on an
 * extra removed outright is left to go with it.
 */
export async function parkRewrittenExtraDiscounts(
  tx: Transaction,
  dishId: string,
  removed: readonly ExtraRow[],
  added: readonly ExtraRow[],
): Promise<HeldDiscountMove[]> {
  const toOf = new Map<string, string>();
  for (const extra of removed) {
    const to = added.find(
      (row) => row.extraListId === extra.extraListId && row.productId === extra.productId,
    );
    if (to !== undefined) toOf.set(extra.id!, to.id!);
  }
  if (toOf.size === 0) return [];
  const held = await tx
    .select({ id: billDiscounts.id, lineId: billDiscounts.lineId })
    .from(billDiscounts)
    .where(inArray(billDiscounts.lineId, [...toOf.keys()]));
  const moves = held.map(({ id, lineId }) => ({ id, toId: toOf.get(lineId!)! }));
  await moveHeldDiscounts(
    tx,
    moves.map(({ id }) => ({ id, toId: dishId })),
  );
  return moves;
}

export async function moveHeldDiscounts(
  tx: Transaction,
  moves: readonly HeldDiscountMove[],
): Promise<void> {
  for (const { id, toId } of moves) await placeLineDiscount(tx, id, toId);
}
