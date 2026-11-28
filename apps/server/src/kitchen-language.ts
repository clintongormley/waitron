import { readTaxpayer, type Transaction } from "@waitron/db";
import { contentLanguagesOr, readSavedContentLanguages } from "@waitron/menu";
import { FALLBACK_LOCALE, SUPPORTED_LOCALE_CODES, type ContentLanguages } from "@waitron/shared";
import { kitchenLanguageFor } from "./i18n/kitchen-ticket.js";

export function kitchenLocaleFor(
  language: string,
  country: string | null,
  supported: readonly string[],
): string {
  const matches = supported.filter((locale) => new Intl.Locale(locale).language === language);
  return (
    matches.find((locale) => new Intl.Locale(locale).region === country) ??
    matches[0] ??
    FALLBACK_LOCALE
  );
}

export function configuredKitchenLanguage(configured: ContentLanguages | undefined) {
  return kitchenLanguageFor(contentLanguagesOr(configured, FALLBACK_LOCALE).defaultLanguage);
}

export async function readKitchenLanguage(tx: Transaction): Promise<string> {
  const language = configuredKitchenLanguage(await readSavedContentLanguages(tx));
  const country = (await readTaxpayer(tx))?.country ?? null;
  return kitchenLocaleFor(language, country, SUPPORTED_LOCALE_CODES);
}
