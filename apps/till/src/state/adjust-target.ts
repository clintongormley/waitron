import {
  MONEY_SCALE,
  type Decimal,
  compareDecimal,
  decimal,
  divideDecimal,
  grossOf,
  subtractDecimal,
  sumDecimals,
  toScale,
  type BillSetMenuState,
  type PendingDiscountView,
} from "@waitron/shared";
import { trimQuantity } from "../widgets/dish-format.js";
import { portionLineFacts } from "./portion-groups.js";
import { discountsTakeWhole, heldLineTakes } from "./discounted-whole.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { AdjustTarget } from "../widgets/adjustment-dialog.js";
import type { PartyBill } from "../api/floor-api.js";
import type { CancelAmounts, CancelPrice } from "./cancel-answers.js";
import { sentMenuDishes } from "./set-menus.js";
import type { StoredLines } from "../widgets/basket.js";
import type { WorkingOrderStore } from "./working-order.js";

export function storedListing(
  store: WorkingOrderStore,
  listing: StoredLines | null,
): StoredLines | null {
  return listing !== null && store.persisted && listing.orderId === store.id ? listing : null;
}

/** The listing, while the basket is exactly what it lists (unchanged since, and not being sent or
 * loaded again) and no pay, place or hold of it is out (`inFlight`). */
export function adjustableListing(
  store: WorkingOrderStore,
  listing: StoredLines | null,
  inFlight: boolean,
): StoredLines | null {
  const own = storedListing(store, listing);
  return own !== null &&
    !inFlight &&
    !store.dirty &&
    !store.sending &&
    !store.editsLocked &&
    own.revision === store.revision
    ? own
    : null;
}

/** The kitchen is making the line, or has made it. */
export function isStarted(line: TabLine): boolean {
  return line.state === "preparing" || line.state === "ready";
}

export function hasWholePortions(
  line: Pick<TabLine, "unitPrecision" | "countsWholePortions">,
): boolean {
  return line.unitPrecision === 0 && line.countsWholePortions !== false;
}

export function moreThanOneWholeUnit(line: TabLine): boolean {
  return hasWholePortions(line) && compareDecimal(decimal(line.quantity), decimal("1")) > 0;
}

export function tabLineGross(line: TabLine): Decimal {
  return grossOf(line.unitPriceGross, line.quantity, line.priceQuantity);
}

/** The bill's total at its prices now. */
export function billGross(
  lines: readonly TabLine[],
  gross: (line: TabLine) => Decimal = tabLineGross,
): Decimal {
  return toScale(sumDecimals(lines.map(gross)), MONEY_SCALE);
}

/** The lines among `lines` that are one of `dishes` or an extra on one, matched by line number. */
export function withExtras<T extends Pick<TabLine, "lineNo" | "parentLineNo">>(
  dishes: readonly Pick<TabLine, "lineNo">[],
  lines: readonly T[],
): T[] {
  const lineNos = new Set(dishes.map(({ lineNo }) => lineNo));
  return lines.filter((line) => lineNos.has(line.lineNo) || lineNos.has(line.parentLineNo ?? NaN));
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

/** The line's total before a give-away or a discount changed its price; its total now when none
 * has. */
export function listedGross(line: TabLine): Decimal {
  return grossOf(line.listUnitPriceGross ?? line.unitPriceGross, line.quantity, line.priceQuantity);
}

/** A dish with its extras (`lines` holds the order's rows, the dish's children among them), or an
 * extra on its own. Part of a dish can be adjusted when it is several whole units, taking each
 * unit's share of its extras; an extra is adjusted whole only, as the server allows. An extra of a
 * fired dish or with its own fired record is marked `kitchenTold`; one of a held dish whose HOLD
 * ticket was queued is not, as the till cannot see that the ticket was queued. */
export function lineAdjustTarget(
  line: TabLine,
  lines: readonly TabLine[],
  name: string,
): AdjustTarget {
  const extras = lines.filter((row) => row.parentLineNo === line.lineNo);
  const total = toScale(sumDecimals([line, ...extras].map(tabLineGross)), MONEY_SCALE);
  const isExtra = (line.parentLineNo ?? null) !== null;
  const dish = isExtra ? lines.find((row) => row.lineNo === line.parentLineNo) : undefined;
  return {
    lineId: line.id,
    name,
    quantity: trimQuantity(line.quantity),
    total,
    unitTotal:
      !isExtra && moreThanOneWholeUnit(line)
        ? divideDecimal(total, decimal(line.quantity), MONEY_SCALE)
        : null,
    started: isStarted(line) || extras.some(isStarted),
    ...((line.unitPrecision ?? 0) > 0 || (!isExtra && line.countsWholePortions === false)
      ? { weighed: true }
      : {}),
    ...(isExtra ? { extra: true } : {}),
    ...(isExtra && (line.firedAt !== null || dish?.firedAt != null) ? { kitchenTold: true } : {}),
  };
}

/** What the bill holds for a dish or a row of portions (`dishes`), each with its extras. */
export function cancelPrice(dishes: readonly TabLine[], lines: readonly TabLine[]): CancelPrice {
  return {
    totals: Object.fromEntries(
      dishes.map((dish) => [dish.id, lineAdjustTarget(dish, lines, "").total]),
    ),
    quantity: dishes.length > 1 ? String(dishes.length) : dishes[0]!.quantity,
  };
}

/** What the Cancel sheet's answers work their amounts out from, for `dishes` on `bill`. */
function cancelAmounts(
  dishes: readonly TabLine[],
  lines: readonly TabLine[],
  bill: { discounts: readonly PendingDiscountView[]; setMenus?: PartyBill["setMenus"] },
): CancelAmounts {
  return {
    price: cancelPrice(dishes, lines),
    discounts: bill.discounts,
    setMenuDishes: sentMenuDishes(bill.setMenus),
  };
}

/** The Cancel sheet's amounts for the dishes `ids` among `lines` on `bill`; none while `lines` lack
 * one of them. */
export function listedCancelAmounts(
  lines: readonly TabLine[],
  ids: readonly string[],
  bill: { discounts: readonly PendingDiscountView[]; setMenus?: PartyBill["setMenus"] },
): CancelAmounts | undefined {
  const dishes = ids.map((id) => lines.find((line) => line.id === id));
  if (!dishes.every((dish) => dish !== undefined)) return undefined;
  return cancelAmounts(dishes, lines, bill);
}

/** The Counter's Cancel sheet amounts for the dishes `ids`, from the listing the basket adjusts
 * (`adjustableListing`) and the order's discounts and set menus (`order`), only where the listing
 * and the discounts were both read at `revision`, the one the cancellation's read names. */
export function counterCancelAmounts(
  listing: StoredLines | null,
  ids: readonly string[],
  order: {
    read: { revision: number; discounts: readonly PendingDiscountView[] } | undefined;
    setMenus: BillSetMenuState | undefined;
  },
  revision: number,
): CancelAmounts | undefined {
  const { read, setMenus } = order;
  if (listing?.revision !== revision || read?.revision !== revision) return undefined;
  return listedCancelAmounts(listing.lines, ids, { discounts: read.discounts, setMenus });
}

/**
 * What the till shows as one row of identical portions (`members`, from `state/portion-groups.ts`),
 * as one target: named by its first portion with every member in `lineIds`, counted in portions so
 * the dialog offers part of it, and totalled with every member's extras. `extras` holds one target
 * per extra product, naming that extra on each member (plan D31, D34).
 */
export function rowAdjustTarget(
  members: readonly TabLine[],
  lines: readonly TabLine[],
  name: string,
  extraName: (extra: TabLine) => string = (extra) => extra.name ?? "",
): AdjustTarget {
  const dishes = [...members].sort((a, b) => a.lineNo - b.lineNo);
  const each = dishes.map((dish) => lineAdjustTarget(dish, lines, name));
  const total = toScale(sumDecimals(each.map((one) => decimal(one.total))), MONEY_SCALE);
  const count = String(dishes.length);
  const extrasOf = dishes.map((dish) =>
    lines
      .filter((row) => row.parentLineNo === dish.lineNo)
      .sort((a, b) => extraOrder(a).localeCompare(extraOrder(b))),
  );
  const extras = extrasOf[0]!.map((first, i) => {
    const standing = extrasOf.map((list) => list[i]!);
    const one = standing.map((extra) => lineAdjustTarget(extra, lines, extraName(first)));
    return {
      ...one[0]!,
      lineIds: standing.map((extra) => extra.id),
      quantity: trimQuantity(sumDecimals(standing.map((extra) => decimal(extra.quantity)))),
      total: toScale(sumDecimals(one.map((target) => decimal(target.total))), MONEY_SCALE),
      started: one.some((target) => target.started === true),
    };
  });
  return {
    ...each[0]!,
    lineIds: dishes.map((dish) => dish.id),
    quantity: count,
    total,
    unitTotal: divideDecimal(total, decimal(count), MONEY_SCALE),
    started: each.some((one) => one.started === true),
    extras,
  };
}

/** The order identical portions' extras are paired in: every fact their grouping compares, so the
 * n-th extra of each portion is the same extra. */
function extraOrder(extra: TabLine): string {
  return JSON.stringify(portionLineFacts(extra));
}
