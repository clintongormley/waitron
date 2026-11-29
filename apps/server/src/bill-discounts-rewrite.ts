import { billDiscounts, workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal } from "@waitron/shared";
import { eq, inArray, or } from "drizzle-orm";
import { invalid } from "./menu-request-fields.js";
import { isUuid } from "./till-session.js";
import "./errors.js";

/** A save's answer for a held amount off a dish it changes to another variant. */
export interface ChangedDishDiscountAnswer {
  discountId: string;
  keep: boolean;
}

/** `changedDishDiscounts` from a body, or undefined when it is absent. */
export function parseChangedDishDiscounts(value: unknown): ChangedDishDiscountAnswer[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) invalid("changedDishDiscounts");
  const answers = new Map<string, boolean>();
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) invalid("changedDishDiscounts");
    const { discountId, keep } = entry as { discountId?: unknown; keep?: unknown };
    if (typeof discountId !== "string" || !isUuid(discountId) || typeof keep !== "boolean")
      invalid("changedDishDiscounts");
    const id = discountId.toLowerCase();
    if (answers.has(id) && answers.get(id) !== keep) invalid("changedDishDiscounts");
    answers.set(id, keep);
  }
  return [...answers].map(([discountId, keep]) => ({ discountId, keep }));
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
 * replaces it (`toId`), before the swapped dish is deleted and its rows with it (spec 6.4). A comp
 * or a percentage follows the dish; an amount follows only when `answers` says keep, goes when it
 * says remove, and with no answer refuses `adjustment.amount_on_changed_dish`. An extra's discount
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
  const moves: { id: string; toId: string }[] = [];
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
    if (row.action !== "discount_amount") {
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
  for (const { id, toId } of moves) {
    await tx.update(billDiscounts).set({ lineId: toId }).where(eq(billDiscounts.id, id));
  }
}
