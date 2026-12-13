// `workOutBillDiscounts` and its private helpers before per-group repricing, for the equivalence
// test only. The exported helpers it imports are the live ones, so the test compares only this
// function's own steps. Delete this file and the test when `workOutBillDiscounts`' results are
// meant to change.
import { centsToDecimal, decimalToCents, decimalToThousandths } from "@waitron/shared";
import {
  byQuantityWithin,
  coveredBySetMenu,
  exactOnWholeBill,
  lineGross,
  spreadOverFiledGroups,
  spreadSubjects,
  takesAlone,
  withExactness,
  zeroedRows,
  type BillDiscountLine,
  type BillDiscountTarget,
  type PendingBillDiscount,
  type PricedShare,
  type SpreadRow,
  type SpreadSubject,
  type WorkedBill,
  type WorkedBillDiscount,
} from "../src/bill-discounts.js";
import { groupFiledRows } from "../src/filed-rows.js";
import { percentReduction, type PricedRow } from "../src/spread.js";

type Measured = { row: Pick<SpreadRow, "unit" | "priceQuantity">; quantity: number };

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

/**
 * The rows a bill files `members` as, each listing the members it stands for in filing order, by
 * the invoice's rule ({@link groupFiledRows}). Here a portion group stands for everything but the
 * price and the quantity, with the list price a discount would stamp (see {@link BillDiscountLine}),
 * so the price is compared beside it.
 */
function filedRows<M extends { row: Part; quantity: number }>(members: readonly M[]): M[][] {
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
  const priced = ({ row }: M) => [row.unit, row.priceQuantity, row.unitPrecision];
  return groupFiledRows(dishes, {
    extrasOf: ({ row }) => (row.id === row.lineId ? extrasOf.get(row.id) : undefined) ?? [],
    dishKey: (dish) =>
      dish.row.portion === null ? null : JSON.stringify([dish.row.portion.group, ...priced(dish)]),
    extraKey: (extra) =>
      JSON.stringify([
        extra.row.portion?.group ?? `line:${extra.row.id}`,
        ...priced(extra),
        extra.quantity,
      ]),
  }).flatMap((row) => [row.dishes, ...row.extras]);
}

/** What a filed row of `members` costs: their quantities at the first one's price. */
function filedCost(members: readonly Measured[]): number {
  const quantity = members.reduce((sum, member) => sum + member.quantity, 0);
  return decimalToCents(lineGross(members[0]!.row, quantity));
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

type Member = { row: Part; quantity: number };

/** What the bill files `members` for. */
function filedTotal(members: readonly Member[]): number {
  return filedRows(members).reduce((sum, row) => sum + filedCost(row), 0);
}

/** `parts` with `shares` written into them, each share's further rows as parts after them all. */
function written(parts: readonly Part[], shares: readonly PricedShare<Subject>[]): Member[] {
  const rowsOf = new Map(shares.map(({ row, rows }) => [row, rows]));
  const splits: Member[] = [];
  const at = (part: Part, { quantity, unitGross }: PricedRow, id = part.id): Member => {
    const row = {
      ...part,
      id,
      quantity: decimalToThousandths(quantity),
      unit: decimalToCents(unitGross),
    };
    return { row, quantity: row.quantity };
  };
  const members = parts.map((part) => {
    const [first, ...rest] = rowsOf.get(part) ?? [];
    if (first === undefined) return { row: part, quantity: part.quantity };
    rest.forEach((row, index) => splits.push(at(part, row, `${part.id}~${index}`)));
    return at(part, first);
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
export function referenceWorkOutBillDiscounts(
  lines: readonly BillDiscountLine[],
  discounts: readonly PendingBillDiscount[],
): WorkedBill {
  const byId = new Map(lines.map((line) => [line.id, line]));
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
  const listUnder = (into: Map<string, Part[]>, key: string | null, part: Part) => {
    if (key === null) return;
    const list = into.get(key);
    if (list === undefined) into.set(key, [part]);
    else list.push(part);
  };
  const file = (part: Part) => {
    listUnder(extrasByDish, part.parentLineId, part);
    listUnder(dishesBySetMenu, part.setMenuLineId, part);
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

  let filedBefore = bound ? filedTotal(written(parts, [])) : 0;
  const worked: WorkedBillDiscount[] = ordered.map(({ discount }) => {
    const copies = copiesOf(discount);
    if (copies === null) return { id: discount.id, holds: "set_menu_gone", takes: 0, lines: [] };
    const { cut, shares, took } = sharesOf(discount, copies);
    const holds = cut ? "cut_down" : "yes";
    let takes = shares.reduce((sum, { reduction }) => sum + decimalToCents(reduction), 0);
    const spreadTakes = (filed: number) =>
      discount.action === "discount_amount" && took !== filed ? { spreadTakes: took } : {};
    if (bound) {
      const drop = filedBefore - filedTotal(written(parts, shares));
      if (drop < 0 || (drop === 0 && takes > 0)) {
        return { id: discount.id, holds, takes: 0, ...spreadTakes(0), lines: [] };
      }
      takes = drop;
      filedBefore -= drop;
    }
    const moved = apply(shares);
    return {
      id: discount.id,
      holds,
      takes,
      ...spreadTakes(takes),
      lines: lines
        .filter(({ id }) => moved.has(id))
        .map(({ id }) => ({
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
