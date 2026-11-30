import {
  evaluateComp,
  floorAllowance,
  lineGross,
  readReasonStanding,
  standingOff,
  type AdjustmentReason,
  type AdjustmentVerdict,
  type Approval,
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
import type { Carve, Change } from "./adjustment-reprice.js";
import { readHeldTakes, type AskedDiscount } from "./bill-discounts-standing.js";

const ZERO = decimal("0");

/** The changes `asked`, a whole-bill discount, makes to the bill's lines `rows`, as a request's
 * writes. */
export function askedChanges(asked: AskedDiscount, rows: readonly Row[]): Change[] {
  return asked.lines.flatMap(({ lineId, reduction, rows: priced }) => {
    const moved = rows.find((one) => one.id === lineId);
    return moved === undefined ? [] : [{ row: moved, carved: false, rows: priced, reduction }];
  });
}

/** What the comp window's limits are judged on, for a comp or discount `judgeComp` is asked about. */
export interface CompAsk {
  orderId: string;
  /** Read as ended (D59). */
  ended: readonly string[] | undefined;
  action: CompAction;
  /** Every line of the bill, as {@link readRows} reads it. */
  rows: readonly Row[];
  /** What this request writes, on the bill's own lines; a whole-bill discount's lines as the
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
  /** A whole-bill discount as the held discounts' working-out gives it, `reduction` what it
   * takes itself; null on a line. */
  asked: AskedDiscount | null;
}

/** The comp window's verdict on a comp or discount: its reason's limits and the bill's. */
export async function judgeComp(
  tx: Transaction,
  reason: AdjustmentReason,
  ask: CompAsk,
): Promise<AdjustmentVerdict> {
  return evaluateComp(reason, await compRequestOf(tx, reason, ask));
}

/** `ask` as `evaluateComp` judges it under `reason`. */
export async function compRequestOf(
  tx: Transaction,
  reason: AdjustmentReason,
  ask: CompAsk,
): Promise<CompRequest> {
  const { orderId, rows } = ask;
  const held = ask.asked ?? (await readHeldTakes(tx, orderId, reason.id, ask.replaces));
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
  const billComped = sumDecimals([
    centsToDecimal(held.all),
    ...rows.map((row) => {
      const off = subtractDecimal(listValue(row, row.quantity), lineGross(row, row.quantity));
      return compareDecimal(off, ZERO) > 0 ? off : ZERO;
    }),
  ]);
  return {
    action: ask.action,
    reduction: ask.reduction,
    actorPermissions: ask.actorPermissions,
    note: ask.note,
    takesAll:
      ask.asked === null
        ? compareDecimal(ask.reduction, ask.before) === 0
        : compareDecimal(ask.asked.after, ZERO) === 0,
    standingOnBill,
    dishes: dishPrices(ask.writes, rows, ask.carve, (row, quantity, unit) =>
      subtractDecimal(
        ask.asked === null ? lineGross(row, quantity, unit) : lineGross(row, quantity),
        held.offLine(row.id, quantity),
      ),
    ),
    billComped,
    billLimit: { maxAmount: ask.maxBillComp },
  };
}

/** How far `req` goes past the limit `approval` names: the bill's, or its reason's amount; null
 * when only a dish's floor is passed, which no one figure measures. */
export function overLimit(
  reason: AdjustmentReason,
  req: CompRequest,
  approval: Extract<Approval, { by: "limit" }>,
): Decimal | null {
  const past = (used: Decimal, limit: Decimal | null) => {
    if (limit === null) return null;
    const over = subtractDecimal(addDecimal(used, req.reduction), limit);
    return compareDecimal(over, ZERO) > 0 ? over : null;
  };
  return approval.limit.kind === "bill"
    ? past(req.billComped, req.billLimit.maxAmount)
    : past(req.standingOnBill, reason.maxAmount);
}

/**
 * Each dish `writes` names, as the floor reads it (plan D36 readings 3 to 5): a dish without extras
 * once for each price its change leaves it at; a dish with extras once, its lines summed at the
 * quantity of it the request covers. A portion of a row the request takes nothing off is named too;
 * {@link standInRow} admits only portions of one price, so it is below its floor only when one the
 * request reduces is too. `afterOf` is what `quantity` of a line comes to at `unit` cents, with what
 * held discounts take off it.
 */
function dishPrices(
  writes: readonly Change[],
  rows: readonly Row[],
  carve: Carve | null,
  afterOf: (row: Row, quantity: number, unit: number) => Decimal,
): DishPrice[] {
  const byDish = new Map<string, Change[]>();
  for (const change of writes) {
    const dishId = change.row.parentLineId ?? change.row.id;
    byDish.set(dishId, [...(byDish.get(dishId) ?? []), change]);
  }
  const quantityOf = (change: Change) =>
    change.rows.reduce((sum, priced) => sum + decimalToThousandths(priced.quantity), 0);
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
      for (const priced of onDish!.rows) {
        const quantity = decimalToThousandths(priced.quantity);
        dishes.push({
          list: listValue(dish, quantity),
          after: afterOf(dish, quantity, decimalToCents(priced.unitGross)),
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
      const after =
        change === undefined
          ? afterOf(row, quantity, row.unit)
          : sumDecimals(
              change.rows.map((priced) =>
                afterOf(
                  row,
                  decimalToThousandths(priced.quantity),
                  decimalToCents(priced.unitGross),
                ),
              ),
            );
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
