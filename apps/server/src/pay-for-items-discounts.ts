import {
  readPendingDiscounts,
  workOutBillDiscounts,
  type Ending,
  type PendingBillDiscount,
  type PendingDiscount,
} from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import { readBillDiscountLines, targetOf } from "./bill-discounts-read.js";
import { sharesIntoNewBill } from "./bill-discounts-moves.js";
import {
  linesLeftBehind,
  linesOnOwnBill,
  type AdjustedLine,
  type TakenRows,
} from "./set-menu-regroup.js";

/** What a bill of `lines` holding `discounts` comes to, in cents. */
function owed(lines: readonly AdjustedLine[], discounts: readonly PendingBillDiscount[]): number {
  const charged = lines.reduce((sum, { lineTotal }) => sum + lineTotal, 0);
  return discounts.length === 0 ? charged : charged - workOutBillDiscounts(lines, discounts).takes;
}

/** `row` on `lines`' bill: on the row of its set menu holding every one of `dishIds`, or on no
 * row when there is none. */
function onSetMenuRow(
  row: PendingDiscount,
  lines: readonly AdjustedLine[],
  dishIds: readonly string[],
): PendingBillDiscount {
  const rowOf = new Map(lines.map(({ id, setMenuLineId }) => [id, setMenuLineId]));
  const rowId = dishIds.length === 0 ? null : (rowOf.get(dishIds[0]!) ?? null);
  const holds =
    rowId !== null &&
    lines.some(({ id, setMenuId }) => id === rowId && setMenuId === row.setMenuId) &&
    dishIds.every((id) => rowOf.get(id) === rowId);
  return { ...row, target: { kind: "set_menu", lineId: holds ? rowId : null } };
}

/**
 * What the new bill Pay for items would make of `taken`, and what `billId` would keep, would each
 * come to in cents after the discounts the move would leave on it, writing nothing: a dish's or
 * an extra's goes with its line, a set menu's with its row's dishes, and each whole-bill discount
 * is shared as `shareMovedDiscounts` shares it into a new bill ({@link sharesIntoNewBill}).
 */
export async function owedAfterPayingFor(
  tx: Transaction,
  billId: string,
  taken: TakenRows,
  ending?: Ending,
): Promise<{ own: number; left: number }> {
  const own = await linesOnOwnBill(tx, billId, taken, ending);
  const left = await linesLeftBehind(tx, billId, taken, ending);
  const held = await readPendingDiscounts(tx, [billId]);
  if (held.length === 0) return { own: owed(own, []), left: owed(left, []) };
  const leaves = (lineId: string) => taken.ids.has(lineId) && !taken.resized.has(lineId);
  const dishesOf = new Map<string, string[]>();
  for (const { id, setMenuLineId } of (await readBillDiscountLines(tx, [billId])).get(billId)!) {
    if (setMenuLineId !== null)
      dishesOf.set(setMenuLineId, [...(dishesOf.get(setMenuLineId) ?? []), id]);
  }
  const onOwn: PendingBillDiscount[] = [];
  const onLeft: PendingBillDiscount[] = [];
  const wholeBill: PendingDiscount[] = [];
  for (const row of held) {
    if (row.lineId !== null) {
      (leaves(row.lineId) ? onOwn : onLeft).push({ ...row, target: targetOf(row) });
    } else if (row.setMenuId === null) wholeBill.push(row);
    else {
      const rowId = row.setMenuLineId;
      const arrives = rowId !== null && leaves(rowId);
      const dishIds = rowId === null ? [] : (dishesOf.get(rowId) ?? []);
      if (arrives) onOwn.push(onSetMenuRow(row, own, dishIds));
      else onLeft.push(onSetMenuRow(row, left, dishIds));
    }
  }
  const shares = sharesIntoNewBill(wholeBill, left, own, onOwn);
  const moved = new Map(shares.map(({ row, cents }) => [row.id, cents]));
  for (const row of wholeBill) {
    const cents = moved.get(row.id) ?? 0;
    const amount = row.amount === null || cents === null ? row.amount : row.amount - cents;
    if (amount !== 0) onLeft.push({ ...row, target: { kind: "bill" }, amount });
  }
  return {
    own: owed(own, [
      ...onOwn,
      ...shares.map(({ row, cents }) => ({ ...row, amount: cents ?? row.amount })),
    ]),
    left: owed(left, onLeft),
  };
}
