import type { PricedTabRound } from "./working-order-open.js";
import type { GroupingLine } from "@waitron/orders-sales/set-menu-grouping-plan.js";

export function groupingLine(
  row: PricedTabRound["rows"][number],
  context: PricedTabRound["lineContexts"][number],
  offers: ReadonlyMap<string, PricedTabRound["offers"]["offers"][number]>,
  creditedTo: string | null,
): GroupingLine {
  const offer = context.setMenuOffer?.offer ?? offers.get(context.menuItemId)!;
  const parent = row.parentLineId == null;
  const productId = row.productId ?? null;
  return {
    id: row.id!,
    lineNo: row.lineNo,
    parentLineId: row.parentLineId ?? null,
    listedProductId: parent ? offer.productId : productId,
    listedVariantId: parent && productId !== offer.productId ? productId : null,
    countsAsCourseId: row.countsAsCourseId ?? null,
    menuItemId: context.menuItemId,
    soldByMeasure:
      parent && (offer.variants.find(({ id }) => id === productId) ?? offer).unit.measure === true,
    quantity: row.quantity,
    listUnitPriceGross: null,
    unitPriceGross: row.unitPriceGross,
    lineTotal: row.lineTotal,
    aLaCarteUnitPrice: row.aLaCarteUnitPrice ?? null,
    creditedTo,
    setMenuRole: null,
    setMenuId: context.setMenuId ?? null,
    setMenuVersionId: null,
    setMenuLineId: null,
    setMenuPlace: null,
  };
}
