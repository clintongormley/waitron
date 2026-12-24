import type { HardwareUnit } from "./hardware-unit.js";
import { compareDecimal, decimal, multiplyDecimal, type Decimal } from "./money.js";

export interface ReadableQuantity {
  quantity: string;
  unit: HardwareUnit | null;
}

const THOUSAND = decimal("1000");
const THOUSANDTH = decimal("0.001");

const PAIRS = {
  kg: { small: "g", large: "kg" },
  g: { small: "g", large: "kg" },
  l: { small: "ml", large: "l" },
  ml: { small: "ml", large: "l" },
} as const;

function withoutEndZeros(value: Decimal): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

/**
 * The amount and unit a person reads: grams or millilitres below one kilogram or litre, else
 * kilograms or litres. The result is a plain decimal; the caller writes the language's own sign.
 */
export function readableQuantity(
  quantity: string,
  unit: HardwareUnit | null | undefined,
): ReadableQuantity {
  if (unit == null) return { quantity, unit: null };
  const value = decimal(quantity);
  if (unit === "mg") return { quantity: withoutEndZeros(value), unit };

  const { small, large } = PAIRS[unit];
  const inSmall = unit === small ? value : multiplyDecimal(value, THOUSAND);
  const belowOneLarge =
    compareDecimal(inSmall, THOUSAND) < 0 && compareDecimal(inSmall, decimal("-1000")) > 0;
  return belowOneLarge
    ? { quantity: withoutEndZeros(inSmall), unit: small }
    : { quantity: withoutEndZeros(multiplyDecimal(inSmall, THOUSANDTH)), unit: large };
}

/** The unit a person types an amount in: always grams or millilitres, never kilograms or litres. */
export function typedUnit(unit: HardwareUnit): HardwareUnit {
  return unit === "mg" ? unit : PAIRS[unit].small;
}

/** The amount to save, in `unit`, for one typed in `typedUnit(unit)`. */
export function storedFromTyped(typed: string, unit: HardwareUnit): string {
  return rescaled(typed, typedUnit(unit) === unit ? null : THOUSANDTH);
}

/** The amount to show in a box typed in `typedUnit(unit)`, for one saved in `unit`. */
export function typedFromStored(stored: string, unit: HardwareUnit): string {
  return rescaled(stored, typedUnit(unit) === unit ? null : THOUSAND);
}

function rescaled(amount: string, factor: Decimal | null): string {
  const value = decimal(amount);
  return withoutEndZeros(factor === null ? value : multiplyDecimal(value, factor));
}
