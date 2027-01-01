import type { OrderLine } from "./working-order.js";

/** `pending` when the dish's own allergens are unreviewed (a null base). */
interface AsServedAllergens {
  allergens: NonNullable<OrderLine["product"]["allergens"]>;
  pending: boolean;
}

/** The dish's OWN allergens, with no modifier contribution: each extra's list is shown separately. */
export function asServedAllergens(line: OrderLine): AsServedAllergens {
  return {
    allergens: line.product.allergens ?? {},
    pending: line.product.allergens == null,
  };
}
