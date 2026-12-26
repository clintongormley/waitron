import type { FrozenOffer, LiveOffer, ProductAllergens } from "@waitron/shared";

type Extra = { listId: string; productId: string };
type Offer = { ordering?: string } & Pick<
  LiveOffer,
  "id" | "menuId" | "productId" | "available" | "allergens"
> & {
    variants: readonly Pick<LiveOffer["variants"][number], "id" | "available" | "allergens">[];
    offeredModifiers: readonly (
      | { kind: "options" }
      | {
          kind: "extras";
          id: string;
          items: readonly { productId: string; addAllergens: ProductAllergens | null }[];
        }
    )[];
  };

function declarations(value: ProductAllergens | null | undefined) {
  if (value == null) return value;
  return JSON.stringify(
    Object.keys(value)
      .sort()
      .map((code) => [code, value[code]!.kinds?.slice().sort()]),
  );
}

function extraAllergens(offer: Offer | FrozenOffer, extra: Extra) {
  for (const list of offer.offeredModifiers) {
    if (list.kind === "extras" && list.id === extra.listId)
      return declarations(
        list.items.find((item) => item.productId === extra.productId)?.addAllergens,
      );
  }
}

export function placementOffer(
  source: Offer | FrozenOffer,
  variantId: string | null,
  extras: readonly Extra[],
  offers: readonly Offer[],
  versions: ReadonlyMap<string, string>,
  orderable: Pick<ReadonlySet<string>, "has"> = versions,
  mainMenuId?: string,
) {
  const variant = (offer: Offer | FrozenOffer) =>
    offer.variants.find((entry) => entry.id === variantId);
  const main =
    mainMenuId &&
    offers.find(
      (offer) =>
        offer.menuId === mainMenuId &&
        offer.ordering !== "not_sold_separately" &&
        offer.productId === source.productId &&
        (variantId === null ? offer.variants.length === 0 : variant(offer) !== undefined),
    );
  const original = offers.find((offer) => offer.id === source.id && versions.has(offer.menuId));
  if (original && (!main || original.menuId === mainMenuId))
    return { menuItemId: original.id, menuVersionId: versions.get(original.menuId)! };
  const candidates = (main ? [main] : offers).filter(
    (offer) =>
      offer.productId === source.productId &&
      offer.ordering !== "not_sold_separately" &&
      offer.available &&
      orderable.has(offer.menuId) &&
      (variantId === null ||
        offer.variants.some((entry) => entry.id === variantId && entry.available)),
  );
  if (candidates.length > 1) return "ambiguous";
  const match = candidates[0];
  if (!match) return "missing";
  return checkedOffer(source, variantId, extras, match, versions.get(match.menuId)!);
}

export function placementSetOffer(
  source: Offer | FrozenOffer,
  variantId: string | null,
  extras: readonly Extra[],
  match: Offer | undefined,
  versionId: string | undefined,
) {
  if (!match || !versionId || match.id !== source.id || match.productId !== source.productId)
    return "missing";
  const variant = match.variants.find((entry) => entry.id === variantId);
  if (variantId === null ? match.variants.length !== 0 : !variant) return "missing";
  if (!match.available || variant?.available === false) return "unavailable";
  return checkedOffer(source, variantId, extras, match, versionId);
}

function checkedOffer(
  source: Offer | FrozenOffer,
  variantId: string | null,
  extras: readonly Extra[],
  match: Offer,
  menuVersionId: string,
) {
  const variant = (offer: Offer | FrozenOffer) =>
    offer.variants.find((entry) => entry.id === variantId);
  for (const extra of extras) {
    if (extraAllergens(match, extra) === undefined) return { missingExtra: extra.productId };
  }
  if (
    declarations(source.allergens) !== declarations(match.allergens) ||
    declarations(variant(source)?.allergens) !== declarations(variant(match)?.allergens) ||
    extras.some((extra) => extraAllergens(source, extra) !== extraAllergens(match, extra))
  )
    return "allergens";
  return { menuItemId: match.id, menuVersionId };
}

export const offeredKey = (productId: string, variantId: string | null): string =>
  `${productId}:${variantId ?? ""}`;

export function mainMenuOffers<
  T extends {
    ordering?: string;
    menuId: string;
    productId: string;
    variants: readonly { id: string }[];
  },
>(offers: readonly T[]) {
  const byMenu = new Map<string, Map<string, T>>();
  for (const offer of offers) {
    if (offer.ordering === "not_sold_separately") continue;
    const entries = byMenu.get(offer.menuId) ?? new Map<string, T>();
    byMenu.set(offer.menuId, entries);
    if (offer.variants.length === 0) entries.set(offeredKey(offer.productId, null), offer);
    for (const variant of offer.variants)
      entries.set(offeredKey(offer.productId, variant.id), offer);
  }
  return (menuId: string | null, offer: T, variantId: string | null) =>
    menuId === null || menuId === offer.menuId
      ? offer
      : (byMenu.get(menuId)?.get(offeredKey(offer.productId, variantId)) ?? offer);
}
