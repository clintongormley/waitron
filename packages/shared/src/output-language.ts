/** Languages for downloads. Mail and print support a smaller regional set. */
export const OUTPUT_LANGUAGES = ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const;

export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number];
export type RegionalOutputLanguage = "ca-ES" | "ca-ES-valencia";

export function isOutputLanguage(tag: string | null | undefined): tag is OutputLanguage {
  return OUTPUT_LANGUAGES.some((language) => language === tag);
}

export function outputLanguage(locale: string): OutputLanguage {
  if (locale === "gl-ES" || locale === "ca-ES" || locale === "ca-ES-valencia") return locale;
  return locale.startsWith("es-") ? "es" : "en";
}
