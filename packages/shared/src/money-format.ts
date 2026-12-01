const formatters = new Map<string, Intl.NumberFormat>();
const wholeFormatters = new Map<string, Intl.NumberFormat>();

function euroFormatter(locale: string, whole = false): Intl.NumberFormat {
  const cache = whole ? wholeFormatters : formatters;
  let formatter = cache.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "EUR",
      ...(whole ? { maximumFractionDigits: 0 } : {}),
    });
    cache.set(locale, formatter);
  }
  return formatter;
}

/**
 * A decimal amount as `locale` writes euros, for display only: never store the result or do
 * arithmetic on it. `Number(value)` renders an amount to the cent up to fifteen significant digits,
 * and not reliably beyond.
 */
export function formatMoney(value: string, locale: string): string {
  return formatEuros(value, locale, false);
}

/** A whole number of euros as `locale` writes them, with no cents: "85.00" is "€85" in English.
 * For display only; a fraction is rounded. */
export function formatWholeEuros(value: string, locale: string): string {
  return formatEuros(value, locale, true);
}

function formatEuros(value: string, locale: string, whole: boolean): string {
  const formatter = euroFormatter(locale, whole);
  return formatter.format(Number(value));
}

export interface CurrencySymbol {
  symbol: string;
  side: "before" | "after";
}

/** The sign `locale` writes euros with, and which side of the amount it writes it. */
export function currencySymbol(locale: string): CurrencySymbol {
  const parts = euroFormatter(locale).formatToParts(9);
  const currency = parts.findIndex((part) => part.type === "currency");
  const integer = parts.findIndex((part) => part.type === "integer");
  return { symbol: parts[currency]!.value, side: currency < integer ? "before" : "after" };
}
