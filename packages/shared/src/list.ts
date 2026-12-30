import { fallbackLanguage } from "./galician-format.js";

const formats = {
  conjunction: new Map<string, Intl.ListFormat>(),
  disjunction: new Map<string, Intl.ListFormat>(),
};

export const safeModeParts = ["payments", "bookings", "orders", "cloud"] as const;
export type SafeModePart = (typeof safeModeParts)[number];

export function partList(items: readonly string[], joiner: string): string {
  return items.length < 2
    ? items.join("")
    : items.slice(0, -1).join(", ") + " " + joiner + " " + items.at(-1);
}

export function conjunctionList(items: readonly string[], locale: string): string {
  return formatList(items, locale, "conjunction");
}

export function disjunctionList(items: readonly string[], locale: string): string {
  return formatList(items, locale, "disjunction");
}

export function conjunctionListParts(items: readonly string[], locale: string) {
  const language = fallbackLanguage(locale, Intl.ListFormat);
  return language
    ? fallbackParts(language, items, "conjunction")
    : formatter(locale, "conjunction").formatToParts(items);
}

function fallbackParts(
  language: "gl" | "eu",
  items: readonly string[],
  type: keyof typeof formats,
) {
  const joiner =
    language === "eu"
      ? type === "conjunction"
        ? " eta "
        : " edo "
      : type === "conjunction"
        ? " e "
        : " ou ";
  return items.flatMap((value, index) => {
    const element = { type: "element" as const, value };
    if (index === 0) return [element];
    return [
      { type: "literal" as const, value: index === items.length - 1 ? joiner : ", " },
      element,
    ];
  });
}

function formatList(items: readonly string[], locale: string, type: keyof typeof formats): string {
  const language = fallbackLanguage(locale, Intl.ListFormat);
  return language
    ? fallbackParts(language, items, type)
        .map((part) => part.value)
        .join("")
    : formatter(locale, type).format(items);
}

function formatter(locale: string, type: keyof typeof formats) {
  const localized = formats[type];
  let format = localized.get(locale);
  if (format === undefined) {
    format = new Intl.ListFormat(locale, { type });
    localized.set(locale, format);
  }
  return format;
}
