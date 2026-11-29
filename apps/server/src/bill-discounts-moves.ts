import { randomUUID } from "node:crypto";
import {
  byQuantity,
  insertPendingDiscount,
  moveShare,
  placeBillDiscount,
  placeSetMenuDiscount,
  readPendingDiscounts,
  workOutBillDiscounts,
  type BillDiscountLine,
  type NewShare,
  type PendingBillDiscount,
  type PendingDiscount,
  type WorkedBill,
} from "@waitron/adjustments";
import { readOrderPlaces, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { and, eq, inArray } from "drizzle-orm";
import { readBillDiscountLines, targetOf } from "./bill-discounts-read.js";
import { refusalOrderName } from "./current-order-label.js";

// Only while `traceDiscountOrigins` runs on a transaction: each discount row a move made on it,
// and the row it stands for. Keyed by the transaction, as the rows are made deep inside the move.
const origins = new WeakMap<Transaction, Map<string, string>>();

/** Notes on `tx` that discount row `id` was made to stand for row `from`. */
export function noteDiscountOrigin(tx: Transaction, id: string, from: string): void {
  origins.get(tx)?.set(id, from);
}

/** Runs `run` with every discount row made on `tx` noted as the row it was made from, inside any
 * such run already going; answers, whether `run` answers or throws, the row each id stands for,
 * through every copy or share of one. */
async function withOrigins<T>(
  tx: Transaction,
  run: () => Promise<T>,
): Promise<
  | { result: T; standsFor: (id: string) => string }
  | { error: unknown; standsFor: (id: string) => string }
> {
  const outer = origins.get(tx);
  const made = outer ?? new Map<string, string>();
  if (outer === undefined) origins.set(tx, made);
  const standsFor = (id: string): string => {
    const from = made.get(id);
    return from === undefined ? id : standsFor(from);
  };
  try {
    return { result: await run(), standsFor };
  } catch (error) {
    return { error, standsFor };
  } finally {
    if (outer === undefined) origins.delete(tx);
  }
}

/**
 * Runs `move` on `tx`, then answers, for each discount the bill `billOf` names in its result
 * holds, the row it stands for that was there before `move` ran: itself, when `move` only moved
 * it, or the row it was copied or shared from, through every copy or share `move` made of one.
 */
export async function traceDiscountOrigins<T>(
  tx: Transaction,
  move: () => Promise<T>,
  billOf: (result: T) => string,
): Promise<{ result: T; discountsFrom: Map<string, string> }> {
  const traced = await withOrigins(tx, move);
  if ("error" in traced) throw traced.error;
  const { result, standsFor } = traced;
  const held = await readPendingDiscounts(tx, [billOf(result)]);
  return { result, discountsFrom: new Map(held.map(({ id }) => [id, standsFor(id)])) };
}

/** Runs `run` on `tx`; what it throws goes through `named` first, told the row each discount row
 * made while it ran stands for, on whichever bill it was made. */
export async function renamingByOrigin<T>(
  tx: Transaction,
  run: () => Promise<T>,
  named: (error: unknown, standsFor: (id: string) => string) => unknown,
): Promise<T> {
  const traced = await withOrigins(tx, run);
  if ("error" in traced) throw named(traced.error, traced.standsFor);
  return traced.result;
}

/**
 * How a move carries the whole-bill discounts of the bills it takes dishes from (spec 6.4):
 * `into_new` to a bill made for the move, `into_existing` to one that was already there, `undo`
 * (a declined card putting its items back) by giving back what the move took
 * ({@link giveSharesBack}). Each also carries the set menus' own discounts whose rows it took. A
 * move given none carries none: a caller passing `deferTarget` works out the destination's set
 * menus after its last move into it, then calls {@link shareMovedDiscounts} itself.
 */
export type DiscountMove = "into_new" | "into_existing" | "undo";

/** The lines a move took off one bill, extras included. */
export interface MovedLines {
  fromBillId: string;
  lineIds: readonly string[];
}

/** A set menu's own held discount whose row a move took, and the dishes placed in that row. */
export interface ArrivingSetMenu {
  id: string;
  setMenuId: string;
  dishIds: string[];
}

/** The dishes of `billId` placed in each of `rowIds`, by row. */
async function dishesPlacedIn(
  tx: Transaction,
  billId: string,
  rowIds: readonly string[],
): Promise<Map<string, string[]>> {
  const dishes = await tx
    .select({ id: workingOrderLines.id, setMenuLineId: workingOrderLines.setMenuLineId })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        eq(workingOrderLines.setMenuRole, "dish"),
        inArray(workingOrderLines.setMenuLineId, [...rowIds]),
      ),
    );
  const placed = new Map<string, string[]>();
  for (const { id, setMenuLineId } of dishes) {
    const ids = placed.get(setMenuLineId!);
    if (ids === undefined) placed.set(setMenuLineId!, [id]);
    else ids.push(id);
  }
  return placed;
}

/** Each set-menu row of `billId` holding a discount of its own or a share of a bill (D8) every
 * dish placed in which is among `dishIds`, so the row moves with them (spec 6.4). */
export async function setMenusHeldWhole(
  tx: Transaction,
  billId: string,
  dishIds: readonly string[],
): Promise<string[]> {
  // A share on a dish or an extra names a line no dish is placed in, so the filter below drops it.
  const rowIds = [
    ...new Set(
      (await readPendingDiscounts(tx, [billId])).flatMap(({ lineId, setMenuLineId, origin }) =>
        lineId === null && setMenuLineId !== null
          ? [setMenuLineId]
          : origin === "bill_share"
            ? [lineId!]
            : [],
      ),
    ),
  ];
  if (rowIds.length === 0) return [];
  const placed = await dishesPlacedIn(tx, billId, rowIds);
  const named = new Set(dishIds);
  return rowIds.filter((rowId) => placed.get(rowId)?.every((id) => named.has(id)) === true);
}

/**
 * The set menus' own discounts whose rows `moves` took to `toBillId`, read before its set menus
 * are worked out again, which can move the dishes to other rows.
 */
export async function setMenuDiscountsArriving(
  tx: Transaction,
  toBillId: string,
  moves: readonly MovedLines[],
  everyLine = false,
): Promise<ArrivingSetMenu[]> {
  const moved = new Set(moves.flatMap(({ lineIds }) => lineIds));
  const fromIds = [...new Set(moves.map(({ fromBillId }) => fromBillId))];
  // A move of every line (`everyLine`: a merge, a declined card's put-back) takes too a set menu's
  // discount that has lost its row.
  const held = (await readPendingDiscounts(tx, fromIds)).filter(
    ({ lineId, setMenuId, setMenuLineId }) =>
      lineId === null &&
      setMenuId !== null &&
      (setMenuLineId === null ? everyLine : moved.has(setMenuLineId)),
  );
  if (held.length === 0) return [];
  const placed = await dishesPlacedIn(
    tx,
    toBillId,
    held.flatMap(({ setMenuLineId }) => (setMenuLineId === null ? [] : [setMenuLineId])),
  );
  return held.map(({ id, setMenuId, setMenuLineId }) => ({
    id,
    setMenuId: setMenuId!,
    dishIds: (setMenuLineId === null ? undefined : placed.get(setMenuLineId)) ?? [],
  }));
}

/** Each set-menu row of `billId` and the set menu it is. */
async function setMenuRowsOf(tx: Transaction, billId: string): Promise<Map<string, string>> {
  const rows = await tx
    .select({ id: workingOrderLines.id, setMenuId: workingOrderLines.setMenuId })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        eq(workingOrderLines.setMenuRole, "set_menu"),
      ),
    );
  return new Map(rows.map(({ id, setMenuId }) => [id, setMenuId!]));
}

/**
 * Each of `arriving` on `toBillId`, on the row of its set menu its grouping now places every one of
 * its dishes in, or on no row when there is none (spec 6.4, 6.7).
 */
async function placeArriving(
  tx: Transaction,
  toBillId: string,
  arriving: readonly ArrivingSetMenu[],
  destination: readonly BillDiscountLine[],
  menuRows: ReadonlyMap<string, string>,
): Promise<void> {
  for (const { id, setMenuId, dishIds } of arriving) {
    const rowId = rowHoldingEvery(destination, menuRows, setMenuId, dishIds);
    await placeSetMenuDiscount(tx, id, toBillId, rowId);
  }
}

/** The row of set menu `setMenuId` that `lines` place every one of `dishIds` in, `menuRows` each
 * set-menu row's set menu; null when there is none. */
export function rowHoldingEvery(
  lines: readonly BillDiscountLine[],
  menuRows: ReadonlyMap<string, string>,
  setMenuId: string,
  dishIds: readonly string[],
): string | null {
  const rowOf = new Map(lines.map(({ id, setMenuLineId }) => [id, setMenuLineId]));
  const rowId = dishIds.length === 0 ? null : (rowOf.get(dishIds[0]!) ?? null);
  return rowId !== null &&
    menuRows.get(rowId) === setMenuId &&
    dishIds.every((dishId) => rowOf.get(dishId) === rowId)
    ? rowId
    : null;
}

/**
 * The lines of `destination` whose charge a share of `movedIds`' bill goes on: each moved line
 * but a set-menu row, and each set-menu row every dish placed in which moved (a row holding a dish
 * that did not move takes none).
 */
function sharingLines(
  destination: readonly BillDiscountLine[],
  movedIds: ReadonlySet<string>,
  menuRows: ReadonlyMap<string, string>,
): BillDiscountLine[] {
  const dishesOf = new Map<string, string[]>();
  for (const { id, setMenuLineId } of destination) {
    if (setMenuLineId === null) continue;
    const ids = dishesOf.get(setMenuLineId);
    if (ids === undefined) dishesOf.set(setMenuLineId, [id]);
    else ids.push(id);
  }
  return destination.filter(({ id }) => {
    if (!menuRows.has(id)) return movedIds.has(id);
    const dishes = dishesOf.get(id) ?? [];
    return dishes.length > 0 && dishes.every((dish) => movedIds.has(dish));
  });
}

/** What `lines` charge before any discount, in cents. */
export const charges = (lines: readonly BillDiscountLine[]) =>
  lines.reduce((sum, { lineTotal }) => sum + lineTotal, 0);

/** What each discount of `worked` takes off each line it moved, by discount, then by line. */
function takenOffEachLine(
  lines: readonly BillDiscountLine[],
  worked: WorkedBill,
): Map<string, Map<string, number>> {
  const left = new Map(lines.map(({ id, lineTotal }) => [id, lineTotal]));
  const taken = new Map<string, Map<string, number>>();
  for (const { id, lines: moved } of worked.discounts) {
    const off = new Map<string, number>();
    for (const { lineId, rows } of moved) {
      const after = rows.reduce((sum, { total }) => sum + total, 0);
      off.set(lineId, left.get(lineId)! - after);
      left.set(lineId, after);
    }
    taken.set(id, off);
  }
  return taken;
}

/** The columns a held row's copy or share keeps of it, under a new `given_together`: a share or
 * copy is a till row of its own (D8). */
export function keptOf(row: PendingDiscount): NewShare {
  const { id, billId, action, percentBp, amount, sharedFrom, ...kept } = row;
  void [id, billId, action, percentBp, amount, sharedFrom];
  return { ...kept, givenTogether: randomUUID() };
}

/** One of a source's whole-bill discounts as a new bill takes it: `row` with the new bill as its
 * target, copied whole when `cents` is null (a percentage), otherwise `cents` of its amount. */
export interface IntoNewBillShare {
  row: PendingDiscount & PendingBillDiscount;
  cents: number | null;
}

/**
 * What a new bill holding `destination`, moved off one source left holding `left`, takes of that
 * source's whole-bill discounts `held` (spec 6.4), both bills' set menus worked out again: each
 * percentage copied, and of each amount its share by what the two bills charge before discounts,
 * the cent left over staying on the source, as far as the new bill, holding `onDestination`
 * too, can take it. An amount the new bill takes nothing of is left out.
 */
export function sharesIntoNewBill(
  held: readonly PendingDiscount[],
  left: readonly BillDiscountLine[],
  destination: readonly BillDiscountLine[],
  onDestination: readonly PendingBillDiscount[],
): IntoNewBillShare[] {
  const stays = charges(left);
  const arrived = charges(destination);
  const copies = held.flatMap((row): (PendingDiscount & PendingBillDiscount)[] => {
    const amount =
      row.action === "discount_amount"
        ? arrived === 0
          ? 0
          : byQuantity(row.amount!, [stays, arrived])[1]!
        : null;
    return amount === 0 ? [] : [{ ...row, target: { kind: "bill" }, amount }];
  });
  const takes = new Map(
    workOutBillDiscounts(destination, [...onDestination, ...copies]).discounts.map(
      ({ id, takes }) => [id, takes],
    ),
  );
  return copies.flatMap((row): IntoNewBillShare[] => {
    if (row.action === "discount_percent") return [{ row, cents: null }];
    const cents = takes.get(row.id)!;
    return cents > 0 ? [{ row, cents }] : [];
  });
}

/**
 * Carries the whole-bill discounts of the bills `moves` took lines off to `toBillId`, once both
 * bills' set menus are worked out again (spec 6.4). An amount's share is its part of what the
 * source and the moved lines charge, before discounts, the cent left over staying on the source.
 * Into a new bill holding only one source's lines, a percentage is copied (the source keeps it)
 * and as much of an amount's share as the new bill takes moves into a whole-bill share of it, the
 * rest staying on the source. Otherwise (an existing bill, or a new one holding lines of several
 * bills, D9) each of {@link sharingLines} takes, as an amount of its own (D8), what the discount,
 * or the amount's share, takes off it once their own discounts are off; an amount's source keeps
 * what they do not take. First, each of `arriving`, read before the
 * destination's set menus were worked out again, goes on the row now holding its dishes.
 */
export async function shareMovedDiscounts(
  tx: Transaction,
  toBillId: string,
  into: DiscountMove,
  moves: readonly MovedLines[],
  arriving: readonly ArrivingSetMenu[] = [],
): Promise<void> {
  const fromIds = [
    ...new Set(moves.filter(({ lineIds }) => lineIds.length > 0).map((m) => m.fromBillId)),
  ];
  const held = (await readPendingDiscounts(tx, fromIds)).filter(
    ({ lineId, setMenuId }) => lineId === null && setMenuId === null,
  );
  if (held.length === 0 && arriving.length === 0) return;
  const lines = await readBillDiscountLines(tx, [toBillId, ...fromIds]);
  const destination = lines.get(toBillId) ?? [];
  const menuRows = await setMenuRowsOf(tx, toBillId);
  await placeArriving(tx, toBillId, arriving, destination, menuRows);
  if (held.length === 0 || into === "undo") return;
  const onDestination = await readPendingDiscounts(tx, [toBillId]);
  if (into === "into_new" && fromIds.length === 1) {
    const shares = sharesIntoNewBill(
      held,
      lines.get(fromIds[0]!) ?? [],
      destination,
      onDestination.map((row) => ({ ...row, target: targetOf(row) })),
    );
    for (const { row, cents } of shares) {
      const copy = { ...keptOf(row), workingOrderId: toBillId };
      const id =
        cents === null
          ? await insertPendingDiscount(tx, {
              ...copy,
              action: row.action,
              percentBp: row.percentBp,
            })
          : await moveShare(tx, row.id, cents, copy);
      noteDiscountOrigin(tx, id, row.id);
    }
    return;
  }
  let position = Math.max(0, ...onDestination.map(({ position }) => position)) + 1;
  const names = await billNames(tx, fromIds);
  for (const fromBillId of fromIds) {
    const rows = held.filter(({ billId }) => billId === fromBillId);
    if (rows.length === 0) continue;
    const movedIds = new Set(
      moves.filter((move) => move.fromBillId === fromBillId).flatMap(({ lineIds }) => lineIds),
    );
    const moved = sharingLines(destination, movedIds, menuRows);
    const arrived = charges(moved);
    if (arrived === 0) continue;
    const left = charges(lines.get(fromBillId) ?? []);
    const sharing = new Set(moved.map(({ id }) => id));
    const own: PendingBillDiscount[] = onDestination
      .filter(({ lineId, setMenuLineId }) => sharing.has(lineId ?? setMenuLineId ?? ""))
      .map((row) => ({ ...row, target: targetOf(row) }));
    const shares: PendingBillDiscount[] = rows.flatMap((row) => {
      const amount =
        row.action === "discount_amount" ? byQuantity(row.amount!, [left, arrived])[1]! : null;
      if (amount === 0) return [];
      return [{ ...row, target: { kind: "bill" }, amount }];
    });
    const taken = takenOffEachLine(moved, workOutBillDiscounts(moved, [...own, ...shares]));
    for (const share of shares) {
      const row = rows.find(({ id }) => id === share.id)!;
      for (const line of moved) {
        const cents = taken.get(row.id)!.get(line.id) ?? 0;
        if (cents === 0) continue;
        const onLine = {
          ...keptOf(row),
          lineId: line.id,
          workingOrderId: null,
          origin: "bill_share" as const,
          sharedFromBillName: names.get(fromBillId)!,
          sharedFromPercentBp: row.percentBp,
          position: position++,
        };
        if (row.action === "discount_amount") await moveShare(tx, row.id, cents, onLine);
        else {
          await insertPendingDiscount(tx, {
            ...onLine,
            action: "discount_amount",
            percentBp: null,
            amount: cents,
          });
        }
      }
    }
  }
}

/** Each bill's name as a refusal names it: its number and where it is. */
async function billNames(tx: Transaction, billIds: string[]): Promise<Map<string, string>> {
  const numbers = await tx
    .select({ id: workingOrders.id, orderNumber: workingOrders.orderNumber })
    .from(workingOrders)
    .where(inArray(workingOrders.id, billIds));
  const places = await readOrderPlaces(tx, billIds);
  return new Map(
    numbers.map(({ id, orderNumber }) => [id, refusalOrderName(orderNumber, places.get(id))]),
  );
}

/**
 * Gives `sourceId` back what Pay for items' move to `billId` took of its whole-bill amounts, as the
 * items go back, working out no share: each goes back into the row it was shared from, or onto
 * `sourceId` when that row is gone (the move took all of it, or it was removed since). A copied
 * percentage stays, for the abandoning of `billId` to delete
 * (`working_orders_abandoned_clears_bill_discounts`). Called by the move back once its lines have
 * crossed and before both bills are worked out again. An invoiced source is refused before this
 * runs (`tab.not_open`), so the share stays on `billId`.
 */
export async function giveSharesBack(
  tx: Transaction,
  billId: string,
  sourceId: string,
): Promise<void> {
  const held = (await readPendingDiscounts(tx, [billId])).filter(
    ({ lineId, setMenuId, action }) =>
      lineId === null && setMenuId === null && action === "discount_amount",
  );
  for (const row of held) {
    if (row.sharedFrom !== null) await moveShare(tx, row.id, row.amount!, row.sharedFrom);
    else await placeBillDiscount(tx, row.id, sourceId);
  }
}
