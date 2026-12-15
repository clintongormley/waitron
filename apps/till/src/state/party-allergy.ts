import type { AllergyDish, AllergyGuestInput } from "@waitron/module";
import type { ProductAllergens as AllergenMap } from "@waitron/shared";
import { mergeAllergenMaps } from "@waitron/menu/src/derivation.js";

export function allergyClashes(allergens: AllergenMap | null, avoids: AllergenMap): string[] {
  return Object.keys(allergens ?? {})
    .filter((code) => Object.hasOwn(avoids, code))
    .sort();
}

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
    const codes = allergyClashes(allergens, guest.allergens);
    return codes.length ? [{ guest, codes }] : [];
  });
  if (!matches.length) return [];
  const codes = [...new Set(matches.flatMap((match) => match.codes))].sort();
  return [{ dish, owner, allergens, codes, matches }];
}
