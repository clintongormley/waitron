import {
  compareDecimal,
  decimal,
  sumDecimals,
  type Decimal,
  type PendingDiscountView,
} from "@waitron/shared";
import type { AdjustTarget } from "../widgets/adjustment-dialog.js";

/** What each line discount held on the lines `lineIds` takes off them. The bill's and set menus'
 * discounts are not the lines' own. */
export function heldLineTakes(
  discounts: readonly PendingDiscountView[],
  lineIds: Iterable<string>,
): Decimal[] {
  const ids = new Set(lineIds);
  return discounts.flatMap(({ target, lines }) =>
    target.kind === "line"
      ? lines.filter(({ lineId }) => ids.has(lineId)).map(({ takes }) => decimal(takes))
      : [],
  );
}

/** Whether the discounts held on the lines `lineIds` (a row's portions and extras) already take
 * all of `total`, the row's price, which leaves Discount… nothing to take off. The bill's and set
 * menus' discounts are not the row's own. */
export function discountsTakeWhole(
  discounts: readonly PendingDiscountView[],
  lineIds: readonly string[],
  total: string,
): boolean {
  const taken = heldLineTakes(discounts, lineIds);
  return taken.length > 0 && compareDecimal(sumDecimals(taken), decimal(total)) >= 0;
}

const linesOf = (target: AdjustTarget): string[] =>
  target.lineId === null ? [] : (target.lineIds ?? [target.lineId]);

/** The same for `target`, whose `extras` list every extra its `total` holds. */
export function discountsTakeTarget(
  discounts: readonly PendingDiscountView[],
  target: AdjustTarget,
): boolean {
  const lineIds = [linesOf(target), ...(target.extras ?? []).map(linesOf)].flat();
  return discountsTakeWhole(discounts, lineIds, target.total);
}
