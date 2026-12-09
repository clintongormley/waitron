import {
  addDecimal,
  compareDecimal,
  decimal,
  divideDecimal,
  isZeroDecimal,
  MONEY_SCALE,
  multiplyDecimal,
  negateDecimal,
  percentOf,
  subtractDecimal,
  type Decimal,
} from "./money.js";

// base = gross ÷ (1 + rate/100) = gross × 100 ÷ (100 + rate). One rounded division.
export function baseFromGross(gross: Decimal, rate: Decimal): Decimal {
  const hundred = decimal("100");
  return divideDecimal(multiplyDecimal(gross, hundred), addDecimal(hundred, rate), MONEY_SCALE);
}

/**
 * Mirrors `@waitron/verifactu`'s copy of AEAT's sign check (`S1_CUOTA_REPERCUTIDA_SIGN`) without
 * the library's exemptions for corrections by differences and R2/R3 correctives (`validate.js:950`),
 * so it is stricter than the library for a correction by differences, an R2 or an R3, which the
 * library exempts from this check.
 */
export function vatSignRefused(base: Decimal, tax: Decimal, rate: Decimal): boolean {
  if (isZeroDecimal(tax)) return !isZeroDecimal(percentOf(base, rate));
  if (isZeroDecimal(base)) return true;
  return compareDecimal(base, ZERO) < 0 !== compareDecimal(tax, ZERO) < 0;
}

const ZERO = decimal("0");
const CENT = decimal("0.01");

/** The cent that moves from base to VAT so AEAT accepts the pair, signed like `gross`, or zero. */
export function centToMove(base: Decimal, gross: Decimal, rate: Decimal): Decimal {
  const tax = subtractDecimal(gross, base);
  if (!isZeroDecimal(tax) || !vatSignRefused(base, tax, rate)) return ZERO;
  return compareDecimal(gross, ZERO) < 0 ? negateDecimal(CENT) : CENT;
}

/**
 * A gross amount's base and VAT at `rate`, by the difference method with the one-cent rule
 * (advances plan, D11).
 */
export function splitGross(gross: Decimal, rate: Decimal): { base: Decimal; tax: Decimal } {
  const exact = baseFromGross(gross, rate);
  const base = subtractDecimal(exact, centToMove(exact, gross, rate));
  return { base, tax: subtractDecimal(gross, base) };
}
