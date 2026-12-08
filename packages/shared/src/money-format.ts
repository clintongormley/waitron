const formatters = new Map<string, Intl.NumberFormat>();
const wholeFormatters = new Map<string, Intl.NumberFormat>();

function euroFormatter(locale: string, whole = false): Intl.NumberFormat {
  const cache = whole ? wholeFormatters : formatters;
  let formatter = cache.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "EUR",
      // The ES2022 Intl declarations predate the negative sign option.
      signDisplay: "negative" as Intl.NumberFormatOptions["signDisplay"],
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
  const amount = Number(value);
  return amount < 0
    ? formatter
        .formatToParts(amount)
        .map((part, index, parts) => {
          if (part.type !== "minusSign") return part.value;
          return parts.slice(index).at(1)?.type === "integer" ? "−" : "−\u2060";
        })
        .join("")
    : formatter.format(amount);
}

export interface CurrencySymbol {
  symbol: string;
  side: "before" | "after";
}

/** The locale's euro sign, its side of the amount and, when requested, its adjacent spacing. */
export function currencySymbol(locale: string, withSpacing = false): CurrencySymbol {
  const parts = euroFormatter(locale).formatToParts(9);
  const currency = parts.findIndex((part) => part.type === "currency");
  const integer = parts.findIndex((part) => part.type === "integer");
  const sign = parts[currency]!.value;
  const side = currency < integer ? "before" : "after";
  const adjacent = side === "before" ? parts.slice(currency).at(1) : parts.slice(0, currency).pop();
  const spacing = withSpacing && adjacent?.type === "literal" ? adjacent.value : "";
  return { symbol: side === "before" ? `${sign}${spacing}` : `${spacing}${sign}`, side };
}
