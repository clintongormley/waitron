import {
  deletePendingDiscounts,
  placeLineDiscounts,
  readPendingDiscounts,
  recordDiscountTakenOff,
  setDiscountTotal,
  type PendingDiscount,
} from "@waitron/adjustments";
import { billDiscounts, recordActivity, workingOrderLines, type Transaction } from "@waitron/db";
import { holds, readPersonAuthority } from "@waitron/identity";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  isUuid,
  thousandthsToDecimal,
  perDishExtraPicks,
} from "@waitron/shared";
import { eq, inArray, or, type SQL } from "drizzle-orm";
import { invalid, MONEY } from "./bill-allocation.js";
import { changedDishApproverId } from "./changed-dish-approver.js";
import "./errors.js";

type DishName = { name: string; variantName: string | null };

/** A save's answer for a held amount off a dish whose price it changes, naming the discount by its
 * first row; an edit's new total is in whole cents. */
export type ChangedDishDiscountAnswer =
  | { discountId: string; choice: "keep" }
  | { discountId: string; choice: "remove" }
  | { discountId: string; choice: "edit"; cents: number };

/** How a save settles each held amount off a dish whose price it changes, and whoever, their PIN
 * checked, approves the answers' removals for a person who may not. */
export interface ChangedDishSettlement {
  answers?: readonly ChangedDishDiscountAnswer[];
  approverId?: string;
}

const CHOICES: readonly string[] = ["keep", "remove", "edit"];

/** An edit's amount, a request's money string, in whole cents, more than nothing. */
function editCents(value: unknown): number {
  if (typeof value !== "string" || !MONEY.test(value)) throw invalid("changedDishDiscounts");
  const cents = decimalToCents(decimal(value));
  if (cents <= 0) throw invalid("changedDishDiscounts");
  return cents;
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
        ? { discountId: id, choice, cents: editCents(amount) }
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

/** Each of `dishIds` and its extras, in one query; none when there are none. */
async function readDishLines(tx: Transaction, dishIds: readonly string[]) {
  if (dishIds.length === 0) return [];
  return tx
    .select({
      id: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      extraListId: workingOrderLines.extraListId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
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
}

/** What one of each of `dishIds` costs with its extras, read in one query; none when there are
 * none. */
export async function readDishPrices(
  tx: Transaction,
  dishIds: readonly string[],
): Promise<Map<string, DishPrice>> {
  return dishPrices(await readDishLines(tx, dishIds));
}

/** What one of each dish among `lines`, which hold its extras too, costs with its extras. */
function dishPrices(lines: Awaited<ReturnType<typeof readDishLines>>): Map<string, DishPrice> {
  const prices = new Map<string, DishPrice>();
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
 * deletes every row of it, and records it taken off when a receipt had it, and edit shares a new
 * total, no more than it was, over its rows by what each held. A save is refused, checked in this
 * order and before any held discount is written,
 * `adjustment.amount_on_changed_dish` naming every discount it leaves unanswered, then
 * `authorization.not_permitted` for a remove or an edit by someone who may not give discounts,
 * unless `approverId` may approve them, then `adjustment.exceeds_amount` for an edit above that
 * total. An extra's discount follows to the fresh line's extra of the same list and product, or
 * goes with the old extra. An answer naming any other discount is ignored. Answers the rows of each
 * discount a remove or an edit lowered as a keep would have left them, for
 * {@link refuseChangedDishRemovalsPastLimits} once the save is written, and the approver who
 * approved the save, if any.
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
    /** Who saves: a Remove or an Edit needs them to hold `adjustment.apply` (spec §10), or
     * `approverId` to be someone who may approve discounts, their PIN already checked. */
    operatorId: string | undefined;
    approverId?: string;
    /** The trading clock's time of the save, for its `discount.removed` entries. */
    at?: string;
  },
): Promise<{ kept: PendingDiscount[]; approvedBy: string | null }> {
  const { swaps, extrasBefore, goneLineIds, answers = [], operatorId, approverId, at } = edit;
  const none = { kept: [], approvedBy: null };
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
  if (on.length === 0) return none;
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
  if (held.length === 0) return none;
  const ownAmount = (row: (typeof held)[number]) =>
    row.parentLineId === null && row.action === "discount_amount" && row.origin !== "bill_share";
  // One read for the fresh lines and the dishes holding an amount of their own: a stored dish's
  // rows never answer a lookup by a fresh line's id.
  const lines = await readDishLines(tx, [
    ...new Set([...toOf.values(), ...held.filter(ownAmount).map(({ lineId }) => lineId)]),
  ]);
  const freshDish = new Map(lines.map((line) => [line.id, line]));
  const freshExtra = extrasByKey(lines, (extra) => extra.parentLineId!);
  const prices = dishPrices(lines);
  const moves: HeldDiscountMove[] = [];
  const kept: PendingDiscount[] = [];
  let approvedBy: string | null = null;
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
    const pending = new Map<string, PendingDiscount>();
    for (const row of await readPendingDiscounts(tx, [orderId])) {
      if (!asked.has(row.givenTogether) || goneLineIds.has(row.lineId!)) continue;
      const rows = rowsOf.get(row.givenTogether) ?? [];
      rows.push({ id: row.id, amount: row.amount! });
      rowsOf.set(row.givenTogether, rows);
      pending.set(row.id, row);
    }
    const keptOf = (groupMoves: readonly HeldDiscountMove[], rows: readonly { id: string }[]) => {
      const toOf = new Map(groupMoves.map(({ id, toId }) => [id, toId]));
      for (const { id } of rows) {
        const row = pending.get(id)!;
        kept.push({ ...row, lineId: toOf.get(id) ?? row.lineId });
      }
    };
    const unanswered = [];
    let lowers = false;
    const removed: string[] = [];
    const edits: { rows: { id: string; amount: number }[]; cents: number }[] = [];
    const gone: { discountId: string; from: DishName; total: number; left: number | null }[] = [];
    let tooMuch: AppError | undefined;
    for (const [givenTogether, { from, to, moves: groupMoves }] of asked) {
      const rows = rowsOf.get(givenTogether)!;
      const total = rows.reduce((sum, { amount }) => sum + amount, 0);
      const answer = answerOf.get(rows[0]!.id);
      if (answer === undefined) {
        unanswered.push({ discountId: rows[0]!.id, amount: centsToDecimal(total), from, to });
      } else if (answer.choice === "remove") {
        lowers = true;
        keptOf(groupMoves, rows);
        removed.push(...rows.map(({ id }) => id));
        gone.push({ discountId: rows[0]!.id, from, total, left: null });
      } else {
        moves.push(...groupMoves);
        if (answer.choice === "keep") continue;
        lowers = true;
        if (answer.cents > total) {
          tooMuch ??= new AppError("adjustment.exceeds_amount", {
            requested: centsToDecimal(answer.cents),
            available: centsToDecimal(total),
          });
        }
        edits.push({ rows, cents: answer.cents });
        if (answer.cents < total) {
          keptOf(groupMoves, rows);
          gone.push({ discountId: rows[0]!.id, from, total, left: answer.cents });
        }
      }
    }
    if (unanswered.length > 0) {
      throw new AppError("adjustment.amount_on_changed_dish", {
        workingOrderId: orderId,
        discounts: unanswered,
      });
    }
    if (lowers) approvedBy = await changedDishApproverId(tx, approverId);
    if (
      lowers &&
      approvedBy === null &&
      (operatorId === undefined ||
        !holds(await readPersonAuthority(tx, operatorId), "adjustment.apply"))
    )
      throw new AppError("authorization.not_permitted", { permission: "adjustment.apply" });
    if (tooMuch !== undefined) throw tooMuch;
    for (const { rows, cents } of edits) await setDiscountTotal(tx, rows, cents);
    await deletePendingDiscounts(tx, removed);
    for (const { discountId, from, total, left } of gone) {
      if (left === null)
        await recordDiscountTakenOff(
          tx,
          orderId,
          pending.get(discountId)!,
          operatorId!,
          approvedBy,
        );
      await recordActivity(tx, {
        ...(at === undefined ? {} : { at: new Date(at) }),
        kind: "discount.removed",
        subjectId: orderId,
        personId: operatorId!,
        data: {
          discountId,
          on: { kind: "dish", targetName: staffPresentationName(from) },
          action: "discount_amount",
          percentBp: null,
          amount: centsToDecimal(total),
          left: left === null ? null : centsToDecimal(left),
          approvedBy,
        },
      });
    }
  }
  await moveHeldDiscounts(tx, moves);
  return { kept, approvedBy };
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
  await placeLineDiscounts(
    tx,
    held.map(({ id, lineId }) => ({ id, lineId: parkOn.get(lineId!)!.dishId })),
  );
  return held.map(({ id, lineId }) => ({ id, toId: parkOn.get(lineId!)!.toId }));
}

export async function moveHeldDiscounts(
  tx: Transaction,
  moves: readonly HeldDiscountMove[],
): Promise<void> {
  await placeLineDiscounts(
    tx,
    moves.map(({ id, toId }) => ({ id, lineId: toId })),
  );
}
