import type { DietaryLabel } from "@waitron/shared";
import type { LineNutrition } from "../api/kitchen-api.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { asServedAllergens, asServedDiet } from "../state/as-served.js";
import type { OrderLine } from "../state/working-order.js";

/** A dish not yet sent: its own allergens and diet, as the menu declares them. */
export function unsentNutrition(
  line: OrderLine,
): LineNutrition & { dietaryDeclarations: DietaryLabel[] } {
  const served = asServedAllergens(line);
  return {
    allergens: served.pending ? null : served.allergens,
    dietaryDeclarations: nutritionDietLabels(asServedDiet(line), line.product.dietaryDeclarations),
  };
}
