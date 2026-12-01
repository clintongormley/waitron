import type { ServedSetMenuCopy, ServedSetMenuOffer } from "@waitron/shared";
import { activeFilterCount, visibleProducts, type MenuFilters } from "../menu-filter.js";
import type { OrderingCopy } from "../state/set-menus.js";
import { setMenuProduct } from "./product-pick.js";

/** Each of the copy's lines with its portion dishes: a dish goes under the first line naming its
 * course or one of its variants' courses. A dish sold by measure is left out. */
export function setMenuCourseOffers(copy: ServedSetMenuCopy): ServedSetMenuOffer[][] {
  const groups = copy.terms.lines.map(() => [] as ServedSetMenuOffer[]);
  for (const offer of copy.offers) {
    if (offer.unit.measure) continue;
    const courses = [
      ...(offer.countsAsCourseId === null ? [] : [offer.countsAsCourseId]),
      ...offer.variants.map((variant) => offer.variantCountsAs[variant.id]),
    ];
    const first = copy.terms.lines.findIndex(({ courseIds }) =>
      courseIds.some((id) => courses.includes(id)),
    );
    if (first !== -1) groups[first]!.push(offer);
  }
  return groups;
}

/** Judged as the dish the till adds when it is picked, so the dish tiles' rules apply. */
export function setMenuChoiceAllowed(
  setMenuId: string,
  versionId: string,
  offer: ServedSetMenuOffer,
  filters: MenuFilters,
): boolean {
  const product = setMenuProduct({ setMenuId, versionId, offer });
  return visibleProducts([product], "", filters).length > 0;
}

/** False when the filter leaves a line that had dishes with none. */
export function setMenuAllowed({ copy, versionId }: OrderingCopy, filters: MenuFilters): boolean {
  if (activeFilterCount(filters) === 0) return true;
  return setMenuCourseOffers(copy).every(
    (offers) =>
      offers.length === 0 ||
      offers.some((offer) => setMenuChoiceAllowed(copy.menuId, versionId, offer, filters)),
  );
}

/** The copies {@link setMenuAllowed} keeps, answering the same array while asked with the same
 * two inputs: the menu browser re-indexes its menu whenever it is handed a new array. */
export function memoAllowedSetMenus(): (
  copies: readonly OrderingCopy[],
  filters: MenuFilters,
) => readonly OrderingCopy[] {
  let last:
    | { copies: readonly OrderingCopy[]; filters: MenuFilters; result: readonly OrderingCopy[] }
    | undefined;
  return (copies, filters) => {
    if (last?.copies === copies && last.filters === filters) return last.result;
    const allowed = copies.filter((row) => setMenuAllowed(row, filters));
    last = { copies, filters, result: allowed.length === copies.length ? copies : allowed };
    return last.result;
  };
}
