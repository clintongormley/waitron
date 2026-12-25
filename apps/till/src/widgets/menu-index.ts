import {
  indexDocument,
  type DocumentMember,
  type HomeIndex,
  type SectionStep,
} from "@waitron/shared";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import { refreshProductDeclarations } from "../state/menu-refresh.js";
import { pricingMenu } from "../state/zone-offer-index.js";
import { visibleProducts, type MenuFilters } from "../menu-filter.js";
import type { OfferedMenu } from "../state/ended-menus.js";
import type { OrderLine } from "../state/working-order.js";
import type { OrderingCopy } from "../state/set-menus.js";
import { productUnit } from "./product-name.js";

export type SectionNode = Extract<DocumentMember, { kind: "section" }>;

export type MenuIndex = HomeIndex<TillProduct>;

export function listsSetMenu(members: readonly DocumentMember[], id: string): boolean {
  return members.some((member) =>
    member.kind === "set_menu"
      ? member.menuId === id
      : member.kind === "section" && listsSetMenu(member.members, id),
  );
}

export type SearchResult =
  | { kind: "product"; product: TillProduct }
  | { kind: "set_menu"; row: OrderingCopy }
  | { kind: "section"; section: SectionNode; path: SectionStep[]; disabled: boolean };

/**
 * A product member whose offer is not among `products` is left out, and so is one not sold
 * separately, which is ordered only as an extra on another dish, and a section left with nothing
 * to order. Staff only is shown: every till screen is staff's.
 */
export function indexMenu(
  menu: TillZoneMenu,
  products: TillProduct[],
  copies: readonly OrderingCopy[] = [],
): MenuIndex {
  const offers = new Map(
    products
      .filter((product) => product.ordering !== "not_sold_separately")
      .map((product) => [product.menuItemId, product]),
  );
  return indexDocument(
    menu.structure.members,
    (id) => offers.get(id),
    (id) => copies.some(({ copy }) => copy.menuId === id),
  );
}

export function withOtherSizes(first: TillProduct, other: TillProduct): TillProduct {
  const sizes = first.variants ?? [];
  const extra = other.variants?.filter((size) => !sizes.some((row) => row.id === size.id));
  if (!extra?.length) return first;
  return {
    ...first,
    variants: [...sizes, ...extra.map((size) => ({ ...size, sizeOffer: size.sizeOffer ?? other }))],
  };
}

export interface SizeZone {
  products: readonly TillProduct[];
  menus: readonly Pick<
    OfferedMenu,
    "id" | "orderable" | "isDefault" | "audience" | "endedPeriodName" | "pricingMenuId" | "stopped"
  >[];
}

export function pricingProducts({ products, menus }: SizeZone): TillProduct[] {
  return [...products, ...menus.flatMap((menu) => menu.stopped ?? [])];
}

export function editableSizes(line: OrderLine, zone?: SizeZone): TillProduct {
  const { product } = line;
  if (
    !zone ||
    !product.variantId ||
    product.variants?.length === 0 ||
    line.setMenuId !== undefined ||
    line.workingOrderLineId !== undefined
  )
    return product;
  const source = zone.menus.find((menu) => menu.id === product.menuId);
  if (!source) return product;
  const main = pricingMenu(zone.menus, source);
  const offers = pricingProducts(zone).filter(
    (row) =>
      row.id === product.id &&
      row.ordering !== "not_sold_separately" &&
      zone.menus.some(
        (menu) =>
          menu.id === row.menuId &&
          (menu.orderable ||
            (source.endedPeriodName != null && menu.endedPeriodName === source.endedPeriodName)) &&
          pricingMenu(zone.menus, menu) === main,
      ),
  );
  const own = offers.find((row) => row.menuItemId === product.menuItemId);
  if (!own?.variants?.some((size) => size.id === product.variantId)) return product;
  const preferred = offers.find((row) => row.menuId === main) ?? own;
  return [preferred, own, ...offers].reduce<TillProduct>(withOtherSizes, {
    ...product,
    variants: [],
  });
}

/** What an open options sheet shows after a menu update. Its line can have moved to another unit,
 * and an amount typed for the line's own size is saved in the line's unit. */
export function refreshedSizes(
  shown: TillProduct,
  line: OrderLine,
  zone: SizeZone | undefined,
): TillProduct {
  return productUnit(shown).id === productUnit(line.product).id
    ? refreshProductDeclarations(shown, line.product, zone?.products)
    : editableSizes(line, zone);
}

export function pricedTiles(
  index: MenuIndex,
  menu: TillZoneMenu,
  browser: {
    menus: readonly TillZoneMenu[];
    filters: MenuFilters;
    pricingProducts?: TillProduct[];
    servedProducts: TillProduct[];
    unfilteredServedProducts?: TillProduct[];
  },
): MenuIndex {
  const mainId = pricingMenu(browser.menus, menu);
  if (!mainId || menu.id === mainId) return index;
  return {
    ...index,
    products: pricedProducts(
      index.products,
      mainId,
      browser.pricingProducts
        ? visibleProducts(browser.pricingProducts, "", browser.filters)
        : browser.servedProducts,
      browser.pricingProducts ?? browser.unfilteredServedProducts,
    ),
  };
}

export function pricedProducts(
  input: ReadonlyMap<string, TillProduct>,
  mainId: string,
  served: TillProduct[],
  all = served,
) {
  const products = new Map(input);
  const visible = new Map(
    served
      .filter((row) => row.menuId === mainId && row.ordering !== "not_sold_separately")
      .map((row) => [row.id, row]),
  );
  for (const offer of all) {
    if (offer.menuId !== mainId || offer.ordering === "not_sold_separately") continue;
    const tile = products.get(offer.id);
    if (!tile) continue;
    const match = visible.get(offer.id);
    if (!tile.variants?.length && !offer.variants?.length) {
      if (match) products.set(offer.id, match);
      else products.delete(offer.id);
    } else if (tile.variants?.length && offer.variants?.length) {
      const variants = tile.variants.flatMap((size) => {
        if (!offer.variants!.some((row) => row.id === size.id)) return [size];
        const sold = match?.variants?.find((row) => row.id === size.id);
        return sold ? [{ ...sold, sizeOffer: match }] : [];
      });
      if (variants.length) products.set(offer.id, { ...tile, variants });
      else products.delete(offer.id);
    }
  }
  return products;
}
