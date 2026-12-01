import type { ServedSetMenuCopy, ServedSetMenuOffer } from "@waitron/shared";
import {
  activeFilterCount,
  EMPTY_MENU_FILTERS,
  visibleProducts,
  type MenuFilters,
} from "../menu-filter.js";
import type { TillProduct } from "../api/menu-api.js";
import type { OrderingCopy } from "../state/set-menus.js";
import type { PickSetMenuDishDetail } from "./set-menu-folder.js";
import { hasSomethingToSell, setMenuProduct } from "./product-pick.js";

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

export type SetMenuChoiceState = "pickable" | "sold_out" | "filtered_out";

/** The dish with only the sizes the filter allows; undefined when the filter rules it out. */
export function filteredDish(product: TillProduct, filters: MenuFilters): TillProduct | undefined {
  return visibleProducts([product], "", filters)[0];
}

/** The choice as the folder's copy declares it, through {@link filteredDish}. */
export function filteredSetMenuChoice(
  pick: PickSetMenuDishDetail,
  filters: MenuFilters,
): TillProduct | undefined {
  return filteredDish(setMenuProduct(pick), filters);
}

export function setMenuChoiceState(choice: TillProduct | undefined): SetMenuChoiceState {
  if (choice === undefined) return "filtered_out";
  return hasSomethingToSell(choice) ? "pickable" : "sold_out";
}

/** False when the filter leaves a line that had a choice to pick with none. */
export function setMenuAllowed({ copy, versionId }: OrderingCopy, filters: MenuFilters): boolean {
  if (activeFilterCount(filters) === 0) return true;
  const pickable = (offer: ServedSetMenuOffer, under: MenuFilters) =>
    setMenuChoiceState(
      filteredSetMenuChoice({ setMenuId: copy.menuId, versionId, offer }, under),
    ) === "pickable";
  return setMenuCourseOffers(copy).every(
    (offers) =>
      !offers.some((offer) => pickable(offer, EMPTY_MENU_FILTERS)) ||
      offers.some((offer) => pickable(offer, filters)),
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
