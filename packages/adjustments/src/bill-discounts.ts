import {
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  decimalToThousandths,
  divideDecimal,
  MONEY_SCALE,
  multiplyDecimal,
  sumDecimals,
  subtractDecimal,
  thousandthsToDecimal,
  type Decimal,
  type PendingDiscountView,
} from "@waitron/shared";
import { groupFiledRows } from "./filed-rows.js";
import { FiledTally, type TalliedDish } from "./filed-tally.js";
import {
  percentReduction,
  spreadBillDiscount,
  type PricedRow,
  type SpreadLine,
  type SpreadResult,
} from "./spread.js";

const ZERO = decimal("0");

/** A row a discount prices: quantities in thousandths, money in cents. */
export interface SpreadRow {
  id: string;
  lineNo: number;
  parentLineId: string | null;
  quantity: number;
  priceQuantity: number;
  unit: number;
  unitPrecision: number | null;
}

/** `quantity` of `row` at `unitCents` a `priceQuantity`, rounded to the cent half up. */
export function lineGross(
  row: Pick<SpreadRow, "unit" | "priceQuantity">,
  quantity: number,
  unitCents = row.unit,
): Decimal {
  return divideDecimal(
    multiplyDecimal(centsToDecimal(unitCents), thousandthsToDecimal(quantity)),
    thousandthsToDecimal(row.priceQuantity),
    MONEY_SCALE,
  );
}

const weighed = (row: Pick<SpreadRow, "unitPrecision">) => (row.unitPrecision ?? 0) > 0;

/**
 * The dishes a set-menu row's comp or discount covers with it (set-menus design of 24 November,
 * section 6; A1515-3 plan D49): those placed in it that are charged, which is what their
 * supplements are; their paid extras are not covered.
 */
export function coveredBySetMenu<R extends { setMenuLineId: string | null; unit: number }>(
  menuId: string,
  rows: readonly R[],
): R[] {
  return rows.filter(({ setMenuLineId, unit }) => setMenuLineId === menuId && unit > 0);
}

/** `quantity` of `row`, a discount takes off: `exact` as {@link SpreadLine} takes it, and
 * `exactWhenShort` as {@link spreadReaching} takes it. */
export interface SpreadSubject<R extends SpreadRow = SpreadRow> {
  row: R;
  quantity: number;
  exact: boolean;
  exactWhenShort: boolean;
}

type Exactness = Pick<SpreadSubject, "exact" | "exactWhenShort">;

/**
 * Whether a row standing for `lines` takes its share exactly: only when each line is one unmeasured
 * unit, so each takes one of the row's prices whole and no line is split. A dish's row then does;
 * an extra's row only when the exact rows alone miss the discount.
 */
export function portionExactness(
  lines: readonly { row: Pick<SpreadRow, "unitPrecision" | "parentLineId">; quantity: number }[],
): Exactness {
  const oneUnitEach = lines.every(
    ({ row, quantity }) => (row.unitPrecision ?? 0) === 0 && quantity === 1000,
  );
  const dish = lines[0]!.row.parentLineId === null;
  return { exact: oneUnitEach && dish, exactWhenShort: oneUnitEach && !dish };
}

/** `lines` as a discount's subjects: each exact when `exactAnyway` holds for its row, and
 * otherwise as `exactness` reads it. */
export function withExactness<L extends { row: SpreadRow; quantity: number }>(
  lines: readonly L[],
  exactAnyway: (row: L["row"]) => boolean,
  exactness: (line: L) => Exactness = (line) => portionExactness([line]),
): (L & Exactness)[] {
  return lines.map((line) => {
    const each = exactness(line);
    return {
      ...line,
      exact: exactAnyway(line.row) || each.exact,
      exactWhenShort: each.exactWhenShort,
    };
  });
}

/** Whether a discount on one target takes `target` to the exact cent whatever it costs: a dish,
 * not weighed, priced on its own. */
export function takesAlone(
  family: readonly unknown[],
  target: Pick<SpreadRow, "parentLineId" | "unitPrecision">,
): boolean {
  return family.length === 1 && target.parentLineId === null && !weighed(target);
}

/** Which of `rows` a whole-bill discount takes to the exact cent whatever they cost: dishes, not
 * weighed, with no extras. */
export function exactOnWholeBill(
  rows: readonly Pick<SpreadRow, "parentLineId">[],
): (row: Pick<SpreadRow, "id" | "parentLineId" | "unitPrecision">) => boolean {
  const families = new Set(rows.flatMap(({ parentLineId }) => parentLineId ?? []));
  return (row) => row.parentLineId === null && !families.has(row.id) && !weighed(row);
}

type ShortSpreadLine = SpreadLine & { exactWhenShort: boolean };

/** {@link spreadBillDiscount} of `lines`; when it misses `discount`, spread again with the
 * `exactWhenShort` lines exact too. */
function spreadReaching(
  lines: readonly ShortSpreadLine[],
  discount: Decimal,
): Map<string, SpreadResult> {
  const first = spreadBillDiscount(lines, discount);
  const taken = sumDecimals([...first.values()].map(({ reduction }) => reduction));
  if (compareDecimal(taken, discount) === 0 || !lines.some((line) => line.exactWhenShort)) {
    return first;
  }
  return spreadBillDiscount(
    lines.map((line) => ({ ...line, exact: line.exact || line.exactWhenShort })),
    discount,
  );
}

/** The line {@link spreadReaching} spreads over for `subject`. */
function spreadLineOf({ row, quantity, exact, exactWhenShort }: SpreadSubject): ShortSpreadLine {
  return {
    lineId: row.id,
    addedOrder: row.lineNo,
    gross: lineGross(row, quantity),
    quantity: thousandthsToDecimal(quantity),
    priceQuantity: thousandthsToDecimal(row.priceQuantity),
    grossUnit: centsToDecimal(row.unit),
    exact,
    exactWhenShort,
  };
}

/** Bound portions spread as the one row they are filed as: at the first member's price and line
 * number, `members` in filing order; kept at one price when `held`. */
function filedRowLine(members: readonly SpreadSubject[], held: boolean): ShortSpreadLine {
  const { row, exact } = members[0]!;
  const each = portionExactness(members);
  return spreadLineOf({
    row,
    quantity: members.reduce((sum, member) => sum + member.quantity, 0),
    exact: !held && (exact || each.exact),
    exactWhenShort: !held && each.exactWhenShort,
  });
}

/** A member of a priced row, with what it is left at and what that takes off it. */
export type PricedShare<M> = M & { rows: PricedRow[]; reduction: Decimal };

/** `discount` spread over `subjects`, each as a line of its own. */
export function spreadSubjects<S extends SpreadSubject>(
  subjects: readonly S[],
  discount: Decimal,
): PricedShare<S>[] {
  const results = spreadReaching(subjects.map(spreadLineOf), discount);
  return subjects.map((subject) => {
    const { rows, reduction } = results.get(subject.row.id)!;
    return { ...subject, rows, reduction };
  });
}

type Measured = { row: Pick<SpreadRow, "unit" | "priceQuantity">; quantity: number };

/** One line's priced rows handed to the lines standing for it, in the order given, each taking
 * its own quantity from the rows that are left, the higher price first. */
export function handOutRows<M extends Measured>(
  members: readonly M[],
  priced: readonly PricedRow[],
): PricedShare<M>[] {
  const pieces = priced.map((piece) => ({ ...piece, left: decimalToThousandths(piece.quantity) }));
  return members.map((member) => {
    const { row, quantity } = member;
    const rows: PricedRow[] = [];
    const cuts: Decimal[] = [];
    for (let need = quantity; need > 0;) {
      const piece = pieces.find((candidate) => candidate.left > 0)!;
      const take = Math.min(need, piece.left);
      piece.left -= take;
      need -= take;
      rows.push({ quantity: thousandthsToDecimal(take), unitGross: piece.unitGross });
      cuts.push(
        subtractDecimal(
          lineGross(row, take),
          lineGross(row, take, decimalToCents(piece.unitGross)),
        ),
      );
    }
    return { ...member, rows, reduction: sumDecimals(cuts) };
  });
}

/**
 * `discount` spread over the rows a bill files, `groups` each listing the members one filed row
 * stands for in filing order: each group spread as that one row, a `held` one left at one price,
 * then its priced `rows` handed to its members in `ordinal` order.
 */
export function spreadOverFiledGroups<M extends SpreadSubject>(
  groups: readonly (readonly M[])[],
  discount: Decimal,
  ordinal: (member: M) => number,
  held: (members: readonly M[]) => boolean = () => false,
): { rows: PricedRow[]; shares: PricedShare<M>[] }[] {
  const results = spreadReaching(
    groups.map((members) => filedRowLine(members, held(members))),
    discount,
  );
  return groups.map((members) => {
    const { rows } = results.get(members[0]!.row.id)!;
    return {
      rows,
      shares: handOutRows(
        [...members].sort((a, b) => ordinal(a) - ordinal(b)),
        rows,
      ),
    };
  });
}

/** A comp's rows: each one not already free is priced at exactly zero, never at a price whose
 * total merely rounds to nothing. */
export function zeroedRows<M extends Measured>(subjects: readonly M[]): PricedShare<M>[] {
  return subjects
    .filter(({ row }) => row.unit !== 0)
    .map((member) => ({
      ...member,
      rows: [{ quantity: thousandthsToDecimal(member.quantity), unitGross: ZERO }],
      reduction: lineGross(member.row, member.quantity),
    }));
}

/**
 * A line of an open bill, as stored. `portion` is set on a bound portion and on each extra of one.
 * The caller's contract: `group` names everything filing compares except the price and the
 * quantity, taking the list price as a discount would stamp it (the price, where there is none):
 * for a dish, its cohort and its other filed fields, not its extras, which are compared here; for
 * an extra, its own filed fields. The portions sharing one were priced alike before any discount,
 * as a cohort's are. So it never changes with a discount: the prices are compared here, as each
 * discount leaves them.
 * An extra's `ordinal` is not read.
 */
export interface BillDiscountLine extends SpreadRow {
  setMenuLineId: string | null;
  lineTotal: number;
  portion: { group: string; ordinal: number } | null;
}

/** A dish or an extra (`line`), a set-menu row, null once the grouping deleted it, or the bill. */
export type BillDiscountTarget = PendingDiscountView["target"];

/** A discount given on an open bill, not yet written into its lines: `amount` in cents. */
export interface PendingBillDiscount {
  id: string;
  target: BillDiscountTarget;
  action: PendingDiscountView["action"];
  percentBp: number | null;
  amount: number | null;
  origin: PendingDiscountView["origin"];
  position: number;
}

/** A row of a line after a discount; a part split off it is numbered after the bill's last line. */
export interface BillDiscountRow {
  id: string;
  lineNo: number;
  quantity: number;
  unit: number;
  total: number;
}

/**
 * What one discount takes off the bill's invoice total, in cents, and every row of each line whose
 * price it moved, each row's `total` its own price times its quantity as the line would store it.
 * The invoice prices bound portions' filed row once, so on a bill holding them `takes` can differ
 * from what the lines' own totals lose. `takes` is never negative: on such a bill a discount whose
 * rows would raise the invoice's total, or lower lines' totals and leave the invoice's as it is,
 * moves no line. `cut_down`: an amount larger than what its target costs, which takes the target
 * to zero (the server's `workOutHeldBill` also marks a fixed amount whose rows together take less
 * than they were given, by `spreadTakes` and by `takes`); `set_menu_gone`: its set-menu row is gone, so it takes nothing.
 * `spreadTakes`, on a fixed amount whose `takes` the filed rows made differ from it: what its
 * shares take off the prices they are spread over (the filed rows' for a whole-bill amount, its
 * lines' otherwise), whether or not they are written; where the invoice would lose nothing or
 * rise, no line moves.
 */
export interface WorkedBillDiscount {
  id: string;
  holds: PendingDiscountView["holds"];
  takes: number;
  spreadTakes?: number;
  lines: { lineId: string; rows: BillDiscountRow[] }[];
}

export interface WorkedBill {
  discounts: WorkedBillDiscount[];
  takes: number;
}

interface Part extends SpreadRow {
  lineId: string;
  setMenuLineId: string | null;
  portion: BillDiscountLine["portion"];
}

type Subject = SpreadSubject<Part>;

function refuseValue(discount: PendingBillDiscount): void {
  const { action, percentBp, amount, target } = discount;
  const wrong =
    (action === "discount_percent" && percentBp === null) ||
    (action === "discount_amount" &&
      (amount === null || !Number.isSafeInteger(amount) || amount <= 0)) ||
    (action === "comp" && target.kind === "bill");
  if (wrong) throw new RangeError(`discount ${discount.id}'s value does not fit its action`);
}

/** Spec 7.2's order, with a share of a bill (plan D8) after the set menus, where the move worked it
 * out: extras, then dishes, then set menus, then shares of a bill, then the bill. */
function stepOf(discount: PendingBillDiscount, lineOf: (id: string) => BillDiscountLine): number {
  const { target } = discount;
  if (target.kind === "bill") return 5;
  if (discount.origin === "bill_share") return 4;
  if (target.kind === "set_menu") return 3;
  return lineOf(target.lineId).parentLineId !== null ? 1 : 2;
}

const targetKey = (target: BillDiscountTarget) =>
  target.kind === "bill" ? "bill" : `${target.kind}:${target.lineId}`;

/** `amount` shared over `quantities` by quantity, the cents left over one each from the first
 * (plan D10's copy on a split, unlike `shareByWeight`). */
export function byQuantity(amount: number, quantities: readonly number[]): number[] {
  const whole = quantities.reduce((sum, quantity) => sum + quantity, 0);
  const shares = quantities.map((quantity) => Math.floor((amount * quantity) / whole));
  let left = amount - shares.reduce((sum, share) => sum + share, 0);
  for (let index = 0; left > 0; index += 1, left -= 1) shares[index]! += 1;
  return shares;
}

/** {@link byQuantity}, no share above its part's cost: what a part cannot take is shared again
 * over the parts that still can. `amount` must not exceed the costs' sum. */
export function byQuantityWithin(
  amount: number,
  quantities: readonly number[],
  costs: readonly number[],
): number[] {
  const shares = costs.map(() => 0);
  for (let left = amount; left > 0;) {
    const open = costs.flatMap((cost, index) => (shares[index]! < cost ? [index] : []));
    const offered = byQuantity(
      left,
      open.map((index) => quantities[index]!),
    );
    left = 0;
    open.forEach((index, at) => {
      const taken = Math.min(offered[at]!, costs[index]! - shares[index]!);
      shares[index]! += taken;
      left += offered[at]! - taken;
    });
  }
  return shares;
}

type Member = { row: Part; quantity: number };

/** A cluster of at most this many parts is re-costed whole, cheaper than building its tally. A
 * cluster's parts only grow, so one with a tally never comes back under it. */
const UNTALLIED_PARTS = 4;

const priced = ({ row }: Member) => [row.unit, row.priceQuantity, row.unitPrecision];

/** What a filed row of `quantity` at `row`'s price costs. */
const rowCost = (row: Measured["row"], quantity: number) =>
  decimalToCents(lineGross(row, quantity));

/** What the bill files a dish and an extra under. A portion group stands for everything but the
 * price and the quantity, with the list price a discount would stamp (see {@link BillDiscountLine}),
 * so the price is compared beside it. */
const FILED = {
  dishKey: (dish: Member) =>
    dish.row.portion === null ? null : JSON.stringify([dish.row.portion.group, ...priced(dish)]),
  extraKey: (extra: Member) =>
    JSON.stringify([
      extra.row.portion?.group ?? `line:${extra.row.id}`,
      ...priced(extra),
      extra.quantity,
    ]),
  cost: rowCost,
};

/** The rows a bill files `members` as, each listing the members it stands for in filing order, by
 * the invoice's rule ({@link groupFiledRows}). */
function filedRows<M extends Member>(members: readonly M[]): M[][] {
  const extrasOf = new Map<string, M[]>();
  const dishes: M[] = [];
  for (const member of members) {
    const { parentLineId } = member.row;
    if (parentLineId === null) {
      dishes.push(member);
      continue;
    }
    const extras = extrasOf.get(parentLineId);
    if (extras === undefined) extrasOf.set(parentLineId, [member]);
    else extras.push(member);
  }
  return groupFiledRows(dishes, {
    extrasOf: ({ row }) => (row.id === row.lineId ? extrasOf.get(row.id) : undefined) ?? [],
    ...FILED,
  }).flatMap((row) => [row.dishes, ...row.extras]);
}

/** What a filed row of `members` costs: their quantities at the first one's price. */
function filedCost(members: readonly Measured[]): number {
  const quantity = members.reduce((sum, member) => sum + member.quantity, 0);
  return rowCost(members[0]!.row, quantity);
}

/** What `rows` of `row`'s line cost, each at its own price. */
function pricedCost(row: Part, rows: readonly PricedRow[]): number {
  return rows.reduce(
    (sum, { quantity, unitGross }) =>
      sum +
      decimalToCents(lineGross(row, decimalToThousandths(quantity), decimalToCents(unitGross))),
    0,
  );
}

/** What the bill files `members` for. */
function filedTotal(members: readonly Member[]): number {
  return filedRows(members).reduce((sum, row) => sum + filedCost(row), 0);
}

/** Each part with `shares` written into it: its first row under its own id, then its further rows. */
function piecesWith(shares: readonly PricedShare<Subject>[]): (part: Part) => Member[] {
  const rowsOf = new Map(shares.map(({ row, rows }) => [row, rows]));
  const at = (part: Part, { quantity, unitGross }: PricedRow, id: string): Member => {
    const row = {
      ...part,
      id,
      quantity: decimalToThousandths(quantity),
      unit: decimalToCents(unitGross),
    };
    return { row, quantity: row.quantity };
  };
  return (part) => {
    const rows = rowsOf.get(part) ?? [];
    if (rows.length === 0) return [{ row: part, quantity: part.quantity }];
    return rows.map((row, index) =>
      at(part, row, index === 0 ? part.id : `${part.id}~${index - 1}`),
    );
  };
}

/** `parts` with `shares` written into them, each share's further rows as parts after them all. */
function written(parts: readonly Part[], shares: readonly PricedShare<Subject>[]): Member[] {
  const piecesOf = piecesWith(shares);
  const splits: Member[] = [];
  const members = parts.map((part) => {
    const [first, ...rest] = piecesOf(part);
    splits.push(...rest);
    return first!;
  });
  return [...members, ...splits];
}

/** A piece of a discount's target, what it costs, and how a share of the discount spreads over
 * it, with what that takes off the piece's own prices. */
interface Piece {
  cost: number;
  spread: (cents: number) => { shares: PricedShare<Subject>[]; took: number };
}

const ordinal = ({ row }: Subject) => (row.parentLineId === null ? row.portion!.ordinal : 0);

/** `subjects` as one piece, each a line of its own. */
function linePiece(subjects: readonly Subject[]): Piece {
  return {
    cost: subjects.reduce(
      (sum, { row, quantity }) => sum + decimalToCents(lineGross(row, quantity)),
      0,
    ),
    spread: (cents) => {
      const shares = spreadSubjects(subjects, centsToDecimal(cents));
      const took = shares.reduce((sum, { reduction }) => sum + decimalToCents(reduction), 0);
      return { shares, took };
    },
  };
}

/**
 * `subjects`, every part of the bill, as the rows the bill files, each spread as one row and handed
 * to its members by ordinal. Bound portions left at two prices file apart, and so do their extras,
 * each rounded on its own; where the bill would file other than the spread's rows, every bound row
 * the spread split is held at one price and the discount spread again, until they agree or no bound
 * row is left split.
 */
function filedPiece(subjects: readonly Subject[]): Piece {
  const groups = filedRows(subjects);
  const parts = subjects.map(({ row }) => row);
  const cost = groups.reduce((sum, members) => sum + filedCost(members), 0);
  return {
    cost,
    spread: (cents) => {
      const held = new Set<readonly Subject[]>();
      for (;;) {
        const spread = spreadOverFiledGroups(groups, centsToDecimal(cents), ordinal, (members) =>
          held.has(members),
        );
        const shares = spread.flatMap((group) => group.shares);
        const planned = spread.reduce(
          (sum, { rows }, index) => sum + pricedCost(groups[index]![0]!.row, rows),
          0,
        );
        const split = groups.filter(
          (members, index) =>
            spread[index]!.rows.length > 1 &&
            !held.has(members) &&
            members.some(({ row }) => row.portion !== null),
        );
        if (filedTotal(written(parts, shares)) === planned || split.length === 0) {
          return { shares, took: cost - planned };
        }
        split.forEach((members) => held.add(members));
      }
    },
  };
}

/**
 * What each pending discount on a bill takes off and the rows it leaves each line at, worked out
 * in spec 7.2's order, each on its target as the earlier ones left it. Within a step, discounts
 * keep the order given, except that Free on a target comes before that target's other discounts.
 * A line one discount leaves at two prices is two parts for the next; a later discount on that
 * line is worked out once on each part, a percentage or Free as it is, an amount shared by
 * quantity (plan D10). On a bill holding bound portions, a whole-bill discount is spread over the
 * rows the bill files, and what every discount takes is what the filed rows' total loses, never
 * less than nothing.
 */
export function workOutBillDiscounts(
  lines: readonly BillDiscountLine[],
  discounts: readonly PendingBillDiscount[],
): WorkedBill {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const indexOf = new Map(lines.map(({ id }, at) => [id, at]));
  const lineOf = (id: string) => {
    const line = byId.get(id);
    if (line === undefined) throw new RangeError(`line ${id} is not on the bill`);
    return line;
  };
  for (const line of lines) {
    if (line.lineTotal !== decimalToCents(lineGross(line, line.quantity))) {
      throw new RangeError(`line ${line.id}'s total is not its unit price times its quantity`);
    }
    if (line.parentLineId !== null && !byId.has(line.parentLineId)) {
      throw new RangeError(`line ${line.id}'s dish is not on the bill`);
    }
  }
  const bound = lines.some(({ portion }) => portion !== null);
  // A new part is numbered above every other, so appending keeps every list in line order.
  const parts: Part[] = [...lines]
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((line) => ({
      id: line.id,
      lineId: line.id,
      lineNo: line.lineNo,
      parentLineId: line.parentLineId,
      setMenuLineId: line.setMenuLineId,
      quantity: line.quantity,
      priceQuantity: line.priceQuantity,
      unit: line.unit,
      unitPrecision: line.unitPrecision,
      portion: line.portion,
    }));
  const partsByLine = new Map(parts.map((part) => [part.lineId, [part]]));
  const extrasByDish = new Map<string, Part[]>();
  const dishesBySetMenu = new Map<string, Part[]>();
  const listUnder = <T>(into: Map<string, T[]>, key: string | null, item: T) => {
    if (key === null) return;
    const list = into.get(key);
    if (list === undefined) into.set(key, [item]);
    else list.push(item);
  };
  // Filed rows never join across a dish's bound group, nor take an unbound dish's parts with
  // another's, so the bill's filed total is the sum of each such cluster's.
  const clusterOf = (part: Part): string => {
    const dish = part.parentLineId === null ? part : byId.get(part.parentLineId)!;
    return dish.portion === null
      ? `line:${part.parentLineId ?? part.lineId}`
      : `group:${dish.portion.group}`;
  };
  const partsByCluster = new Map<string, Part[]>();
  const file = (part: Part) => {
    listUnder(extrasByDish, part.parentLineId, part);
    listUnder(dishesBySetMenu, part.setMenuLineId, part);
    listUnder(partsByCluster, clusterOf(part), part);
  };
  parts.forEach(file);
  let lastLineNo = Math.max(0, ...lines.map(({ lineNo }) => lineNo));
  const partsOf = (lineId: string) => partsByLine.get(lineId)!;

  const steps = discounts.map((discount) => {
    refuseValue(discount);
    return { discount, step: stepOf(discount, lineOf) };
  });
  const firstOnTarget = new Map<string, number>();
  for (const { discount, step } of steps) {
    const key = `${step}|${targetKey(discount.target)}`;
    firstOnTarget.set(key, Math.min(discount.position, firstOnTarget.get(key) ?? Infinity));
  }
  const ordered = steps
    .map(({ discount, step }) => {
      const later = Number(discount.action !== "comp");
      const at = later
        ? discount.position
        : firstOnTarget.get(`${step}|${targetKey(discount.target)}`)!;
      return { discount, step, at, later };
    })
    .sort(
      (a, b) =>
        a.step - b.step ||
        a.at - b.at ||
        a.later - b.later ||
        a.discount.position - b.discount.position,
    );

  /** Writes `shares` into the parts, those whose rows leave them as they are excepted. */
  const apply = (shares: readonly PricedShare<Subject>[]): Set<string> => {
    const moved = new Set<string>();
    for (const { row: part, rows } of shares) {
      const [first, ...rest] = rows;
      const quantity = decimalToThousandths(first!.quantity);
      const unit = decimalToCents(first!.unitGross);
      if (rest.length === 0 && quantity === part.quantity && unit === part.unit) continue;
      moved.add(part.lineId);
      part.quantity = quantity;
      part.unit = unit;
      for (const row of rest) {
        lastLineNo += 1;
        const split = {
          ...part,
          id: `${part.lineId}#${lastLineNo}`,
          lineNo: lastLineNo,
          quantity: decimalToThousandths(row.quantity),
          unit: decimalToCents(row.unitGross),
        };
        parts.push(split);
        partsOf(part.lineId).push(split);
        file(split);
      }
    }
    return moved;
  };

  const subjectsOf = (rows: readonly Part[], exactAnyway: (row: Part) => boolean): Subject[] =>
    withExactness(
      rows.map((row) => ({ row, quantity: row.quantity })),
      exactAnyway,
    );
  const lineSubjects = (family: readonly Part[], target: Part) =>
    subjectsOf(family, () => takesAlone(family, target));

  /** The subjects of each piece a discount is worked out in, or null once its set menu is gone. */
  const copiesOf = ({ target, origin }: PendingBillDiscount): Subject[][] | null => {
    if (target.kind === "set_menu") {
      if (target.lineId === null || !byId.has(target.lineId)) return null;
      const menuId = target.lineId;
      const row = partsOf(menuId);
      const covered = coveredBySetMenu(menuId, dishesBySetMenu.get(menuId) ?? []);
      return [lineSubjects([...row, ...covered], row[0]!)];
    }
    if (target.kind === "line") {
      const extras = origin === "given" ? (extrasByDish.get(target.lineId) ?? []) : [];
      return partsOf(target.lineId).map((part) =>
        lineSubjects(part.id === target.lineId ? [part, ...extras] : [part], part),
      );
    }
    return [subjectsOf(parts, exactOnWholeBill(parts))];
  };

  /** Each copy's shares of `discount`, whether an amount was cut down to what they cost, and what
   * the shares took off the prices they were spread over. */
  const sharesOf = (discount: PendingBillDiscount, copies: readonly Subject[][]) => {
    if (discount.action === "comp") {
      return { cut: false, shares: copies.flatMap(zeroedRows), took: 0 };
    }
    const pieces =
      discount.target.kind === "bill" && bound ? [filedPiece(copies[0]!)] : copies.map(linePiece);
    const costs = pieces.map(({ cost }) => cost);
    const whole = costs.reduce((sum, cost) => sum + cost, 0);
    const amounts =
      discount.action === "discount_amount"
        ? byQuantityWithin(
            Math.min(discount.amount!, whole),
            copies.map((subjects) => subjects[0]?.quantity ?? 0),
            costs,
          )
        : null;
    const spread = pieces.map((piece, index) =>
      piece.spread(
        amounts?.[index] ??
          decimalToCents(percentReduction(centsToDecimal(piece.cost), discount.percentBp!)),
      ),
    );
    return {
      cut: discount.action === "discount_amount" && discount.amount! > whole,
      shares: spread.flatMap(({ shares }) => shares),
      took: spread.reduce((sum, { took }) => sum + took, 0),
    };
  };

  const member = (part: Part): Member => ({ row: part, quantity: part.quantity });
  const extrasOfDish = (dish: Part) =>
    dish.id === dish.lineId ? (extrasByDish.get(dish.lineId) ?? []) : [];
  const tallied = (dish: Part): TalliedDish<Part> => ({
    dish: member(dish),
    extras: extrasOfDish(dish).map(member),
  });
  const tallies = new Map<string, FiledTally<Part>>();
  const tallyOf = (cluster: string) => {
    let tally = tallies.get(cluster);
    if (tally === undefined) {
      tally = new FiledTally<Part>(FILED);
      const dishes = partsByCluster
        .get(cluster)!
        .filter(({ parentLineId }) => parentLineId === null);
      tally.move([], dishes.map(tallied));
      tallies.set(cluster, tally);
    }
    return tally;
  };
  const worked: WorkedBillDiscount[] = ordered.map(({ discount }) => {
    const copies = copiesOf(discount);
    if (copies === null) return { id: discount.id, holds: "set_menu_gone", takes: 0, lines: [] };
    const { cut, shares, took } = sharesOf(discount, copies);
    const holds = cut ? "cut_down" : "yes";
    let takes = shares.reduce((sum, { reduction }) => sum + decimalToCents(reduction), 0);
    const spreadTakes = (filed: number) =>
      discount.action === "discount_amount" && took !== filed ? { spreadTakes: took } : {};
    // The dishes whose filed rows the discount moves, by tallied cluster: an extra moves its dish's.
    const touched = new Map<string, Set<Part>>();
    if (bound) {
      const sharesByCluster = new Map<string, PricedShare<Subject>[]>();
      shares.forEach((share) => listUnder(sharesByCluster, clusterOf(share.row), share));
      const piecesOf = piecesWith(shares);
      let drop = 0;
      sharesByCluster.forEach((own, cluster) => {
        const members = partsByCluster.get(cluster)!;
        if (members.length <= UNTALLIED_PARTS) {
          drop += filedTotal(written(members, [])) - filedTotal(written(members, own));
          return;
        }
        const dishes = new Set(
          own.map(({ row }) => (row.parentLineId === null ? row : partsOf(row.parentLineId)[0]!)),
        );
        touched.set(cluster, dishes);
        const joining = [...dishes].flatMap((dish) => {
          const [first, ...rest] = piecesOf(dish);
          const extras = extrasOfDish(dish).flatMap(piecesOf);
          return [{ dish: first!, extras }, ...rest.map((piece) => ({ dish: piece, extras: [] }))];
        });
        const tally = tallyOf(cluster);
        drop += tally.total - tally.totalAfter(dishes, joining);
      });
      if (drop < 0 || (drop === 0 && takes > 0)) {
        return { id: discount.id, holds, takes: 0, ...spreadTakes(0), lines: [] };
      }
      takes = drop;
    }
    const firstNew = parts.length;
    const moved = apply(shares);
    if (touched.size > 0) {
      const now = new Map([...touched].map(([cluster, dishes]) => [cluster, [...dishes]]));
      for (const piece of parts.slice(firstNew)) {
        if (piece.parentLineId === null) now.get(clusterOf(piece))?.push(piece);
      }
      now.forEach((dishes, cluster) =>
        tallies.get(cluster)!.move(touched.get(cluster)!, dishes.map(tallied)),
      );
    }
    return {
      id: discount.id,
      holds,
      takes,
      ...spreadTakes(takes),
      lines: [...moved]
        .sort((a, b) => indexOf.get(a)! - indexOf.get(b)!)
        .map((id) => ({
          lineId: id,
          rows: partsOf(id).map((part) => ({
            id: part.id,
            lineNo: part.lineNo,
            quantity: part.quantity,
            unit: part.unit,
            total: decimalToCents(lineGross(part, part.quantity)),
          })),
        })),
    };
  });
  return { discounts: worked, takes: worked.reduce((sum, { takes }) => sum + takes, 0) };
}

/** A discount held on a line, as {@link sharesOverParts} reads it. */
export type HeldLineDiscount = Omit<PendingBillDiscount, "target"> & { lineId: string | null };

/** `row` as a discount on line `lineId` holding `amount`, under `id`. */
export function asLineDiscount(
  row: HeldLineDiscount,
  lineId: string,
  amount: number | null,
  id = row.id,
): PendingBillDiscount {
  return {
    id,
    target: { kind: "line", lineId },
    action: row.action,
    percentBp: row.percentBp,
    amount,
    origin: row.origin,
    position: row.position,
  };
}

/**
 * What each of `held`, the discounts on the lines `partsOf` splits, holds on its line and on each
 * of that line's parts, in line order: a percentage or Free as it is, and an amount shared as
 * `workOutBillDiscounts` shares an amount over a line's parts: by quantity, no share above what its
 * part costs once the discounts worked out before it are taken off, and what is above the parts'
 * whole cost by quantity on top, so a discount cut down before the split is cut down after it.
 * `lines` are the split lines, their parts and their extras, an extra whose dish is not among them
 * naming no dish; `decided` the discounts on them that are not on a split line.
 */
export function sharesOverParts(
  lines: readonly BillDiscountLine[],
  partsOf: ReadonlyMap<string, readonly string[]>,
  held: readonly HeldLineDiscount[],
  decided: readonly PendingBillDiscount[],
): Map<string, { lineId: string; amount: number | null }[]> {
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  const placed = [...decided];
  const heldOf = new Map(held.map((row) => [row.id, row]));
  const order = workOutBillDiscounts(
    lines,
    held.map((row) => asLineDiscount(row, row.lineId!, row.amount)),
  ).discounts.map(({ id }) => heldOf.get(id)!);
  const shares = new Map<string, { lineId: string; amount: number | null }[]>();
  for (const row of order) {
    const parts = [row.lineId!, ...partsOf.get(row.lineId!)!]
      .map((id) => lineOf.get(id)!)
      .sort((a, b) => a.lineNo - b.lineNo);
    let amounts: (number | null)[] = parts.map(() => row.amount);
    if (row.action === "discount_amount") {
      // A probe larger than the bill takes each part's whole cost as the discounts before it leave it.
      const probe = lines.reduce((sum, line) => sum + line.lineTotal, 1);
      const costs = workOutBillDiscounts(lines, [
        ...placed,
        ...parts.map((part, at) => asLineDiscount(row, part.id, probe, `${row.id}#${at}`)),
      ]).discounts.filter(({ id }) => id.startsWith(`${row.id}#`));
      const quantities = parts.map(({ quantity }) => quantity);
      const whole = costs.reduce((sum, { takes }) => sum + takes, 0);
      const within = byQuantityWithin(
        Math.min(row.amount!, whole),
        quantities,
        parts.map((_, at) => costs.find(({ id }) => id === `${row.id}#${at}`)!.takes),
      );
      const above = byQuantity(Math.max(0, row.amount! - whole), quantities);
      amounts = within.map((share, at) => share + above[at]!);
    }
    parts.forEach((part, at) => {
      if (amounts[at] !== 0)
        placed.push(asLineDiscount(row, part.id, amounts[at]!, `${row.id}@${at}`));
    });
    shares.set(
      row.id,
      parts.map((part, at) => ({ lineId: part.id, amount: amounts[at]! })),
    );
  }
  return shares;
}
