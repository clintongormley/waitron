import {
  isTypedAmount,
  storedFromTyped,
  typedFromStored,
  typedUnit,
  type HardwareUnit,
} from "@waitron/shared";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import type { TillProduct } from "../api/menu-api.js";
import { t } from "../i18n/t.js";
import { productUnit, soldByTheUnit, unitName } from "../widgets/product-name.js";

type Sold = Pick<TillProduct, "unit" | "pricingUnit">;

export interface HeldAmount {
  quantity: string;
  /** The field's text once a key is pressed, and the unit it was typed for: a menu update can change
   * the dish's unit. Until then the keypad replaces the opening amount. */
  typed?: { text: string; unit: HardwareUnit | null };
}

/** Whether an amount of one carries over to the other: the same unit, or both sold by the count. */
export function amountCarriesOver(a: Sold, b: Sold): boolean {
  if (soldByTheUnit(a) && soldByTheUnit(b)) return true;
  const [one, other] = [productUnit(a), productUnit(b)];
  return one.id === other.id && one.hardwareUnit === other.hardwareUnit;
}

/** Whether `stored`, in the price's unit, is an amount this dish takes. */
export function takesAmount(stored: string, product: Sold): boolean {
  const { precision } = productUnit(product);
  if (precision === 0 && !soldByTheUnit(product) && !/^\d+$/.test(stored)) return false;
  try {
    assertQuantityPrecision(stored, precision, { positive: true });
    return true;
  } catch {
    return false;
  }
}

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
