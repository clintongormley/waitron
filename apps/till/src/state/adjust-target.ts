import {
  MONEY_SCALE,
  type Decimal,
  compareDecimal,
  decimal,
  divideDecimal,
  grossOf,
  sumDecimals,
  toScale,
  type BillSetMenuState,
  type PendingDiscountView,
} from "@waitron/shared";
import { trimQuantity } from "../widgets/dish-format.js";
import { portionLineFacts } from "./portion-groups.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { CancellationContext } from "../api/line-cancel-types.js";
import type { AdjustmentAction } from "../api/payments-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { CancelAmounts, CancelPrice } from "./cancel-answers.js";
import { sentMenuDishes } from "./set-menus.js";
import type { StoredLines } from "../widgets/basket.js";
import type { WorkingOrderStore } from "./working-order.js";

export type AdjustKind = "cancel" | "comp" | "discount";

/** What an adjustment acts on. */
export interface AdjustTarget {
  /** The dish or the extra; null for the whole bill. */
  lineId: string | null;
  /** Every portion line of a row the till shows as one, or that row's lines of one extra product;
   * `lineId` first. Absent on a single line. */
  lineIds?: string[];
  name: string;
  /** An extra's own name, without its dish's, where words already name the dish. */
  ownName?: string;
  /** Its quantity as shown; null for the bill. */
  quantity: string | null;
  /** What the action can take off: the dish with its extras, the extra, or the whole bill. */
  total: string;
  /** One unit's price, with its share of any extras, when the dish is several whole units the
   * action may take part of; null when only the whole of it can be adjusted (a weighed dish, or an
   * extra). */
  unitTotal: string | null;
  extras?: AdjustTarget[];
  started?: boolean;
  /** Sold by weight, which the server refuses to comp in part. */
  weighed?: boolean;
  /** An extra of a dish, adjusted on its own. */
  extra?: boolean;
  /** An extra's dish's line, where the basket drew the extra's Cancel. */
  dishLineId?: string;
  /** A set menu, which its words name without a count. */
  setMenu?: boolean;
  /** An extra of a dish the kitchen has been sent, so cancelling it tells the kitchen. */
  kitchenTold?: boolean;
}

/** The person's choices, which the app asks the server about and then applies. */
export interface AdjustmentChoice {
  action: AdjustmentAction;
  lineId?: string;
  lineIds?: string[];
  reasonId: string;
  note: string | null;
  quantity?: string;
  percentBp?: number;
  amount?: string;
}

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
export function isStarted(line: Pick<TabLine, "state">): boolean {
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

/** The line's total before a give-away or a discount changed its price; its total now when none
 * has. */
export function listedGross(line: TabLine): Decimal {
  return grossOf(line.listUnitPriceGross ?? line.unitPriceGross, line.quantity, line.priceQuantity);
}

/** A dish with its extras (`lines` holds the order's rows, the dish's children among them), or an
 * extra on its own. Part of a dish can be adjusted when it is several whole units, taking each
 * unit's share of its extras; an extra is adjusted whole only, as the server allows. An extra of a
 * fired dish or with its own fired record is marked `kitchenTold`. The cancellation read also
 * identifies held work sent to a printer. An extra whose own
 * kitchen `state` is null (one made with its dish) takes its dish's started mark. */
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
    started:
      isStarted(line) ||
      extras.some(isStarted) ||
      (dish !== undefined && line.state === null && isStarted(dish)),
    ...((line.unitPrecision ?? 0) > 0 || (!isExtra && line.countsWholePortions === false)
      ? { weighed: true }
      : {}),
    ...(isExtra ? { extra: true } : {}),
    ...(isExtra && (line.firedAt !== null || dish?.firedAt != null) ? { kitchenTold: true } : {}),
  };
}

/** An extra's `started` and `kitchenTold` marks, as {@link lineAdjustTarget} gives them, from the
 * box's cancellation read of its dish `dishLineId`, which lists the extra `extraLineId` too. */
export function extraKitchenMarks(
  context: CancellationContext,
  extraLineId: string,
  dishLineId: string,
): Pick<AdjustTarget, "started" | "kitchenTold"> {
  const own = context.components.filter((row) => row.lineId === extraLineId);
  const dish = context.components.filter((row) => row.lineId === dishLineId);
  const ownState = own.some((row) => row.state !== null);
  return {
    started: own.some(isStarted) || (!ownState && dish.some(isStarted)),
    kitchenTold: [...own, ...dish].some(
      (row) => row.firedAt !== null || row.holdPaperQueued === true,
    ),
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
 * part of it can be adjusted, and totalled with every member's extras. `extras` holds one target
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
  const extrasOf = pairedExtras(dishes, lines);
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

/** Each of `dishes`' extras among `lines`, in the order identical portions' extras pair in. */
function pairedExtras(dishes: readonly TabLine[], lines: readonly TabLine[]): TabLine[][] {
  return dishes.map((dish) =>
    lines
      .filter((row) => row.parentLineNo === dish.lineNo)
      .sort((a, b) => extraOrder(a).localeCompare(extraOrder(b))),
  );
}

/** The order identical portions' extras are paired in: every fact their grouping compares, so the
 * n-th extra of each portion is the same extra. */
function extraOrder(extra: TabLine): string {
  return JSON.stringify(portionLineFacts(extra));
}
