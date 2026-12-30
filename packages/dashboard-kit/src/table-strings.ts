import { currentLocale, pickLocale } from "./i18n.js";
import { HOLDERS_NONE, HOLDERS_MORE, TABLE_NO_MATCHES } from "./strings.js";

/** What every dashboard table says when its search or its filters hide every row. */
export function tableNoMatches(l: string = currentLocale()): string {
  return pickLocale(TABLE_NO_MATCHES, l);
}

export const HOLDER_NAMES_SHOWN = 5;

export function holderNames(
  names: readonly string[],
  shown = HOLDER_NAMES_SHOWN,
  locale?: string,
): string {
  if (names.length === 0) return pickLocale(HOLDERS_NONE, locale);
  const listed = names.slice(0, shown).join(", ");
  if (names.length <= shown) return listed;
  return pickLocale(HOLDERS_MORE, locale)
    .replace("{count}", String(names.length - shown))
    .replace("{names}", () => listed);
}
