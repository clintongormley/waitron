import {
  indexDocument,
  type DocumentMember,
  type HomeIndex,
  type SectionStep,
} from "@waitron/shared";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import type { OrderingCopy } from "../state/set-menus.js";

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

export function pricedTiles(
  index: MenuIndex,
  menu: TillZoneMenu,
  browser: {
    menus: readonly TillZoneMenu[];
    servedProducts: TillProduct[];
    unfilteredServedProducts?: TillProduct[];
  },
): MenuIndex {
  const mainId =
    menu.endedPeriodName !== null
      ? menu.endedMainMenuId
      : browser.menus.find((row) => row.orderable && row.isDefault && row.audience === "customer")
          ?.id;
  if (!mainId || menu.id === mainId) return index;
  const products = new Map(index.products);
  const visible = new Map(
    browser.servedProducts.filter((row) => row.menuId === mainId).map((row) => [row.id, row]),
  );
  for (const offer of browser.unfilteredServedProducts ?? browser.servedProducts) {
    if (offer.menuId !== mainId) continue;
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
  return { ...index, products };
}
