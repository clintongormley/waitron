import {
  validateDietaryDeclarations,
  expandDietaryDeclarations,
  type ProductAllergens,
} from "@waitron/shared";

interface DeclarationRow {
  allergens: ProductAllergens | null;
  dietaryDeclarations: unknown;
}

export type DeclarationValues = ReturnType<typeof productDeclarationValues>;

export function productDeclarationValues(row?: DeclarationRow) {
  return {
    allergens: row?.allergens ?? null,
    dietaryDeclarations: validateDietaryDeclarations(row?.dietaryDeclarations ?? []),
  };
}

export function extraDeclarationValues(row?: DeclarationRow) {
  return {
    addAllergens: row?.allergens ?? null,
    suitableFor: expandDietaryDeclarations(
      validateDietaryDeclarations(row?.dietaryDeclarations ?? []),
    ),
  };
}
