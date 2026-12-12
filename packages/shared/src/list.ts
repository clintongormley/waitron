import { lacksGalicianLocale } from "./galician-format.js";

const formats = {
  conjunction: new Map<string, Intl.ListFormat>(),
  disjunction: new Map<string, Intl.ListFormat>(),
};

export function conjunctionList(items: readonly string[], locale: string): string {
  return formatList(items, locale, "conjunction");
}

export function disjunctionList(items: readonly string[], locale: string): string {
  return formatList(items, locale, "disjunction");
}

function formatList(items: readonly string[], locale: string, type: keyof typeof formats): string {
  if (lacksGalicianLocale(locale, Intl.ListFormat)) {
    if (items.length < 2) return items[0] ?? "";
    const joiner = type === "conjunction" ? " e " : " ou ";
    return items.slice(0, -1).join(", ") + joiner + items.at(-1)!;
  }
  const localized = formats[type];
  let format = localized.get(locale);
  if (format === undefined) {
    format = new Intl.ListFormat(locale, { type });
    localized.set(locale, format);
  }
  return format.format(items);
}
