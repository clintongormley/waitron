import type { ProductAllergens } from "./menu-document/allergens.js";

export type AllergenMap = ProductAllergens;

export function allergyClashes(served: AllergenMap | null, avoids: AllergenMap): AllergenMap {
  return Object.fromEntries(
    Object.keys(served ?? {})
      .sort()
      .filter((code) => Object.hasOwn(avoids, code))
      .map((code) => [code, served![code]!]),
  );
}
