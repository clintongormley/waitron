import { staffCatalogueText } from "@waitron/shared";
import type { RegionalMailLocale } from "./output-language.js";

export type { RegionalMailLocale };

export function mailWords<K extends string>(
  catalogue: Record<"en" | "es" | "ca-ES", Record<K, string>> & {
    "ca-ES-valencia"?: Partial<Record<K, string>>;
  },
  language: "en" | "es" | RegionalMailLocale,
): Record<K, string> {
  if (language === "en" || language === "es") return catalogue[language];
  const result = { ...catalogue["ca-ES"] };
  for (const key of Object.keys(result) as K[]) {
    result[key] = staffCatalogueText(
      language,
      (locale) => catalogue[locale as RegionalMailLocale]?.[key],
    )!;
  }
  return result;
}
