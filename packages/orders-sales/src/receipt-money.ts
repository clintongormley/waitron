import { formatPercent } from "@waitron/shared";

const moneyFormatters = new Map<string, Intl.NumberFormat>();
const amountFormatters = new Map<string, Intl.NumberFormat>();

function cached(
  map: Map<string, Intl.NumberFormat>,
  locale: string,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  let formatter = map.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(locale, options);
    map.set(locale, formatter);
  }
  return formatter;
}

export type MoneyPaper = "roll" | "a4";

function paperText(value: string, paper: MoneyPaper): string {
  // The roll's glyph table cannot draw U+2212. Intl uses it for Basque even before conversion.
  return value.replace(/[\u{a0}\u{202f}]/gu, " ").replace(/[-−]/gu, paper === "a4" ? "−" : "-");
}

/** Number(value) renders to the cent up to fifteen significant digits. Use it only for display. */
export function formatMoney(value: string, locale: string, paper: MoneyPaper = "roll"): string {
  const formatter = cached(moneyFormatters, locale, { style: "currency", currency: "EUR" });
  return paperText(formatter.format(Number(value)), paper);
}

/**
 * Unlike formatMoney, keeps the no-break space between the number and "%": the roll and A4
 * wrappers do not break at it.
 */
export function formatVatRate(rate: string, locale: string): string {
  return formatPercent(Number(rate), locale);
}

export function formatAmount(value: string, locale: string, paper: MoneyPaper = "roll"): string {
  const formatter = cached(amountFormatters, locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return paperText(formatter.format(Number(value)), paper);
}
