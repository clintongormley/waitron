import type { AllergyDish, AllergyGuestInput } from "@waitron/module";
import { allergyClashes, type ProductAllergens as AllergenMap } from "@waitron/shared";
import { mergeAllergenMaps } from "@waitron/menu/src/derivation.js";

export function allergensWithExtras(
  own: AllergenMap | null,
  extras: readonly { allergens: AllergenMap | null }[],
): AllergenMap {
  return extras.reduce<AllergenMap>(
    (merged, extra) => mergeAllergenMaps(merged, extra.allergens ?? {}),
    own ?? {},
  );
}

export function dishAllergyClash(
  dish: AllergyDish,
  guests: readonly AllergyGuestInput[],
  owner: AllergyGuestInput | undefined,
) {
  const allergens = allergensWithExtras(dish.allergens, dish.extras);
  const matches = (owner ? [owner] : guests).flatMap((guest) => {
    const overlap = allergyClashes(allergens, guest.allergens);
    const codes = Object.keys(overlap);
    return codes.length ? [{ guest, codes, overlap }] : [];
  });
  if (!matches.length) return [];
  const codes = [...new Set(matches.flatMap((match) => match.codes))].sort();
  return [{ dish, owner, allergens, codes, matches }];
}
