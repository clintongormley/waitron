import { foldForSearch, type NameSearch } from "@waitron/shared";
import type { OfferedMenu } from "../state/ended-menus.js";
import type { LastOrders } from "../state/last-orders.js";
import { orderableMenus, visibleProducts, type MenuFilters } from "../menu-filter.js";
import { pricingMenu } from "../state/zone-offer-index.js";
import { pricedProducts, withOtherSizes, type SearchResult } from "./menu-index.js";
import { productName } from "./product-name.js";

/** The heading over a menu's search results: an ended menu goes under its period's name. */
export function resultsHeading(menu: OfferedMenu): string {
  return menu.periodName ?? menu.name;
}

/** The menus search reads: each orderable one, then each ended menu no longer offered whose
 * stopped dishes search alone shows. */
export function searchedMenus(menus: readonly OfferedMenu[]): OfferedMenu[] {
  return [
    ...orderableMenus(menus),
    ...menus.filter((menu) => !menu.orderable && menu.stopped !== undefined),
  ];
}

/** An ended menu's stopped dishes that pass the filters and match the search; the grid leaves them
 * out, so only search finds them. */
export function stoppedResults(
  menu: OfferedMenu,
  menus: readonly OfferedMenu[],
  filters: MenuFilters,
  search: NameSearch,
): SearchResult[] {
  if (menu.stopped === undefined || menu.stopped.length === 0) return [];
  const main = pricingMenu(menus, menu);
  let rows = visibleProducts([...menu.stopped], "", filters);
  if (main && main !== menu.id) {
    const stopped = [...(menus.find((row) => row.id === main)?.stopped ?? [])];
    rows = [
      ...pricedProducts(
        new Map(rows.map((row) => [row.id, row])),
        main,
        visibleProducts(stopped, "", filters),
        stopped,
      ).values(),
    ];
  }
  return search(
    rows.map((product): [SearchResult, string] => [
      { kind: "product", product },
      foldForSearch(productName(product)),
    ]),
  );
}

/** A heading of search results over other menus: a menu of its own, or an ended period. */
export interface ResultGroup {
  heading: string;
  menuId?: string;
  period?: string;
  menus: OfferedMenu[];
}

/**
 * Each menu not ended under its own name, then each ended period, its menus under one heading with
 * its name, in the order the last orders list them; a menu they do not list follows in the order
 * given.
 */
export function resultGroups(
  menus: readonly OfferedMenu[],
  lastOrders: LastOrders | undefined,
): ResultGroup[] {
  const listed = lastOrders?.answer.menus.map(({ menuId }) => menuId) ?? [];
  const rank = (menu: OfferedMenu) => {
    const at = listed.indexOf(menu.id);
    return at === -1 ? listed.length : at;
  };
  const periods = new Map<string, OfferedMenu[]>();
  for (const menu of [...menus]
    .filter((each) => each.periodName !== undefined)
    .sort((a, b) => rank(a) - rank(b)))
    periods.set(menu.periodName!, [...(periods.get(menu.periodName!) ?? []), menu]);
  return [
    ...menus
      .filter((menu) => menu.periodName === undefined)
      .map((menu) => ({ heading: menu.name, menuId: menu.id, menus: [menu] })),
    ...[...periods].map(([period, grouped]) => ({ heading: period, period, menus: grouped })),
  ];
}

export function resultKey(result: SearchResult): string {
  if (result.kind === "product") return `product:${result.product.productId ?? result.product.id}`;
  if (result.kind === "section") return `section:${result.section.sectionId}`;
  return `set_menu:${result.row.copy.menuId}`;
}

/** `results` less each dish, section or set menu an earlier menu under the same heading showed,
 * as `shown` records them; one menu's own copies of a section all show. */
export function unseenResults(results: SearchResult[], shown: Set<string>): SearchResult[] {
  const unseen = results.filter((result) => !shown.has(resultKey(result)));
  for (const result of results) shown.add(resultKey(result));
  return unseen;
}

/** Combine current offers before drawing the first hit. Ended periods keep their own groups. */
export function combineDishes(
  open: SearchResult[],
  menus: OfferedMenu[],
  allMenus: readonly OfferedMenu[],
  matches: (menu: OfferedMenu) => SearchResult[],
  filters: MenuFilters,
  search: NameSearch,
): Map<OfferedMenu, SearchResult[]> {
  const dishes = new Map<string, Extract<SearchResult, { kind: "product" }>>();
  const main = pricingMenu(menus);
  function first(hit: SearchResult): boolean {
    if (hit.kind !== "product") return true;
    const { product } = hit;
    const earlier = dishes.get(product.id);
    if (!earlier) {
      dishes.set(product.id, hit);
      return true;
    }
    const sizes = earlier.product.variants ?? [];
    if (Boolean(sizes.length) !== Boolean(product.variants?.length)) {
      if (main !== undefined && product.menuId === main) earlier.product = product;
      return false;
    }
    earlier.product = withOtherSizes(earlier.product, product);
    return false;
  }
  open.forEach(first);
  return new Map(
    menus.map((menu) => {
      const hits = menu.orderable ? matches(menu) : [];
      hits.push(...stoppedResults(menu, allMenus, filters, search));
      return [menu, menu.periodName === undefined ? hits.filter(first) : hits];
    }),
  );
}
