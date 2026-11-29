import {
  sharesOverParts,
  type BillDiscountLine,
  type Ending,
  type PendingDiscount,
} from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import {
  gatherHeldBills,
  targetOf,
  workOutHeldBill,
  type BillDiscounts,
  type HeldBill,
} from "./bill-discounts-read.js";
import { charges, rowHoldingEvery, sharesIntoNewBill } from "./bill-discounts-moves.js";
import {
  chargedLeftBehind,
  chargedOnOwnBill,
  homesOfShares,
  linesLeftBehind,
  linesOnOwnBill,
  numberParts,
  readBillForMove,
  type MovedBill,
  type TakenRows,
} from "./set-menu-regroup.js";

/** A bill as Pay for items' move would leave it: what it would come to, in cents, and its held
 * discounts as the payment's checks read them. */
export interface BillAfterMove {
  cents: number;
  discounts: BillDiscounts;
}

const HOLDS_NONE: BillDiscounts = { bill: undefined, worked: { discounts: [], takes: 0 } };

/** `moved` holding `rows`, as the bill would store them, moved from bill `stored`. */
function holding(
  moved: MovedBill,
  rows: readonly PendingDiscount[],
  stored: HeldBill,
  heldAs: ReadonlyMap<string, string>,
): BillAfterMove {
  if (rows.length === 0) return { cents: charges(moved.lines), discounts: HOLDS_NONE };
  const bill: HeldBill = {
    input: {
      lines: moved.lines,
      discounts: rows.map((row) => ({
        id: row.id,
        target: targetOf(row),
        action: row.action,
        percentBp: row.percentBp,
        amount: row.amount,
        origin: row.origin,
        position: row.position,
      })),
    },
    held: new Map(rows.map((row) => [row.id, row])),
    names: new Map([...stored.names, ...moved.added]),
    movedFrom: { stored, heldAs },
  };
  const worked = workOutHeldBill(bill);
  return { cents: charges(moved.lines) - worked.takes, discounts: { bill, worked } };
}

/**
 * What each discount held on a line `taken` cuts a part off keeps on the line (`stays`) and copies
 * to the part (`moves`), as the split shares it ({@link sharesOverParts}): null for a percentage or
 * Free, 0 for none. `stored` is the bill's every line.
 */
function partShares(
  stored: readonly BillDiscountLine[],
  rows: readonly PendingDiscount[],
  taken: TakenRows,
): Map<string, { stays: number | null; moves: number | null }> {
  const onParts = rows.filter(({ lineId }) => lineId !== null && taken.resized.has(lineId));
  if (onParts.length === 0) return new Map();
  const numbers = numberParts(stored, taken);
  const partOf = (id: string) => `${id}:part`;
  const lines: BillDiscountLine[] = [];
  const partsOf = new Map<string, string[]>();
  for (const line of stored) {
    const part = taken.resized.get(line.id);
    if (part === undefined) continue;
    const { parentLineId } = line;
    const split = { setMenuLineId: null, portion: null };
    lines.push({
      ...line,
      ...split,
      quantity: line.quantity - part.quantity,
      lineTotal: line.lineTotal - part.lineTotal,
    });
    lines.push({
      ...line,
      ...split,
      ...part,
      id: partOf(line.id),
      lineNo: numbers.get(line.id)!,
      parentLineId: parentLineId === null ? null : partOf(parentLineId),
    });
    partsOf.set(line.id, [partOf(line.id)]);
  }
  // Every extra of a part-chosen dish is split with it (`splitExtras`), so no discount is on these
  // lines but on a split one.
  const shares = sharesOverParts(lines, partsOf, onParts, []);
  return new Map(
    onParts.map(({ id, lineId }) => {
      const on = shares.get(id)!;
      return [
        id,
        {
          stays: on.find((share) => share.lineId === lineId)!.amount,
          moves: on.find((share) => share.lineId === partOf(lineId!))!.amount,
        },
      ];
    }),
  );
}

/** `rows` once the grouping of `moved` had moved each share of a bill on a line it deletes or puts
 * in a set menu ({@link homesOfShares}): the home taking most keeps the share, each other home a
 * share of its own; `heldAs` records each part as standing for the share as stored. */
function rehomed(
  rows: readonly PendingDiscount[],
  moved: MovedBill,
  heldAs: Map<string, string>,
): PendingDiscount[] {
  const homes = new Map(
    homesOfShares(rows, moved.lines, moved.regrouped).map(({ share, homes }) => [share.id, homes]),
  );
  if (homes.size === 0) return [...rows];
  return rows.flatMap((row) => {
    const placed = homes.get(row.id);
    if (placed === undefined) return [row];
    const [[keeper, cents], ...rest] = placed;
    heldAs.set(row.id, row.id);
    return [
      { ...row, lineId: keeper!, amount: cents! },
      ...rest.map(([lineId, amount]) => {
        const id = `${row.id}:${lineId}`;
        heldAs.set(id, row.id);
        return { ...asShare(row, id), lineId, amount };
      }),
    ];
  });
}

/** `row` copied as a move copies a held row into a row of its own (`keptOf`). */
function asShare(row: PendingDiscount, id: string): PendingDiscount {
  return { ...row, id, givenTogether: id, sharedFrom: row.id };
}

/**
 * The new bill Pay for items would make of `taken` from `billId`, and, worked out only when
 * asked, the bill `billId` would be left as, each holding the discounts the move would leave on
 * it, writing nothing. A dish's or an extra's discount goes with its line, and with a part cut off
 * it as the split copies it ({@link partShares}); a share of a bill on a line the grouping deletes
 * or puts in a set menu moves as the grouping moves it ({@link homesOfShares}); a set menu's own
 * discount whose row moves goes on the row of the new bill holding every one of its dishes, and
 * one whose row stays stays on it; and each whole-bill discount is shared as
 * `shareMovedDiscounts` shares it into a new bill ({@link sharesIntoNewBill}). What the move
 * copies or shares onto the new bill keeps the id of the held row it comes from, so a refusal
 * names `billId`'s own discounts; on either bill, a share the grouping splits between homes is
 * named by the row it was (`heldAs`).
 */
export async function owedAfterPayingFor(
  tx: Transaction,
  billId: string,
  taken: TakenRows,
  ending?: Ending,
): Promise<{ own: BillAfterMove; left: () => BillAfterMove }> {
  const held = (await gatherHeldBills(tx, [billId])).get(billId);
  const reading = await readBillForMove(tx, billId, ending);
  let left: BillAfterMove | undefined;
  if (held === undefined) {
    return {
      own: { cents: chargedOnOwnBill(reading, taken), discounts: HOLDS_NONE },
      left: () => (left ??= { cents: chargedLeftBehind(reading, taken), discounts: HOLDS_NONE }),
    };
  }
  const stored = new Map(held.input.lines.map((line) => [line.id, line]));
  const rows = [...held.held.values()];
  const own = linesOnOwnBill(reading, stored, taken);
  const heldAs = new Map<string, string>();
  let leftLines: MovedBill | undefined;
  const leftBill = () => (leftLines ??= linesLeftBehind(reading, stored, taken));

  const parts = partShares(held.input.lines, rows, taken);
  const ownLines: PendingDiscount[] = [];
  const stays: PendingDiscount[] = [];
  const arriving: PendingDiscount[] = [];
  const wholeBill: PendingDiscount[] = [];
  for (const row of rows) {
    if (row.lineId !== null) {
      const split = parts.get(row.id);
      if (split === undefined) (taken.ids.has(row.lineId) ? ownLines : stays).push(row);
      else {
        if (split.moves !== 0) ownLines.push({ ...row, amount: split.moves });
        if (split.stays !== 0) stays.push({ ...row, amount: split.stays });
      }
    } else if (row.setMenuId === null) wholeBill.push(row);
    else if (row.setMenuLineId !== null && taken.ids.has(row.setMenuLineId)) arriving.push(row);
    else stays.push(row);
  }

  const menuRows = new Map(
    own.lines.flatMap(({ id, setMenuOfRow }): [string, string][] =>
      setMenuOfRow === null ? [] : [[id, setMenuOfRow]],
    ),
  );
  const onOwn = [
    ...rehomed(ownLines, own, heldAs),
    ...arriving.map((row) => {
      const dishIds = reading.lines.flatMap(({ id, setMenuRole, setMenuLineId }) =>
        setMenuRole === "dish" && setMenuLineId === row.setMenuLineId && taken.ids.has(id)
          ? [id]
          : [],
      );
      return {
        ...row,
        setMenuLineId: rowHoldingEvery(own.lines, menuRows, row.setMenuId!, dishIds),
      };
    }),
  ];
  const shares = sharesIntoNewBill(
    wholeBill,
    wholeBill.some(({ action }) => action === "discount_amount") ? leftBill().lines : [],
    own.lines,
    onOwn.map((row) => ({ ...row, target: targetOf(row) })),
  );
  const moved = new Map(shares.map(({ row, cents }) => [row.id, cents]));
  const copies = shares.map(({ row, cents }) => ({
    ...asShare(row, row.id),
    ...(cents === null ? { sharedFrom: null } : { action: "discount_amount" as const }),
    amount: cents ?? row.amount,
  }));
  return {
    own: holding(own, [...onOwn, ...copies], held, heldAs),
    left: () => {
      if (left !== undefined) return left;
      const lines = leftBill();
      const kept = wholeBill.flatMap((row) => {
        const cents = moved.get(row.id) ?? null;
        const amount = cents === null ? row.amount : row.amount! - cents;
        return amount === 0 ? [] : [{ ...row, amount }];
      });
      return (left = holding(lines, [...rehomed(stays, lines, heldAs), ...kept], held, heldAs));
    },
  };
}
