import { parseAcceptLanguage } from "./accept-language.js";
import {
  FALLBACK_LOCALE,
  SUPPORTED_LOCALE_CODES,
  isSupportedLocale,
  matchLocale,
  type SupportedLocale,
} from "@waitron/shared";

/** Match browser preferences to installed UI languages. Equal weights keep header order;
 * regional variants share a language. Ignore malformed entries. With no match, keep the venue's default. */
export function resolveLoginLocale(
  header: string | undefined,
  venueLocale: string,
): SupportedLocale {
  const fallback = isSupportedLocale(venueLocale) ? venueLocale : FALLBACK_LOCALE;
  return matchLocale(parseAcceptLanguage(header), SUPPORTED_LOCALE_CODES, fallback);
}

/** What names a reason for an operator with no saved language, so the list and the record agree. */
export function requestLocale(
  c: { req: { header(name: string): string | undefined } },
  deps: { venueLocale: string },
): string {
  return resolveLoginLocale(c.req.header("Accept-Language"), deps.venueLocale);
}
