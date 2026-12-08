import { compareDecimal, decimal, sumDecimals, type PendingDiscountView } from "@waitron/shared";
import type { AdjustTarget } from "../widgets/adjustment-dialog.js";

/** Whether the discounts held on the lines `lineIds` (a row's portions and extras) already take
 * all of `total`, the row's price, which leaves Discount… nothing to take off. The bill's and set
 * menus' discounts are not the row's own. */
export function discountsTakeWhole(
  discounts: readonly PendingDiscountView[],
  lineIds: readonly string[],
  total: string,
): boolean {
  const taken = discounts
    .filter((discount) => discount.target.kind === "line")
    .flatMap((discount) => discount.lines)
    .filter((line) => lineIds.includes(line.lineId))
    .map((line) => decimal(line.takes));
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
