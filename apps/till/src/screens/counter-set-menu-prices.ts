import {
  centsToDecimal,
  formatMoney,
  sumDecimals,
  type BillSetMenuState,
  type Decimal,
} from "@waitron/shared";
import { currentLocale } from "../i18n/t.js";
import { savedOrderTotal } from "../state/bill-total.js";
import { draftLinePrice, draftSetMenuUnitPrice } from "../state/draft-layout.js";
import { lineGross } from "../state/order-line.js";
import { menusWithCopies, sentMenuDishes } from "../state/set-menus.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";

export function counterSetMenuPrices(bill: BillSetMenuState | undefined, store: WorkingOrderStore) {
  const lines = store.lines;
  const hasSetMenus =
    (bill?.setMenus.length ?? 0) > 0 || lines.some((line) => line.setMenuId !== undefined);
  if (!hasSetMenus) return { hasSetMenus };

  const saved = sentMenuDishes(bill);
  const placedPrice = (line: (typeof lines)[number]) =>
    line.workingOrderLineId === undefined ? undefined : saved.get(line.workingOrderLineId)?.price;
  const ungroupedPrice = (line: (typeof lines)[number]) =>
    line.workingOrderLineId === undefined
      ? draftSetMenuUnitPrice(line.product)
      : line.product.unitPrice;
  const menuPrices = (bill === undefined ? [] : menusWithCopies(bill)).map(({ copy }) =>
    centsToDecimal(copy.priceCents),
  );
  const coursePrices = new Map<OrderLine, CoursePrice>();
  const linePrices = lines.map((line) => {
    const unitPrice =
      line.setMenuId === undefined ? undefined : (placedPrice(line) ?? ungroupedPrice(line));
    const amount =
      unitPrice === undefined
        ? lineGross(line)
        : lineGross({ ...line, product: { ...line.product, unitPrice } });
    // Raising the count can keep a saved id without a placement for the extra dish.
    const count = Number(line.quantity);
    const ids = line.portionLineIds?.slice(0, count) ?? [line.workingOrderLineId];
    const names = new Set<string>();
    let placed = 0;
    for (const id of ids) {
      const dish = id === undefined ? undefined : saved.get(id);
      if (!dish) continue;
      placed++;
      names.add(dish.name);
    }
    if (placed > 0)
      coursePrices.set(line, { amount, covered: placed === count, names: [...names] });
    return amount;
  });
  return {
    hasSetMenus,
    placedPrice,
    coursePrices,
    ungroupedPrice,
    total: savedOrderTotal(sumDecimals([...menuPrices, ...linePrices]), store.boxTotal, store),
  };
}

/** What the menu's foot shows for `lines`: `total` where they are the whole order, of `count`. */
export function menuAmountOf(
  lines: readonly OrderLine[],
  placedPrice: Parameters<typeof draftLinePrice>[1],
  count: number,
  total: Decimal,
): string {
  const amount =
    lines.length === count
      ? total
      : sumDecimals(lines.map((line) => draftLinePrice(line, placedPrice)));
  return formatMoney(amount, currentLocale());
}
