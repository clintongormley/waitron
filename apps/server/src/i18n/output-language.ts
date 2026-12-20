export type RegionalMailLocale = "ca-ES" | "ca-ES-valencia";

export type OutputLanguage = "en" | "es" | RegionalMailLocale;

export function outputLanguage(locale: string): OutputLanguage {
  if (locale === "ca-ES" || locale === "ca-ES-valencia") return locale;
  return locale.startsWith("es-") ? "es" : "en";
}
