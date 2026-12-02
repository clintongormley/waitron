import {
  evaluateComp,
  floorAllowance,
  lineGross,
  readReasonStanding,
  standingOff,
  type AdjustmentReason,
  type AdjustmentVerdict,
  type CompAction,
  type CompRequest,
  type DishPrice,
} from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  decimalToThousandths,
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
  type Decimal,
} from "@waitron/shared";
import { familyAt, listValue, type Row } from "./adjustment-rows.js";
import type { Carve, Change, Repriced } from "./adjustment-reprice.js";
import { readHeldTakes, type AskedDiscount, type HeldTakes } from "./bill-discounts-standing.js";

const ZERO = decimal("0");

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The changes `asked`, a discount on the whole bill or a set menu, makes to the bill's lines `rows`, as a request's
 * writes. */
export function askedChanges(asked: AskedDiscount, rows: readonly Row[]): Change[] {
  return asked.lines.flatMap(({ lineId, reduction, rows: priced }) => {
    const moved = rows.find((one) => one.id === lineId);
    return moved === undefined ? [] : [{ row: moved, carved: false, rows: priced, reduction }];
  });
}

/** What a dish's held discount leaves each line at, and the line each of its rows is on. */
type HeldDishTakes = Pick<HeldTakes, "rowsLeft"> & { partOf: (rowId: string) => string };

/** What the comp window's limits are judged on, for a comp or discount `judgeComp` is asked about. */
export interface CompAsk {
  orderId: string;
  /** Read as ended (D59). */
  ended: readonly string[] | undefined;
  action: CompAction;
  /** Every line of the bill, as {@link readRows} reads it. */
  rows: readonly Row[];
  /** What this request writes, on the bill's own lines; a held discount's lines as the
   * working-out moves them. */
  writes: readonly Change[];
  carve: Carve | null;
  reduction: Decimal;
  /** What the request's subject cost before it. */
  before: Decimal;
  actorPermissions: ReadonlySet<string>;
  maxBillComp: Decimal | null;
  note: string | null;
  replaces: string | undefined;
  /** A discount on the whole bill or a set menu as the held discounts' working-out gives it,
   * `reduction` what it takes itself; null on a dish or an extra. */
  asked: AskedDiscount | null;
  /** For a dish's discount held on the bill, the rows the held discounts leave each line at with
   * this one among them, and the line each of the request's rows is on once it is given: its floor
   * is read there rather than on the request's own prices. Null for anything but a discount held on
   * a dish; where the dish is no till row and only part of its line is taken, on a bill that holds
   * no discount and no set menu, so its own lines show what it takes; where it had to be given to
   * be worked out and there was nothing to write with (the plan's `floorUntried`); and where `hold`
   * answers it instead. */
  heldDish: HeldDishTakes | null;
  /** For a dish's discount the save holds for real, in place of `heldDish` and `reduction`: holds
   * it once the bill's standing before it is read, and answers both as holding it gives them. */
  hold?: () => Promise<{ reduction: Decimal; heldDish: HeldDishTakes }>;
  /** Runs `read` on the bill as the request on a line writes it, the write then undone; `partOf`
   * names the line each part of a row is on. Called only under a percentage limit below 100% on a
   * bill holding a discount. Null on the whole bill, and where nothing may be written, as outside a
   * transaction. */
  afterWrite: (<T>(read: (partOf: Repriced["partOf"]) => Promise<T>) => Promise<T>) | null;
}

/** The comp window's verdict on a comp or discount: its reason's limits and the bill's, and
 * {@link compRequestOf}'s `floorUntried`. */
export async function judgeComp(
  tx: Transaction,
  reason: AdjustmentReason,
  ask: CompAsk,
): Promise<{ verdict: AdjustmentVerdict; floorUntried: boolean }> {
  const req = await compRequestOf(tx, reason, ask);
  return { verdict: evaluateComp(reason, req), floorUntried: req.floorUntried };
}

/** `ask` as `evaluateComp` judges it under `reason`; `floorUntried` when a dish's floor needed the
 * request written and `ask` gave no way to write it, so no dish was judged. */
export async function compRequestOf(
  tx: Transaction,
  reason: AdjustmentReason,
  ask: CompAsk,
): Promise<CompRequest & { floorUntried: boolean }> {
  const { orderId, rows } = ask;
  const held = ask.asked ?? (await readHeldTakes(tx, orderId, reason.id, ask.replaces));
  // At 100% no dish is below its floor: nothing off it passes its list price.
  const floorBites = reason.maxPercentBp !== null && reason.maxPercentBp < 10000;
  // A dish's own discount is written before the held whole-bill ones are worked out (spec 7.2).
  const trial =
    floorBites && ask.asked === null && ask.heldDish === null && !ask.hold && held.holdsAny;
  const floorUntried = trial && ask.afterWrite === null;
  const written =
    !trial || ask.afterWrite === null
      ? null
      : await ask.afterWrite(async (partOf) => ({
          partOf,
          held: await readHeldTakes(tx, orderId, reason.id, ask.replaces),
        }));
  const leftAt = (left: { quantity: number; total: number }[]) =>
    left.map(({ quantity, total }) => ({ quantity, after: centsToDecimal(total) }));
  let { heldDish, reduction } = ask;
  const afterOf: AfterOf = (row, priced) => {
    if (heldDish !== null) {
      // Holding a discount writes no price, so every part of the row is on one line, whole.
      const quantity = sum(priced.map((part) => part.quantity));
      const left = heldDish.rowsLeft(heldDish.partOf(row.id), quantity);
      return left === null ? [{ quantity, after: lineGross(row, quantity) }] : leftAt(left);
    }
    if (ask.asked !== null) {
      const whole = held.rowsLeft(row.id, sum(priced.map(({ quantity }) => quantity)));
      if (whole !== null) return leftAt(whole);
    }
    return priced.flatMap(({ quantity, unit }) => {
      if (written === null) {
        const after =
          ask.asked === null ? lineGross(row, quantity, unit) : lineGross(row, quantity);
        return [{ quantity, after }];
      }
      const lineId = written.partOf(row.id, unit);
      const left = written.held.rowsLeft(lineId, quantity);
      if (left !== null) return leftAt(left);
      return [{ quantity, after: lineGross(row, quantity, unit) }];
    });
  };
  const standingOnBill = addDecimal(
    standingOff(
      await readReasonStanding(tx, {
        workingOrderId: orderId,
        reasonId: reason.id,
        ended: ask.ended,
      }),
    ),
    centsToDecimal(held.reason),
  );
  if (ask.hold !== undefined) ({ heldDish, reduction } = await ask.hold());
  const billComped = sumDecimals([
    centsToDecimal(held.all),
    ...rows.map((row) => {
      const off = subtractDecimal(listValue(row, row.quantity), lineGross(row, row.quantity));
      return compareDecimal(off, ZERO) > 0 ? off : ZERO;
    }),
  ]);
  return {
    action: ask.action,
    reduction,
    actorPermissions: ask.actorPermissions,
    note: ask.note,
    takesAll: ask.asked === null ? compareDecimal(reduction, ask.before) === 0 : ask.asked.takesAll,
    standingOnBill,
    dishes: floorBites && !floorUntried ? dishPrices(ask.writes, rows, ask.carve, afterOf) : [],
    billComped,
    billLimit: { maxAmount: ask.maxBillComp },
    floorUntried,
  };
}

/** How far `req` takes its reason's discounts past the reason's amount; null when it does not,
 * as when only a dish's floor is passed, which no one figure measures. */
export function overReasonAmount(reason: AdjustmentReason, req: CompRequest): Decimal | null {
  if (reason.maxAmount === null) return null;
  const over = subtractDecimal(addDecimal(req.standingOnBill, req.reduction), reason.maxAmount);
  return compareDecimal(over, ZERO) > 0 ? over : null;
}

/** What the parts `priced` of line `row`, each `quantity` thousandths at `unit` cents, come to with
 * what held discounts take off them: one figure for each price the held discounts leave them at
 * where they are read whole, else one for each part. */
type AfterOf = (
  row: Row,
  priced: readonly { quantity: number; unit: number }[],
) => { quantity: number; after: Decimal }[];

/**
 * Each dish `writes` names, as the floor reads it (plan D36 readings 3 to 5): a dish without extras
 * once for each price its change, then `afterOf`, leaves it at; a dish with extras once, its lines
 * summed at the quantity of it the request covers. A portion of a row the request takes nothing off
 * is named too; {@link standInRow} admits only portions of one price, so it is below its floor only
 * when one the request reduces is too.
 */
function dishPrices(
  writes: readonly Change[],
  rows: readonly Row[],
  carve: Carve | null,
  afterOf: AfterOf,
): DishPrice[] {
  const byDish = new Map<string, Change[]>();
  for (const change of writes) {
    const dishId = change.row.parentLineId ?? change.row.id;
    byDish.set(dishId, [...(byDish.get(dishId) ?? []), change]);
  }
  const partsOf = (change: Change) =>
    change.rows.map((priced) => ({
      quantity: decimalToThousandths(priced.quantity),
      unit: decimalToCents(priced.unitGross),
    }));
  const quantityOf = (change: Change) => sum(partsOf(change).map(({ quantity }) => quantity));
  const allowanceOf = (lines: { row: Row; quantity: number }[]) =>
    floorAllowance(
      lines.map(({ row, quantity }) => ({
        quantity: thousandthsToDecimal(quantity),
        priceQuantity: thousandthsToDecimal(row.priceQuantity),
      })),
    );
  const dishes: DishPrice[] = [];
  for (const [dishId, changed] of byDish) {
    const dish = rows.find((row) => row.id === dishId)!;
    const family = [dish, ...rows.filter((row) => row.parentLineId === dishId)];
    const onDish = changed.find((change) => change.row.id === dishId);
    if (family.length === 1) {
      for (const { quantity, after } of afterOf(dish, partsOf(onDish!))) {
        dishes.push({
          list: listValue(dish, quantity),
          after,
          allowance: allowanceOf([{ row: dish, quantity }]),
        });
      }
      continue;
    }
    // A dish at €0.00 keeps no change of its own here, though part of it was carved with its extras.
    const covered =
      onDish !== undefined
        ? quantityOf(onDish)
        : changed.some((change) => change.carved)
          ? carve!.quantity
          : dish.quantity;
    const at = familyAt(family, covered);
    const lines = family.map((row) => {
      const change = changed.find((one) => one.row.id === row.id);
      const quantity = change === undefined ? at.get(row.id)! : quantityOf(change);
      const parts = afterOf(
        row,
        change === undefined ? [{ quantity, unit: row.unit }] : partsOf(change),
      );
      const after = sumDecimals(parts.map((part) => part.after));
      return { row, quantity, list: listValue(row, quantity), after };
    });
    dishes.push({
      list: sumDecimals(lines.map(({ list }) => list)),
      after: sumDecimals(lines.map(({ after }) => after)),
      allowance: allowanceOf(lines),
    });
  }
  return dishes;
}
