import {
  type Decimal,
  compareDecimal,
  decimal,
  multiplyDecimal,
  subtractDecimal,
  sumDecimals,
  type PendingDiscountView,
} from "@waitron/shared";
import type { BillBalance } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { billGross } from "./adjust-target.js";
import { moneyPlus, paidOnBill } from "./bill-payment.js";
import { heldLinesFree } from "./discounted-whole.js";
import { portionGroups } from "./portion-groups.js";

/** Identical whole portions share a row with a count. Other portions get their own row. */
export interface PickRow {
  /** Members in line order on this bill; one member for a line that stands alone. */
  members: readonly TabLine[];
  /** The first member's extras, which every member's match. */
  extras: readonly TabLine[];
  /** A row of several whole portions of a unit dish, which takes a count. False for a row of one: a
   * weighed or unbound line, which has a tick only, or a single portion. */
  counted: boolean;
  /** The money one member takes off the bill, its extras included, at the money scale. */
  each: string;
  /** The most members of this row that can be picked while the other rows' picks stay as they are:
   * never so many that the bill would hold less than {@link PickGroups.floor}'s `kept`. */
  limit: number;
  /** Why no (more) member of this row can be picked, or why it holds more picks than its limit;
   * null when one more can be, or when all are picked within the limit. `refunded`: `kept`
   * includes money given back. */
  blocked: { reason: "floor"; kept: string; refunded?: true } | { reason: "presented" } | null;
}

export type Picks = ReadonlySet<string>;

export function samePicks(a: Picks, b: Picks): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

export function sameBillPicks(
  a: ReadonlyMap<string, Picks>,
  b: ReadonlyMap<string, Picks>,
): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, picks]) => {
      const other = b.get(id);
      return other !== undefined && samePicks(picks, other);
    })
  );
}

const times = (each: Decimal, count: number) => multiplyDecimal(each, decimal(String(count)));

/** One group of {@link PickGroups}: what its row is drawn from whatever the picks. */
interface PickGroup {
  members: readonly TabLine[];
  extras: readonly TabLine[];
  each: Decimal;
}

/** A bill's dishes grouped into rows in Move dishes. The grouping does not depend on the picks, so
 * one grouping serves every drawing of the rows until what it is grouped from changes. */
export interface PickGroups {
  readonly groups: readonly PickGroup[];
  /** The bill's total, and `kept`: what the box counts as received or reserved, money given back
   * included (`refunded`), which is the least the bill may hold. `paid` is what a person is told was
   * paid. Null with no balance read. */
  readonly floor: { total: Decimal; kept: Decimal; paid: Decimal; refunded: boolean } | null;
}

function floorOf(balance: BillBalance): NonNullable<PickGroups["floor"]> {
  const refunded = balance.alreadyRefunded !== undefined;
  return {
    total: decimal(balance.total),
    kept: moneyPlus(balance.received, balance.reserved),
    // Less the tips, which no dish has to cover.
    paid: refunded
      ? subtractDecimal(paidOnBill(balance), decimal(balance.tips))
      : decimal(balance.received),
    refunded,
  };
}

export function pickGroups(
  lines: readonly TabLine[],
  keyOf: (dish: TabLine) => string | null,
  balance: BillBalance | null,
): PickGroups {
  const dishes = lines.filter((row) => (row.parentLineNo ?? null) === null);
  const extras = new Map<number, TabLine[]>();
  for (const row of lines) {
    const parent = row.parentLineNo ?? null;
    if (parent === null) continue;
    const siblings = extras.get(parent);
    if (siblings === undefined) extras.set(parent, [row]);
    else siblings.push(row);
  }
  const extrasOf = (members: readonly TabLine[]) => extras.get(members[0]!.lineNo) ?? [];
  const groups = portionGroups(dishes, keyOf, (row) => row.lineNo).map((members): PickGroup => ({
    members,
    extras: extrasOf(members),
    each: billGross([members[0]!, ...extrasOf(members)]),
  }));
  return {
    groups,
    floor: balance && floorOf(balance),
  };
}

const pickedOf = (members: readonly TabLine[], picks: Picks) =>
  members.filter((member) => picks.has(member.id)).length;

/** What the picks take off the bill. */
export function pickedTotal(bill: PickGroups, picks: Picks): Decimal {
  return sumDecimals(bill.groups.map((group) => times(group.each, pickedOf(group.members, picks))));
}

function rowOf(bill: PickGroups, group: PickGroup, picks: Picks, total: Decimal): PickRow {
  const { members, extras, each } = group;
  const picked = pickedOf(members, picks);
  const floor = bill.floor;
  let limit = members.length;
  if (floor !== null) {
    let left = subtractDecimal(floor.total, subtractDecimal(total, times(each, picked)));
    limit = 0;
    while (limit < members.length) {
      left = subtractDecimal(left, each);
      if (compareDecimal(left, floor.kept) < 0) break;
      limit++;
    }
  }
  let blocked: PickRow["blocked"] = null;
  if (floor !== null && (picked > limit || (picked < members.length && picked >= limit)))
    blocked = { reason: "floor", kept: floor.kept, ...(floor.refunded && { refunded: true }) };
  return { members, extras, counted: members.length > 1, each, limit, blocked };
}

/**
 * The rows drawn over a set of picks: a pick that would leave the bill's total below
 * {@link PickGroups.floor}'s `kept` is blocked `floor`. With no balance read, nothing is blocked.
 */
export function pickRows(bill: PickGroups, picks: Picks): PickRow[] {
  const total = pickedTotal(bill, picks);
  return bill.groups.map((group) => rowOf(bill, group, picks, total));
}

/** Whether a row of `bill` is free by {@link heldLinesFree}, worked out again only when `bill`,
 * `lines` or `discounts` is not the one the last call was given. */
export function freePickRows(): (
  bill: PickGroups,
  lines: readonly TabLine[],
  discounts: readonly PendingDiscountView[],
) => (row: PickRow) => boolean {
  let last: { inputs: unknown[]; freeOf: (row: PickRow) => boolean } | undefined;
  return (bill, lines, discounts) => {
    const inputs = [bill, lines, discounts];
    if (last?.inputs.every((input, at) => input === inputs[at])) return last.freeOf;
    const free = new Set(
      bill.groups
        .filter(({ members }) => heldLinesFree(members, lines, discounts))
        .map(({ members }) => members[0]!.id),
    );
    const freeOf = (row: PickRow) => free.has(row.members[0]!.id);
    last = { inputs, freeOf };
    return freeOf;
  };
}

export function pickedCount(row: PickRow, picks: Picks): number {
  return row.members.filter((member) => picks.has(member.id)).length;
}

/** The row's first `count` members picked and the rest dropped, never more than its limit. */
export function setCount(row: PickRow, count: number, picks: Picks): Picks {
  const next = new Set(picks);
  for (const member of row.members) next.delete(member.id);
  const take = Math.max(0, Math.min(count, row.limit));
  for (const member of row.members.slice(0, take)) next.add(member.id);
  return next;
}

/** None picked → every member the limit allows; any picked → none. */
export function toggleRow(row: PickRow, picks: Picks): Picks {
  return setCount(row, pickedCount(row, picks) > 0 ? 0 : row.members.length, picks);
}

/**
 * The picks after a re-read. `before` is the rows last drawn; `bill` is the re-read bill's groups.
 * Each row read before spreads its count over the rows now holding its members, the row holding
 * most of them first (on a tie, the one drawn first): each takes no more than the members of the
 * old row it holds, nor more than its limit with nothing picked less what it was already handed,
 * and the rest goes on to the next. Counts handed to one row add up. The rows then take their
 * counts in the order they are drawn, each its first members and never more than its limit over
 * the picks already placed: together they keep within the floor the rows' limits work out, and a
 * row left short could not take one more. An id in no row now is dropped, and its row's count
 * stays as far as the old row's members left can take it.
 */
export function tidyPicks(before: readonly PickRow[], bill: PickGroups, picks: Picks): Picks {
  const none: Picks = new Set();
  const alone = pickedTotal(bill, none);
  const counts = new Map<PickGroup, number>();
  for (const old of before) {
    let count = pickedCount(old, picks);
    if (count === 0) continue;
    const ids = new Set(old.members.map((member) => member.id));
    const homes = bill.groups
      .map((group) => ({ group, held: pickedOf(group.members, ids) }))
      .filter(({ held }) => held > 0)
      .sort((a, b) => b.held - a.held);
    for (const { group, held } of homes) {
      const handed = counts.get(group) ?? 0;
      const room = rowOf(bill, group, none, alone).limit - handed;
      const share = Math.min(count, held, room);
      if (share <= 0) continue;
      counts.set(group, handed + share);
      count -= share;
      if (count === 0) break;
    }
  }
  let next: Picks = new Set();
  for (const group of bill.groups) {
    const count = counts.get(group);
    if (count === undefined) continue;
    next = setCount(rowOf(bill, group, next, pickedTotal(bill, next)), count, next);
  }
  return next;
}

/** The picked dishes' line ids, in line order. */
export function pickedLineIds(rows: readonly PickRow[], picks: Picks): string[] {
  return rows
    .flatMap((row) => row.members.filter((member) => picks.has(member.id)))
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((member) => member.id);
}
