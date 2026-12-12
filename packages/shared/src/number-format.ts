import {
  galicianNumberFormat,
  lacksGalicianLocale,
  type NumberFormatter,
} from "./galician-format.js";

const formatters = new Map<string, NumberFormatter>();

export function numberFormat(locale: string, options: Intl.NumberFormatOptions): NumberFormatter {
  const key = `${locale} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = lacksGalicianLocale(locale, Intl.NumberFormat)
      ? galicianNumberFormat(options)
      : new Intl.NumberFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

export function formatDecimalNumber(
  value: number,
  locale: string,
  maximumFractionDigits: number,
): string {
  return numberFormat(locale, { maximumFractionDigits }).format(value);
}
