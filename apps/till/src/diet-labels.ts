import { expandDietaryDeclarations, type DietaryLabel } from "@waitron/shared";

export function nutritionDietLabels(declarations: readonly string[] = []): DietaryLabel[] {
  return expandDietaryDeclarations(declarations as readonly DietaryLabel[]);
}
