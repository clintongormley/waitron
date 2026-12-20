import type { OutputLanguage, RegionalOutputLanguage } from "@waitron/shared";

export type RegionalMailLocale = RegionalOutputLanguage;
export type { OutputLanguage };

export function outputLanguage(locale: string): OutputLanguage {
  if (locale === "ca-ES" || locale === "ca-ES-valencia") return locale;
  return locale.startsWith("es-") ? "es" : "en";
}
