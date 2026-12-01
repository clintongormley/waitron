import { getCountryPack } from "@waitron/country-packs";
import { readTaxpayer, type Transaction } from "@waitron/db";
import { contentLanguagesOr, readSavedContentLanguages } from "@waitron/menu";
import { contentLanguageCode, FALLBACK_LOCALE, type ContentLanguages } from "@waitron/shared";
import { kitchenLanguageFor } from "./i18n/kitchen-ticket.js";

export function kitchenLocaleFor(
  language: string,
  country: string | null,
  supported: readonly string[],
  fallback: string = FALLBACK_LOCALE,
): string {
  const matches = supported.filter((locale) => contentLanguageCode(locale) === language);
  return (
    matches.find((locale) => new Intl.Locale(locale).region === country) ?? matches[0] ?? fallback
  );
}

export function configuredKitchenLanguage(configured: ContentLanguages | undefined) {
  return kitchenLanguageFor(contentLanguagesOr(configured, FALLBACK_LOCALE).defaultLanguage);
}

export async function readKitchenLanguage(tx: Transaction): Promise<string> {
  const language = configuredKitchenLanguage(await readSavedContentLanguages(tx));
  const country = (await readTaxpayer(tx))?.country ?? null;
  const official = country === null ? [] : (getCountryPack(country)?.officialLocales ?? []);
  const fallback = language === "en" ? FALLBACK_LOCALE : language === "es" ? "es-ES" : language;
  return kitchenLocaleFor(language, country, official, fallback);
}
