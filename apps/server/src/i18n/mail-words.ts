import { staffCatalogueText } from "@waitron/shared";
import type { RegionalMailLocale } from "./output-language.js";

export type { RegionalMailLocale };

export function mailLanguage(locale: string) {
  if (locale === "ca-ES" || locale === "ca-ES-valencia") return locale;
  return locale === "es-ES" ? "es" : "en";
}

type MailCatalogue = Record<"en" | "es" | "ca-ES", object> & { "ca-ES-valencia"?: object };

export function mailWords<K extends string>(
  catalogue: Record<"en" | "es" | "ca-ES", Record<K, string>> & {
    "ca-ES-valencia"?: Partial<Record<K, string>>;
  },
  language: "en" | "es" | RegionalMailLocale,
): Record<K, string>;
export function mailWords<T extends MailCatalogue>(
  catalogue: T,
  language: "en" | "es" | RegionalMailLocale,
): T["en"] | T["es"] | T["ca-ES"] | (T["ca-ES"] & T["ca-ES-valencia"]);
export function mailWords(catalogue: MailCatalogue, language: "en" | "es" | RegionalMailLocale) {
  if (language === "es" || language === "en") return catalogue[language];
  const source = staffCatalogueText(language, (locale) =>
    Object.hasOwn(catalogue, locale) ? locale : undefined,
  );
  return source === "ca-ES-valencia"
    ? { ...catalogue["ca-ES"], ...catalogue[source] }
    : catalogue["ca-ES"];
}
