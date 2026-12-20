/** The languages a download, printed report or email can be written in. */
export const OUTPUT_LANGUAGES = ["en", "es", "ca-ES", "ca-ES-valencia"] as const;

export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number];
export type RegionalOutputLanguage = Exclude<OutputLanguage, "en" | "es">;

export function isOutputLanguage(tag: string | null | undefined): tag is OutputLanguage {
  return OUTPUT_LANGUAGES.some((language) => language === tag);
}

export function outputLanguage(locale: string): OutputLanguage {
  if (locale === "ca-ES" || locale === "ca-ES-valencia") return locale;
  return locale.startsWith("es-") ? "es" : "en";
}
