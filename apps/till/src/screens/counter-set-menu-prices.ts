import { centsToDecimal, sumDecimals, type BillSetMenuState } from "@waitron/shared";
import { portionWireLines } from "../state/counter-portion-rows.js";
import { savedOrderTotal } from "../state/bill-total.js";
import { draftSetMenuUnitPrice } from "../state/draft-layout.js";
import { lineGross } from "../state/order-line.js";
import { menusWithCopies, sentMenuDishes } from "../state/set-menus.js";
import { together, type CoursePrice } from "../state/table-set-menu-bill.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";

export function counterSetMenuPrices(bill: BillSetMenuState | undefined, store: WorkingOrderStore) {
  const lines = store.lines;
  const hasSetMenus =
    (bill?.setMenus.length ?? 0) > 0 || lines.some((line) => line.setMenuId !== undefined);
  if (!hasSetMenus) return { hasSetMenus };

  const saved = sentMenuDishes(bill);
  const placement = (line: OrderLine) =>
    line.workingOrderLineId === undefined ? undefined : saved.get(line.workingOrderLineId);
  const placedPrice = (line: OrderLine) => placement(line)?.price;
  const coursePrices = new Map<OrderLine, CoursePrice>();
  const ungroupedPrice = (line: (typeof lines)[number]) =>
    line.workingOrderLineId === undefined
      ? draftSetMenuUnitPrice(line.product)
      : line.product.unitPrice;
  const menuPrices = (bill === undefined ? [] : menusWithCopies(bill)).map(({ copy }) =>
    centsToDecimal(copy.priceCents),
  );
  function priceOf(line: OrderLine): CoursePrice {
    const placed = placement(line);
    if (placed === undefined && line.setMenuId === undefined)
      return { amount: lineGross(line), covered: false };
    const unitPrice = placed?.price ?? ungroupedPrice(line);
    const amount = lineGross({ ...line, product: { ...line.product, unitPrice } });
    return placed ? { amount, covered: true, names: [placed.name] } : { amount, covered: false };
  }
  const linePrices = lines.map((line) => {
    const price =
      line.portionLineIds === undefined
        ? priceOf(line)
        : together(
            portionWireLines(line, { quantity: line.quantity }).map(
              ({ quantity, workingOrderLineId }) =>
                priceOf({ ...line, quantity, workingOrderLineId }),
            ),
          );
    if (price.covered || price.partly) coursePrices.set(line, price);
    return price.amount;
  });
  return {
    hasSetMenus,
    placedPrice,
    coursePrices,
    ungroupedPrice,
    total: savedOrderTotal(sumDecimals([...menuPrices, ...linePrices]), store.boxTotal, store),
  };
}
