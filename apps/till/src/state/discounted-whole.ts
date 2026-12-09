import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
  isZeroDecimal,
  subtractDecimal,
  sumDecimals,
  toScale,
  type Decimal,
  type PendingDiscountView,
} from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import type { AdjustTarget } from "../widgets/adjustment-dialog.js";
import { billGross, lineAdjustTarget, rowAdjustTarget, withExtras } from "./adjust-target.js";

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

/** The line discount `discount` as a row holding the lines `lineIds` shows it, with the line it is
 * named by: whole where the row holds every line it sits on, otherwise taking only what it takes
 * on the row's lines, and null where that is nothing while it takes something, so the row taking
 * it shows it. One sitting on no line shows whole under its target's row. */
export function lineDiscountShare(
  discount: PendingDiscountView,
  lineIds: readonly string[],
): { discount: PendingDiscountView; lineId: string } | null {
  if (discount.target.kind !== "line") return null;
  const target = discount.target.lineId;
  const inRow = discount.lines.filter(({ lineId }) => lineIds.includes(lineId));
  if (inRow.length === 0) return lineIds.includes(target) ? { discount, lineId: target } : null;
  if (inRow.length === discount.lines.length) return { discount, lineId: target };
  const share = sumDecimals(inRow.map(({ takes }) => decimal(takes)));
  if (isZeroDecimal(share) && !isZeroDecimal(decimal(discount.takes))) return null;
  const lineId = inRow.some((line) => line.lineId === target) ? target : inRow[0]!.lineId;
  return { discount: { ...discount, takes: share }, lineId };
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

/** What a dish and its extras (`rowLines`) still cost once the line discounts held on them are
 * taken off, never below zero. Whole-bill and set-menu discounts are not taken off. */
export function heldLinesOwed(
  rowLines: readonly TabLine[],
  discounts: readonly PendingDiscountView[],
): Decimal {
  const takes = heldLineTakes(
    discounts,
    rowLines.map(({ id }) => id),
  );
  const owed = subtractDecimal(billGross(rowLines), sumDecimals(takes));
  return compareDecimal(owed, decimal("0")) < 0
    ? toScale(decimal("0"), MONEY_SCALE)
    : toScale(owed, MONEY_SCALE);
}

/** Whether the line discounts held on the dishes `dishes`, and on their extras among `lines`, make
 * them free. */
export function heldLinesFree(
  dishes: readonly TabLine[],
  lines: readonly TabLine[],
  discounts: readonly PendingDiscountView[],
): boolean {
  const rowLines = withExtras(dishes, lines);
  return discountsTakeWhole(
    discounts,
    rowLines.map(({ id }) => id),
    billGross(rowLines),
  );
}

/** What Discount… takes off a dish or a row of portions (`dishes`): the dish with its extras, and
 * as `extras` each extra that still costs something and the line discounts held on it
 * (`discounts`) do not already take whole, which the Discount sheet offers on its own. */
export function discountTarget(
  dishes: readonly TabLine[],
  lines: readonly TabLine[],
  name: string,
  extraName: (extra: TabLine) => string,
  ownName: (extra: TabLine) => string,
  discounts: readonly PendingDiscountView[],
): AdjustTarget {
  const offered = (extra: AdjustTarget) =>
    compareDecimal(decimal(extra.total), decimal("0")) > 0 &&
    !discountsTakeWhole(discounts, extra.lineIds ?? [extra.lineId!], extra.total);
  const dish = dishes[0]!;
  const target =
    dishes.length > 1
      ? rowAdjustTarget(dishes, lines, name, extraName)
      : lineAdjustTarget(dish, lines, name);
  const extras =
    dishes.length > 1
      ? target.extras!
      : lines
          .filter((row) => row.parentLineNo === dish.lineNo)
          .map((row) => lineAdjustTarget(row, lines, extraName(row)));
  target.extras = extras.filter(offered).map((extra) => ({
    ...extra,
    ownName: ownName(lines.find((row) => row.id === extra.lineId)!),
  }));
  return target;
}
