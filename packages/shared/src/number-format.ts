import { fallbackLanguage, galicianNumberFormat, type NumberFormatter } from "./galician-format.js";

const formatters = new Map<string, NumberFormatter>();

export function numberFormat(locale: string, options: Intl.NumberFormatOptions): NumberFormatter {
  const key = `${locale} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = /^gl(?:-|$)/i.test(locale)
      ? galicianNumberFormat(options)
      : fallbackLanguage(locale, Intl.NumberFormat) === "eu"
        ? basqueNumberFormat(options)
        : new Intl.NumberFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

export function moneySpacing(value: string, locale: string): string {
  return /^gl(?:-|$)/i.test(locale)
    ? value.replace(/[\u{a0}\u{202f}](?=€)/gu, " ")
    : value.replace(/[\u{a0}\u{202f}]/gu, " ");
}

export function formatDecimalNumber(
  value: number,
  locale: string,
  maximumFractionDigits: number,
): string {
  return numberFormat(locale, { maximumFractionDigits }).format(value);
}

const basqueUnits: Readonly<Record<string, string>> = {
  day: "egun",
  hour: "ordu",
  minute: "minutu",
  second: "segundo",
};

function basqueNumberFormat(options: Intl.NumberFormatOptions): NumberFormatter {
  const spanish = new Intl.NumberFormat("es-ES", {
    ...options,
    useGrouping: options.useGrouping ?? true,
  });
  const formatToParts: NumberFormatter["formatToParts"] = (value) => {
    const parts = spanish.formatToParts(value);
    for (const part of parts) {
      if (part.type === "minusSign") part.value = "−";
      if (part.type === "unit" && options.unitDisplay === "long" && options.unit)
        part.value = basqueUnits[options.unit] ?? part.value;
    }
    // Spanish supplies the percent scaling and rounding. Basque puts the sign after the minus.
    if (options.style === "percent") {
      const sign = parts.splice(-2);
      parts.splice(parts[0]?.type === "minusSign" ? 1 : 0, 0, ...sign.reverse());
    }
    return parts;
  };
  return {
    formatToParts,
    format: (value) =>
      formatToParts(value)
        .map((part) => part.value)
        .join(""),
  };
}
