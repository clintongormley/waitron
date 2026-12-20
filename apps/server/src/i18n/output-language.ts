import type { OutputLanguage, RegionalOutputLanguage } from "@waitron/shared";

export { outputLanguage, type OutputLanguage, type RegionalOutputLanguage } from "@waitron/shared";
/** The mail word files (`mail-words.ts`) name the regional set by this name. */
export type RegionalMailLocale = RegionalOutputLanguage;

/** For a download whose words exist only in English and Spanish: a regional language reads
 * English, like every other language that is not Spanish. */
export function englishOrSpanish(language: OutputLanguage): "en" | "es" {
  return language === "es" ? "es" : "en";
}
