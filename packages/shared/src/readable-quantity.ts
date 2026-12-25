import type { HardwareUnit } from "./hardware-unit.js";
import { compareDecimal, decimal, multiplyDecimal, type Decimal } from "./money.js";
import { formatNameWithQuantity } from "./quantity.js";

export interface ReadableQuantity {
  quantity: string;
  unit: HardwareUnit | null;
}

const THOUSAND = decimal("1000");
const THOUSANDTH = decimal("0.001");

const AMOUNT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

const SMALL = { kg: "g", g: "g", mg: "mg", l: "ml", ml: "ml" } as const;
const LARGE: Partial<Record<HardwareUnit, HardwareUnit>> = { g: "kg", ml: "l" };

/** Without the zeros at the end: "2.000" reads "2" and "0.320" reads "0.32". */
export function trimQuantityForDisplay(quantity: string): string {
  return quantity.includes(".") ? quantity.replace(/\.?0*$/, "") : quantity;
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
  const small = typedUnit(unit);
  const amount = typedFromStored(quantity, unit);
  const large = LARGE[small];
  const value = decimal(amount);
  if (
    large === undefined ||
    (compareDecimal(value, THOUSAND) < 0 && compareDecimal(value, decimal("-1000")) > 0)
  ) {
    return { quantity: amount, unit: small };
  }
  return { quantity: storedFromTyped(amount, large), unit: large };
}

/** The dishes of a group, for Fire. The till compares its own reading with the box's, so both call this. */
export function groupSummaryText(
  rows: readonly {
    name: string;
    quantity: string;
    unit: string;
    hardwareUnit?: HardwareUnit | null;
  }[],
): string {
  return rows
    .map((row) => {
      const read = readableQuantity(row.quantity, row.hardwareUnit);
      return formatNameWithQuantity(
        trimQuantityForDisplay(read.quantity),
        row.name,
        read.unit ?? row.unit,
      );
    })
    .join(", ");
}

/** The unit a person types an amount in: always grams or millilitres, never kilograms or litres. */
export function typedUnit(unit: HardwareUnit): HardwareUnit {
  return SMALL[unit];
}

/** Digits only, and over 0: what a person may type in `typedUnit` of any of Waitron's units. */
export function isTypedAmount(typed: string): boolean {
  return /^0*[1-9]\d*$/.test(typed);
}

/** The amount to save, in `unit`, for one typed in `typedUnit(unit)`. */
export function storedFromTyped(typed: string, unit: HardwareUnit): string {
  const amount = typed.replace(/^0+(?=\d)/, "");
  return rescaled(amount, typedUnit(unit) === unit ? null : THOUSANDTH);
}

/**
 * The amount a form holds for its field's text, "" when `unit` refuses that text. With no `unit` it
 * is the text as typed. An amount equal to the `saved` one keeps the saved text, so typing 50 over
 * "0.050" changes nothing.
 */
export function editedFromTyped(typed: string, unit: HardwareUnit | null, saved?: string): string {
  if (unit === null) return typed;
  if (!isTypedAmount(typed)) return "";
  const stored = storedFromTyped(typed, unit);
  return saved && compareDecimal(decimal(stored), decimal(saved)) === 0 ? saved : stored;
}

/**
 * The amount to show in a field typed in `typedUnit(unit)`, for one saved in `unit`. Text that is no
 * amount, left from a unit that has since changed, is returned as it is.
 */
export function typedFromStored(stored: string, unit: HardwareUnit): string {
  if (!AMOUNT.test(stored)) return stored;
  return rescaled(stored, typedUnit(unit) === unit ? null : THOUSAND);
}

function rescaled(amount: string, factor: Decimal | null): string {
  const value = decimal(amount);
  return trimQuantityForDisplay(factor === null ? value : multiplyDecimal(value, factor));
}
