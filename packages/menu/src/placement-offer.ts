import type { FrozenOffer, LiveOffer, ProductAllergens } from "@waitron/shared";

type Extra = { listId: string; productId: string };
type Offer = Pick<LiveOffer, "id" | "menuId" | "productId" | "available" | "allergens"> & {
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
        offer.productId === source.productId &&
        (variantId === null ? offer.variants.length === 0 : variant(offer) !== undefined),
    );
  const original = offers.find((offer) => offer.id === source.id && versions.has(offer.menuId));
  if (original && (!main || original.menuId === mainMenuId))
    return { menuItemId: original.id, menuVersionId: versions.get(original.menuId)! };
  const candidates = (main ? [main] : offers).filter(
    (offer) =>
      offer.productId === source.productId &&
      offer.available &&
      orderable.has(offer.menuId) &&
      (variantId === null ||
        offer.variants.some((entry) => entry.id === variantId && entry.available)),
  );
  if (candidates.length > 1) return "ambiguous";
  const match = candidates[0];
  if (!match) return "missing";
  for (const extra of extras) {
    if (extraAllergens(match, extra) === undefined) return { missingExtra: extra.productId };
  }
  if (
    declarations(source.allergens) !== declarations(match.allergens) ||
    declarations(variant(source)?.allergens) !== declarations(variant(match)?.allergens) ||
    extras.some((extra) => extraAllergens(source, extra) !== extraAllergens(match, extra))
  )
    return "allergens";
  return { menuItemId: match.id, menuVersionId: versions.get(match.menuId)! };
}
