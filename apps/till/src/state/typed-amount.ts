import { isTypedAmount, storedFromTyped, typedFromStored, typedUnit } from "@waitron/shared";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import type { TillProduct } from "../api/menu-api.js";
import { t } from "../i18n/t.js";
import { productUnit, soldByTheUnit, unitName } from "../widgets/product-name.js";

type Sold = Pick<TillProduct, "unit" | "pricingUnit">;

/** The amount to store, in the price's unit; null when the text is not an amount this dish takes. */
export function storedAmount(typed: string, product: Sold): string | null {
  const { hardwareUnit, precision } = productUnit(product);
  // The typed text itself is checked: converted, 1250.0 g would pass as 1.25 kg.
  if ((hardwareUnit !== null || precision === 0) && !isTypedAmount(typed)) return null;
  const stored =
    hardwareUnit === null ? typed.replace(/^(\d+)\.$/, "$1") : storedFromTyped(typed, hardwareUnit);
  try {
    return assertQuantityPrecision(stored, precision, { positive: true });
  } catch {
    return null;
  }
}

/** What the field shows for a stored amount. */
export function typedAmount(stored: string, product: Sold): string {
  const { hardwareUnit } = productUnit(product);
  return hardwareUnit === null ? stored : typedFromStored(stored, hardwareUnit);
}

/** The short name beside the field. */
export function typedUnitName(product: Sold): string {
  const { hardwareUnit } = productUnit(product);
  return hardwareUnit === null ? unitName(product) : typedUnit(hardwareUnit);
}

/** What the field says when {@link storedAmount} refuses its text. */
export function amountRefusal(product: Sold): string {
  const { hardwareUnit, precision } = productUnit(product);
  return hardwareUnit !== null || (precision === 0 && !soldByTheUnit(product))
    ? t("line.amount_whole")
    : t("line.quantity_invalid");
}
