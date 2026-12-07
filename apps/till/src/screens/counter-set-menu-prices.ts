import { centsToDecimal, sumDecimals, type BillSetMenuState } from "@waitron/shared";
import { savedOrderTotal } from "../state/bill-total.js";
import { draftSetMenuUnitPrice } from "../state/draft-layout.js";
import { lineGross } from "../state/order-line.js";
import { menusWithCopies, sentMenuDishes } from "../state/set-menus.js";
import type { WorkingOrderStore } from "../state/working-order.js";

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
  const linePrices = lines.map((line) => {
    if (line.setMenuId === undefined) return lineGross(line);
    const unitPrice = placedPrice(line) ?? ungroupedPrice(line);
    return lineGross({ ...line, product: { ...line.product, unitPrice } });
  });
  return {
    hasSetMenus,
    placedPrice,
    ungroupedPrice,
    total: savedOrderTotal(sumDecimals([...menuPrices, ...linePrices]), store.boxTotal, store),
  };
}
