import { randomUUID } from "node:crypto";
import {
  byQuantity,
  deletePendingDiscounts,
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

// Only while `renamingByOrigin` runs on a transaction: each discount row a move made on it,
// and the row it stands for. Keyed by the transaction, as the rows are made deep inside the move.
const origins = new WeakMap<Transaction, Map<string, string>>();

/** Notes on `tx` that discount row `id` was made to stand for row `from`. */
export function noteDiscountOrigin(tx: Transaction, id: string, from: string): void {
  origins.get(tx)?.set(id, from);
}

/** Runs `run` on `tx`; what it throws goes through `named` first, told the row each discount row
 * made while it ran stands for, through every copy or share of one, on whichever bill it was made. */
export async function renamingByOrigin<T>(
  tx: Transaction,
  run: () => Promise<T>,
  named: (error: unknown, standsFor: (id: string) => string) => unknown,
): Promise<T> {
  const made = new Map<string, string>();
  origins.set(tx, made);
  const standsFor = (id: string): string => {
    const from = made.get(id);
    return from === undefined ? id : standsFor(from);
  };
  try {
    return await run();
  } catch (error) {
    throw named(error, standsFor);
  } finally {
    origins.delete(tx);
  }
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
  /** The row it was on before the move; null when it had lost its row. */
  setMenuLineId: string | null;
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
    setMenuLineId,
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
 * its dishes in, or on no row when there is none (spec 6.4, 6.7). A set menu carries one discount
 * of its own (spec 6.7): a row already holding one keeps it, and one arriving still on its own row
 * goes before the others, so of two set menus the grouping made one of, the one whose row it kept
 * keeps its discount. The others go on no row, as when their set menu breaks up.
 */
async function placeArriving(
  tx: Transaction,
  toBillId: string,
  arriving: readonly ArrivingSetMenu[],
  destination: readonly BillDiscountLine[],
  menuRows: ReadonlyMap<string, string>,
): Promise<void> {
  const arrivingIds = new Set(arriving.map(({ id }) => id));
  const holding = new Set(
    (await readPendingDiscounts(tx, [toBillId])).flatMap(({ id, lineId, setMenuLineId }) =>
      lineId === null && setMenuLineId !== null && !arrivingIds.has(id) ? [setMenuLineId] : [],
    ),
  );
  const rows = arriving.map((discount) => ({
    discount,
    rowId: rowHoldingEvery(destination, menuRows, discount.setMenuId, discount.dishIds),
  }));
  const onOwnRow = ({ discount, rowId }: (typeof rows)[number]) =>
    rowId !== null && rowId === discount.setMenuLineId ? 0 : 1;
  for (const { discount, rowId } of rows.sort((a, b) => onOwnRow(a) - onOwnRow(b))) {
    const free = rowId !== null && !holding.has(rowId) ? rowId : null;
    if (free !== null) holding.add(free);
    await placeSetMenuDiscount(tx, discount.id, toBillId, free);
  }
}

/** The row of set menu `setMenuId` that `lines` place every one of `dishIds` in, `menuRows` each
 * set-menu row's set menu; null when there is none. */
function rowHoldingEvery(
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
const charges = (lines: readonly BillDiscountLine[]) =>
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
function sharesIntoNewBill(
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
 * what they do not take. A copy of a percentage, and an amount made from one on a dish or set-menu
 * row, name the percentage first given ({@link percentageGiven}) while that row exists. A copy
 * arriving at a bill holding that percentage, or a copy of it, adds nothing, and such amounts on
 * the bill's dishes and set-menu rows are deleted. The moved dishes' part of a source's amount
 * that was split off an amount the destination holds goes back into that amount. First, each of
 * `arriving`, read before the destination's set menus were worked out again, goes on the row now
 * holding its dishes.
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
  const read = await readPendingDiscounts(tx, [toBillId, ...fromIds]);
  const held = read.filter(
    ({ billId, lineId, setMenuId }) => billId !== toBillId && lineId === null && setMenuId === null,
  );
  const percentagesHeld = new Set(
    read.flatMap((row) =>
      row.billId === toBillId && isWholeBill(row) && row.action === "discount_percent"
        ? [percentageGiven(row)]
        : [],
    ),
  );
  await deleteSharesOfHeldPercentages(
    tx,
    read.filter(({ billId }) => billId === toBillId),
    percentagesHeld,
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
              sharedFrom: percentageGiven(row),
            })
          : await moveShare(tx, row.id, cents, copy);
      noteDiscountOrigin(tx, id, row.id);
    }
    return;
  }
  let position = Math.max(0, ...onDestination.map(({ position }) => position)) + 1;
  const names = await billNames(tx, fromIds);
  const amountsHeld = new Set(
    onDestination.flatMap((row) =>
      isWholeBill(row) && row.action === "discount_amount" ? [row.id] : [],
    ),
  );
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
    const shares: PendingBillDiscount[] = [];
    for (const row of rows) {
      const amount =
        row.action === "discount_amount" ? byQuantity(row.amount!, [left, arrived])[1]! : null;
      if (amount === 0) continue;
      if (amount === null && percentagesHeld.has(percentageGiven(row))) continue;
      if (amount !== null && row.sharedFrom !== null && amountsHeld.has(row.sharedFrom)) {
        await moveShare(tx, row.id, amount, row.sharedFrom);
        continue;
      }
      shares.push({ ...row, target: { kind: "bill" }, amount });
    }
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
            sharedFrom: percentageGiven(row),
          });
        }
      }
    }
  }
}

const isWholeBill = ({ lineId, setMenuId }: PendingDiscount) =>
  lineId === null && setMenuId === null;

/** The percentage `row` was copied from, or made from, or `row` itself when it was given there. */
const percentageGiven = (row: PendingDiscount): string => row.sharedFrom ?? row.id;

/** What a part split off share `share` names as shared from: the percentage `share` was made
 * from, or `share` itself when it was made from an amount. */
export const sharedFromOf = (share: PendingDiscount): string =>
  share.sharedFromPercentBp !== null && share.sharedFrom !== null ? share.sharedFrom : share.id;

/** Deletes each amount of `onBill`, the rows on one bill, made on a dish or set-menu row from a
 * percentage of `percentagesHeld`, which that bill takes off it whole. */
async function deleteSharesOfHeldPercentages(
  tx: Transaction,
  onBill: readonly PendingDiscount[],
  percentagesHeld: ReadonlySet<string>,
): Promise<void> {
  if (percentagesHeld.size === 0) return;
  await deletePendingDiscounts(
    tx,
    onBill.flatMap(({ id, lineId, origin, sharedFrom, sharedFromPercentBp }) =>
      origin === "bill_share" &&
      sharedFromPercentBp !== null &&
      lineId !== null &&
      sharedFrom !== null &&
      percentagesHeld.has(sharedFrom)
        ? [id]
        : [],
    ),
  );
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
