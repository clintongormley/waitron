import { ALLERGEN_CODES, allergenLabel, type ProductAllergens } from "@waitron/shared";

export { NUTRITION_ICONS } from "@waitron/ui-core/nutrition-icons";

const allergenOrder = new Map<string, number>(ALLERGEN_CODES.map((code, index) => [code, index]));

export function allergenIcons(allergens: ProductAllergens, locale: string) {
  return Object.entries(allergens)
    .sort(
      ([left], [right]) =>
        (allergenOrder.get(left) ?? allergenOrder.size) -
        (allergenOrder.get(right) ?? allergenOrder.size),
    )
    .map(([code, declaration]) => ({
      icon: allergenOrder.has(code) ? `allergen-${code}` : "allergies",
      name: allergenLabel(code, declaration, locale),
    }));
}
