import type { HardwareUnit } from "./hardware-unit.js";
import { decimal, divideDecimal, multiplyDecimal } from "./money.js";

export function formatNameWithQuantity(
  amount: string,
  name: string,
  unit = "",
  showOne = false,
): string {
  if (amount === "" || (amount === "1" && unit === "" && !showOne)) return name;
  return unit === "" ? `${name}\u00a0×\u00a0${amount}` : `${name}\u00a0${amount}\u00a0${unit}`;
}

export function formatQuantityName(amount: string, name: string, unit = ""): string {
  return `${amount} ${unit === "" ? "×" : unit} ${name}`;
}

/** What goes before a name: `2 × `, `0,35 kg ` with a unit, or nothing for an empty amount. */
export function quantityLead(amount: string, unit?: string | null): string {
  if (amount === "") return "";
  return formatQuantityName(amount, "", unit ?? "");
}

/** The most portions of one dish a send or a raise on a table's bill adds at once. */
export const PORTIONS_AT_ONCE = 99;

/**
 * The PER-DISH count of a filed child option line, from its stored quantity, which is the dish
 * quantity times the per-option quantity.
 */
export function perDishOptionQuantity(combinedChildQuantity: string, dishQuantity: string): number {
  const perDish = Math.round(Number(combinedChildQuantity) / Number(dishQuantity));
  // A non-numeric string or a zero dish quantity gives 1, never NaN or Infinity.
  return Number.isFinite(perDish) && perDish >= 1 ? perDish : 1;
}

/** How many of an extra go with one dish, from the stored quantities: the box's own count. */
export function perDishExtraPicks(
  childQuantity: string,
  dishQuantity: string,
  priceQuantity: string,
): number {
  return Number(
    divideDecimal(
      decimal(childQuantity),
      multiplyDecimal(decimal(dishQuantity), decimal(priceQuantity)),
      0,
    ),
  );
}

export function guestQuantityLimit(unit: HardwareUnit | null): number {
  return unit === null
    ? Infinity
    : { kg: 5, g: 5000, mg: 5000000, l: Infinity, ml: Infinity }[unit];
}
