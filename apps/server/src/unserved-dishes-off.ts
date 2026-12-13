import { lineGross } from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import { centsToDecimal, decimalToCents, stringToThousandths, type Decimal } from "@waitron/shared";
import { dishOf, familyAt, familyOf, readRows, type Row } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import type { DishKitchenItem } from "./dish-kitchen.js";
import type { UnservedBillDish } from "./meal-end.js";
import type { TradingContext } from "./trading-context.js";
import { removeFromLine, removePortions } from "./working-order-removal.js";

/** A dish taken off an open bill; `family` and `work` are as they stood before its line went. */
export interface DishTakenOff extends UnservedBillDish {
  /** Its own and its extras' charge and, on the first dish of each set menu a removal touched, what
   * working the bill's set menus out again took off that menu; the rest of that on the first such
   * dish of the removal, or its first dish. */
  amount: Decimal;
  /** The dish's row, then its extras'. */
  family: Row[];
  work: DishKitchenItem[];
}

/**
 * Takes `unserved`, all of the open bill's unserved dishes, off it, telling the kitchen; a line
 * served in part keeps that part. `before` is the bill's rows and the dishes' kitchen work as they
 * stand. The dishes' amounts add up to what the bill's lines fell by, the discounts it holds aside.
 * The bill may be left below its payments on account. Records no staff activity: the close does
 * when it places the bill.
 */
export async function takeUnservedDishesOff(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  unserved: readonly UnservedBillDish[],
  operatorId: string,
  before: { rows: Row[]; work: ReadonlyMap<string, DishKitchenItem[]> },
): Promise<DishTakenOff[]> {
  const taken = new Map<string, DishTakenOff>();
  let unchanged: Row[] | null = before.rows;
  /** Several dishes must be whole lines. */
  const take = async (dishes: readonly UnservedBillDish[]) => {
    if (dishes.length === 0) return;
    // Read again after a removal: it may have changed the prices of what is left.
    const rows = unchanged ?? (await readRows(tx, billId));
    unchanged = null;
    const off = dishes.map((dish) => {
      const line = rows.find(({ id }) => id === dish.lineId)!;
      const family = familyOf(line, rows);
      const removed = stringToThousandths(dish.quantity);
      const left = familyAt(family, line.quantity - removed);
      const cents = family.reduce(
        (sum, row) => sum + row.lineTotal - decimalToCents(lineGross(row, left.get(row.id)!)),
        0,
      );
      return { dish, line, family, removed, cents };
    });
    const [first] = off;
    const options = { allowBelowAdvances: true };
    const regrouped =
      first!.removed < first!.line.quantity
        ? await removeFromLine(
            tx,
            cfg,
            billId,
            voidTargetOf(first!.line),
            first!.removed,
            operatorId,
            undefined,
            false,
            "VOID",
            options,
          )
        : await removePortions(
            tx,
            cfg,
            billId,
            off.map(({ line }) => voidTargetOf(line)),
            operatorId,
            undefined,
            false,
            "VOID",
            options,
          );
    const menus = [...new Set(off.flatMap(({ line }) => line.setMenuLineId ?? []))];
    const fell =
      menus.length < 2
        ? new Map<string, number>()
        : fallByMenu(rows, (unchanged = await readRows(tx, billId)), off, menus);
    const carried = new Map<(typeof off)[number], number>();
    let rest = regrouped;
    for (const menu of menus.slice(1)) {
      const cents = fell.get(menu) ?? 0;
      carried.set(
        off.find(({ line }) => line.setMenuLineId === menu)!,
        cents,
      );
      rest -= cents;
    }
    carried.set(off.find(({ line }) => line.setMenuLineId !== null) ?? first!, rest);
    for (const one of off)
      taken.set(one.dish.lineId, {
        ...one.dish,
        amount: centsToDecimal(one.cents + (carried.get(one) ?? 0)),
        family: one.family,
        work: before.work.get(one.dish.lineId) ?? [],
      });
  };
  const quantities = new Map(before.rows.map((row) => [row.id, row.quantity]));
  const isWhole = ({ lineId, quantity }: UnservedBillDish) =>
    stringToThousandths(quantity) === quantities.get(lineId);
  const whole = unserved.filter(isWhole);
  await take(whole.filter(({ released }) => !released));
  await take(whole.filter(({ released }) => released));
  for (const dish of unserved) if (!isWhole(dish)) await take([dish]);
  return unserved.map(({ lineId }) => taken.get(lineId)!);
}

/** What each set menu in `menus` fell by from `before` to `after`, its own row and the rows of its
 * dishes and their extras that stayed, the families `off` took away aside. */
function fallByMenu(
  before: readonly Row[],
  after: readonly Row[],
  off: readonly { family: Row[] }[],
  menus: readonly string[],
): Map<string, number> {
  const gone = new Set(off.flatMap(({ family }) => family.map(({ id }) => id)));
  const now = new Map(after.map((row) => [row.id, row.lineTotal]));
  const fell = new Map<string, number>();
  for (const row of before) {
    if (gone.has(row.id)) continue;
    const menu = row.setMenuRole === "set_menu" ? row.id : dishOf(row, before).setMenuLineId;
    if (menu === null || !menus.includes(menu)) continue;
    fell.set(menu, (fell.get(menu) ?? 0) + row.lineTotal - (now.get(row.id) ?? 0));
  }
  return fell;
}
