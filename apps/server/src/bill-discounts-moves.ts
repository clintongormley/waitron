import { randomUUID } from "node:crypto";
import {
  byQuantity,
  insertPendingDiscount,
  moveShare,
  readPendingDiscounts,
  workOutBillDiscounts,
  type BillDiscountLine,
  type NewShare,
  type PendingBillDiscount,
  type PendingDiscount,
  type WorkedBill,
} from "@waitron/adjustments";
import { readOrderPlaces, workingOrders, type Transaction } from "@waitron/db";
import { inArray } from "drizzle-orm";
import { readBillDiscountLines, targetOf } from "./bill-discounts-read.js";
import { refusalOrderName } from "./current-order-label.js";

/**
 * How a move carries the whole-bill discounts of the bills it takes dishes from (spec 6.4):
 * `into_new` to a bill made for the move, `into_existing` to one that was already there, `undo`
 * (a declined card putting its items back) not at all. A move given none carries none either: a
 * caller passing `deferTarget` works out the destination's set menus after its last move into it,
 * then calls {@link shareMovedDiscounts} itself.
 */
export type DiscountMove = "into_new" | "into_existing" | "undo";

/** The lines a move took off one bill, extras included. */
export interface MovedLines {
  fromBillId: string;
  lineIds: readonly string[];
}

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

/** The columns a held row's copy or share keeps of it. */
function keptOf(row: PendingDiscount): NewShare {
  const { id, billId, action, percentBp, amount, sharedFrom, ...kept } = row;
  void [id, billId, action, percentBp, amount, sharedFrom];
  return { ...kept, givenTogether: randomUUID() };
}

/**
 * Carries the whole-bill discounts of the bills `moves` took lines off to `toBillId`, once both
 * bills' set menus are worked out again (spec 6.4). An amount's share is its part of what the
 * source and the moved lines charge, before discounts, the cent left over staying on the source.
 * Into a new bill holding only one source's lines, a percentage is copied (the source keeps it)
 * and an amount's share moves into a whole-bill share of it. Otherwise (an existing bill, or a new
 * one holding lines of several bills, D9) each moved line takes, as an amount of its own (D8),
 * what the discount, or the amount's share, takes off it once the moved lines' own discounts are
 * off; an amount's source keeps what the moved lines do not take.
 */
export async function shareMovedDiscounts(
  tx: Transaction,
  toBillId: string,
  into: "into_new" | "into_existing",
  moves: readonly MovedLines[],
): Promise<void> {
  const fromIds = [
    ...new Set(moves.filter(({ lineIds }) => lineIds.length > 0).map((m) => m.fromBillId)),
  ];
  const held = (await readPendingDiscounts(tx, fromIds)).filter(
    ({ lineId, setMenuId }) => lineId === null && setMenuId === null,
  );
  if (held.length === 0) return;
  const lines = await readBillDiscountLines(tx, [toBillId, ...fromIds]);
  const destination = lines.get(toBillId) ?? [];
  if (into === "into_new" && fromIds.length === 1) {
    const left = charges(lines.get(fromIds[0]!) ?? []);
    const arrived = charges(destination);
    for (const row of held) {
      const copy = { ...keptOf(row), workingOrderId: toBillId };
      if (row.action === "discount_percent") {
        await insertPendingDiscount(tx, { ...copy, action: row.action, percentBp: row.percentBp });
        continue;
      }
      const cents = arrived === 0 ? 0 : byQuantity(row.amount!, [left, arrived])[1]!;
      if (cents > 0) await moveShare(tx, row.id, cents, copy);
    }
    return;
  }
  const onDestination = await readPendingDiscounts(tx, [toBillId]);
  let position = Math.max(0, ...onDestination.map(({ position }) => position)) + 1;
  const names = await billNames(tx, fromIds);
  for (const fromBillId of fromIds) {
    const rows = held.filter(({ billId }) => billId === fromBillId);
    if (rows.length === 0) continue;
    const movedIds = new Set(
      moves.filter((move) => move.fromBillId === fromBillId).flatMap(({ lineIds }) => lineIds),
    );
    const moved = destination.filter(({ id }) => movedIds.has(id));
    const arrived = charges(moved);
    if (arrived === 0) continue;
    const left = charges(lines.get(fromBillId) ?? []);
    const own: PendingBillDiscount[] = onDestination
      .filter(({ lineId }) => lineId !== null && movedIds.has(lineId))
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
