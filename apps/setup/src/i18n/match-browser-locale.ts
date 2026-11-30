import {
  FALLBACK_LOCALE,
  SUPPORTED_LOCALE_CODES,
  matchLocale,
  type SupportedLocale,
} from "@waitron/shared";

export function matchBrowserLocale(languages: readonly string[]): SupportedLocale {
  return matchLocale(
    languages.map((range, index) => ({ range, index, weight: 1 })),
    SUPPORTED_LOCALE_CODES,
    FALLBACK_LOCALE,
  );
}
