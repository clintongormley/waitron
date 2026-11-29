import {
  byQuantity,
  deletePendingDiscounts,
  placeLineDiscount,
  readPendingDiscounts,
  setPendingDiscountAmount,
} from "@waitron/adjustments";
import { billDiscounts, workingOrderLines, type Transaction } from "@waitron/db";
import { holds, readPersonAuthority } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  isUuid,
  MONEY_SCALE,
  thousandthsToDecimal,
  toScale,
} from "@waitron/shared";
import { eq, inArray, or, type SQL } from "drizzle-orm";
import { invalid } from "./bill-allocation.js";
import { perDishExtraPicks } from "./order-line-quantities.js";
import "./errors.js";

/** A save's answer for a held amount off a dish whose price it changes, naming the discount by its
 * first row; an edit's amount is a decimal string at money scale. */
export type ChangedDishDiscountAnswer =
  | { discountId: string; choice: "keep" }
  | { discountId: string; choice: "remove" }
  | { discountId: string; choice: "edit"; amount: string };

const CHOICES: readonly string[] = ["keep", "remove", "edit"];

/** An edit's amount as whole cents' literal, more than nothing. */
function editAmount(value: unknown): string {
  if (typeof value !== "string") throw invalid("changedDishDiscounts");
  let cents: number;
  try {
    const amount = decimal(value);
    if (compareDecimal(toScale(amount, MONEY_SCALE), amount) !== 0) throw new RangeError(value);
    cents = decimalToCents(amount);
  } catch {
    throw invalid("changedDishDiscounts");
  }
  if (cents <= 0) throw invalid("changedDishDiscounts");
  return centsToDecimal(cents);
}

/** `changedDishDiscounts` from a body, or undefined when it is absent, in discount id order: a
 * payment's retry fingerprint reads the list, so answers sent in another order are one request. */
export function parseChangedDishDiscounts(value: unknown): ChangedDishDiscountAnswer[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw invalid("changedDishDiscounts");
  const answers = new Map<string, ChangedDishDiscountAnswer>();
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) throw invalid("changedDishDiscounts");
    const { discountId, choice, amount } = entry as {
      discountId?: unknown;
      choice?: unknown;
      amount?: unknown;
    };
    if (
      typeof discountId !== "string" ||
      !isUuid(discountId) ||
      typeof choice !== "string" ||
      !CHOICES.includes(choice) ||
      (choice === "edit") !== Object.hasOwn(entry, "amount")
    )
      throw invalid("changedDishDiscounts");
    const id = discountId.toLowerCase();
    const answer: ChangedDishDiscountAnswer =
      choice === "edit"
        ? { discountId: id, choice, amount: editAmount(amount) }
        : { discountId: id, choice: choice as "keep" | "remove" };
    const seen = answers.get(id);
    if (seen !== undefined && JSON.stringify(seen) !== JSON.stringify(answer))
      throw invalid("changedDishDiscounts");
    answers.set(id, answer);
  }
  return [...answers.values()].sort((a, b) => (a.discountId < b.discountId ? -1 : 1));
}

/** What one of a dish costs with its extras, whatever its quantity: `cents / per` cents, from the
 * stored unit prices, never a rounded line total divided back. */
export interface DishPrice {
  cents: bigint;
  per: bigint;
}

/** What one of each of `dishIds` costs with its extras, read in one query; none when there are
 * none. */
export async function readDishPrices(
  tx: Transaction,
  dishIds: readonly string[],
): Promise<Map<string, DishPrice>> {
  const prices = new Map<string, DishPrice>();
  if (dishIds.length === 0) return prices;
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      quantity: workingOrderLines.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      unitPriceGross: workingOrderLines.unitPriceGross,
    })
    .from(workingOrderLines)
    .where(
      or(
        inArray(workingOrderLines.id, [...dishIds]),
        inArray(workingOrderLines.parentLineId, [...dishIds]),
      ),
    );
  const dishes = new Map(lines.map((line) => [line.id, line]));
  for (const line of lines) {
    if (line.parentLineId !== null) continue;
    // A line charges `unit_price_gross × quantity ÷ price_quantity`; quantities are thousandths.
    prices.set(line.id, {
      cents: BigInt(line.unitPriceGross) * 1000n,
      per: BigInt(line.priceQuantity),
    });
  }
  for (const line of lines) {
    if (line.parentLineId === null) continue;
    const perDish = perDishExtraPicks(
      thousandthsToDecimal(line.quantity),
      thousandthsToDecimal(dishes.get(line.parentLineId)!.quantity),
      thousandthsToDecimal(line.priceQuantity),
    );
    const price = prices.get(line.parentLineId)!;
    price.cents += BigInt(line.unitPriceGross) * BigInt(perDish) * price.per;
  }
  return prices;
}

/** Whether one of a dish costs something else `after` than `before`. */
const repriced = (before: DishPrice, after: DishPrice) =>
  before.cents * after.per !== after.cents * before.per;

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
 * replaces it (`toId`), before the swapped dish is deleted and its rows with it (spec 6.4), and
 * settles the dish's own amount off where the save changes its price: a swap to a variant at
 * another price, or a change to the extras of a dish in `extrasBefore` (its price before the save).
 * A comp, a percentage or a share of a whole-bill discount follows the dish, as does an amount
 * whose dish keeps its price. An amount whose dish's price changes is asked about as the whole
 * discount given with it (its rows sharing `given_together`, but for those on lines the save
 * deletes, which go with them), under the id of its first row: keep leaves it as it was, remove
 * deletes every row of it, and edit shares a new total, no more than it was, over its rows by what
 * each held; with no answer the save is refused `adjustment.amount_on_changed_dish`, an edit above
 * that total `adjustment.exceeds_amount`, and a remove or an edit by someone who may not give
 * discounts `authorization.not_permitted`. An extra's
 * discount follows to the fresh line's extra of the same list and product, or goes with the old
 * extra. An answer naming any other discount is ignored.
 */
export async function carryChangedDishDiscounts(
  tx: Transaction,
  orderId: string,
  edit: {
    swaps: readonly { fromId: string; toId: string }[];
    extrasBefore: ReadonlyMap<string, DishPrice>;
    /** The lines the save deletes outright, extras included: not swapped dishes. */
    goneLineIds: ReadonlySet<string>;
    answers?: readonly ChangedDishDiscountAnswer[];
    /** Who saves: a Remove or an Edit needs them to hold `adjustment.apply` (spec §10). */
    operatorId: string | undefined;
  },
): Promise<void> {
  const { swaps, extrasBefore, goneLineIds, answers = [], operatorId } = edit;
  const toOf = new Map(swaps.map(({ fromId, toId }) => [fromId, toId]));
  const swapped = [...toOf.keys()];
  const extrasChanged = [...extrasBefore.keys()].filter((id) => !toOf.has(id));
  const on: SQL[] = [];
  if (swapped.length > 0) {
    on.push(
      inArray(workingOrderLines.id, swapped),
      inArray(workingOrderLines.parentLineId, swapped),
    );
  }
  if (extrasChanged.length > 0) on.push(inArray(workingOrderLines.id, extrasChanged));
  if (on.length === 0) return;
  const held = await tx
    .select({
      id: billDiscounts.id,
      action: billDiscounts.action,
      origin: billDiscounts.origin,
      givenTogether: billDiscounts.givenTogether,
      lineId: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      extraListId: workingOrderLines.extraListId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
    })
    .from(billDiscounts)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
    .where(or(...on));
  if (held.length === 0) return;
  const ownAmount = (row: (typeof held)[number]) =>
    row.parentLineId === null && row.action === "discount_amount" && row.origin !== "bill_share";
  const freshIds = [...toOf.values()];
  const fresh =
    freshIds.length === 0
      ? []
      : await tx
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
  const amounts = held.filter(ownAmount);
  const prices = await readDishPrices(
    tx,
    amounts.flatMap(({ lineId }) => {
      const toId = toOf.get(lineId);
      return toId === undefined ? [lineId] : [lineId, toId];
    }),
  );
  const moves: HeldDiscountMove[] = [];
  /** Each asked discount's `given_together`, with the dishes it changes before and after. */
  const asked = new Map<
    string,
    {
      from: { name: string; variantName: string | null };
      to: { name: string; variantName: string | null };
      moves: HeldDiscountMove[];
    }
  >();
  for (const row of held) {
    if (row.parentLineId !== null) {
      if (!toOf.has(row.parentLineId)) continue;
      const extra = freshExtra.get(extraKey(toOf.get(row.parentLineId)!, row));
      if (extra !== undefined) moves.push({ id: row.id, toId: extra });
      continue;
    }
    const toId = toOf.get(row.lineId);
    if (!ownAmount(row)) {
      if (toId !== undefined) moves.push({ id: row.id, toId });
      continue;
    }
    const before = toId === undefined ? extrasBefore.get(row.lineId)! : prices.get(row.lineId)!;
    const after = prices.get(toId ?? row.lineId)!;
    if (!repriced(before, after)) {
      if (toId !== undefined) moves.push({ id: row.id, toId });
      continue;
    }
    const from = { name: row.name, variantName: row.variantName };
    const to = toId === undefined ? from : freshDish.get(toId)!;
    const group = asked.get(row.givenTogether) ?? {
      from,
      to: { name: to.name, variantName: to.variantName },
      moves: [],
    };
    if (toId !== undefined) group.moves.push({ id: row.id, toId });
    asked.set(row.givenTogether, group);
  }
  if (asked.size > 0) {
    const answerOf = new Map(answers.map((answer) => [answer.discountId, answer]));
    const rowsOf = new Map<string, { id: string; amount: number }[]>();
    for (const row of await readPendingDiscounts(tx, [orderId])) {
      if (!asked.has(row.givenTogether) || goneLineIds.has(row.lineId!)) continue;
      const rows = rowsOf.get(row.givenTogether) ?? [];
      rows.push({ id: row.id, amount: row.amount! });
      rowsOf.set(row.givenTogether, rows);
    }
    const unanswered = [];
    let lowers = false;
    const removed: string[] = [];
    const amountsSet: { id: string; amount: number }[] = [];
    for (const [givenTogether, { from, to, moves: groupMoves }] of asked) {
      const rows = rowsOf.get(givenTogether)!;
      const total = rows.reduce((sum, { amount }) => sum + amount, 0);
      const answer = answerOf.get(rows[0]!.id);
      if (answer === undefined) {
        unanswered.push({ discountId: rows[0]!.id, amount: centsToDecimal(total), from, to });
      } else if (answer.choice === "remove") {
        lowers = true;
        removed.push(...rows.map(({ id }) => id));
      } else {
        moves.push(...groupMoves);
        if (answer.choice === "keep") continue;
        lowers = true;
        const cents = decimalToCents(decimal(answer.amount));
        if (cents > total) {
          throw new AppError("adjustment.exceeds_amount", {
            requested: answer.amount,
            available: centsToDecimal(total),
          });
        }
        const shares = byQuantity(
          cents,
          rows.map(({ amount }) => amount),
        );
        rows.forEach(({ id, amount }, at) => {
          const share = shares[at]!;
          if (share === 0) removed.push(id);
          else if (share !== amount) amountsSet.push({ id, amount: share });
        });
      }
    }
    if (unanswered.length > 0) {
      throw new AppError("adjustment.amount_on_changed_dish", {
        workingOrderId: orderId,
        discounts: unanswered,
      });
    }
    if (
      lowers &&
      (operatorId === undefined ||
        !holds(await readPersonAuthority(tx, operatorId), "adjustment.apply"))
    )
      throw new AppError("authorization.not_permitted", { permission: "adjustment.apply" });
    for (const { id, amount } of amountsSet) await setPendingDiscountAmount(tx, id, amount);
    await deletePendingDiscounts(tx, removed);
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
