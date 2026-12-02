import type { ServedSetMenuCopy, ServedSetMenuOffer } from "@waitron/shared";
import {
  activeFilterCount,
  EMPTY_MENU_FILTERS,
  visibleProducts,
  type MenuFilters,
} from "../menu-filter.js";
import { menuOfferToTillProduct, type TillProduct } from "../api/menu-api.js";
import { refreshProductDeclarations } from "../state/menu-refresh.js";
import { setMenuLineOf, type OrderingCopy, type OwnSetMenuOffers } from "../state/set-menus.js";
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

/** `product` with the declarations its own set menu holds for it now, which a menu correction can
 * change after the folder's copy was drawn. */
export function withOwnDeclarations(
  product: TillProduct,
  setMenuId: string,
  own: OwnSetMenuOffers | undefined,
): TillProduct {
  const offer = own?.(setMenuLineOf({ product, setMenuId }));
  return refreshProductDeclarations(product, offer && menuOfferToTillProduct(offer));
}

/** The dish a tap on the choice adds, through {@link filteredDish}; the folder draws each choice's
 * button from this same call. */
export function setMenuChoice(
  pick: PickSetMenuDishDetail,
  filters: MenuFilters,
  own?: OwnSetMenuOffers,
): TillProduct | undefined {
  return filteredDish(withOwnDeclarations(setMenuProduct(pick), pick.setMenuId, own), filters);
}

export function setMenuChoiceState(choice: TillProduct | undefined): SetMenuChoiceState {
  if (choice === undefined) return "filtered_out";
  return hasSomethingToSell(choice) ? "pickable" : "sold_out";
}

/** The courses `choice` can still be picked for: each sellable size's own, or the dish's when it
 * has no sizes. A size can count toward a different course from the line the folder shows it under. */
function coursesLeft(
  offer: ServedSetMenuOffer,
  choice: TillProduct | undefined,
): (string | null)[] {
  if (choice === undefined || !hasSomethingToSell(choice)) return [];
  const sizes = choice.variants ?? [];
  if (sizes.length === 0) return [offer.countsAsCourseId];
  return sizes
    .filter((size) => size.available)
    .map((size) => offer.variantCountsAs[size.id] ?? null);
}

/** False when the filter leaves a line that something on sale could fill with nothing that can. */
export function setMenuAllowed({ copy, versionId }: OrderingCopy, filters: MenuFilters): boolean {
  if (activeFilterCount(filters) === 0) return true;
  const portions = copy.offers.filter((offer) => !offer.unit.measure);
  const courses = (under: MenuFilters) =>
    new Set(
      portions.flatMap((offer) =>
        coursesLeft(offer, setMenuChoice({ setMenuId: copy.menuId, versionId, offer }, under)),
      ),
    );
  const before = courses(EMPTY_MENU_FILTERS);
  const after = courses(filters);
  return copy.terms.lines.every(
    ({ courseIds }) =>
      !courseIds.some((id) => before.has(id)) || courseIds.some((id) => after.has(id)),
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
