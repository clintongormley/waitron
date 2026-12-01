import type { StarterStaffLanguage } from "@waitron/shared";
export type { StarterStaffLanguage } from "@waitron/shared";
import {
  resolveInstalledCountryLocale,
  resolveInstalledStartingContentLanguages,
  type VenueGeography,
} from "./registry.js";

export const STARTER_CONTENT_LANGUAGES = ["es", "ca", "ca-ES-valencia", "gl", "eu"] as const;
export type StarterContentLanguage = (typeof STARTER_CONTENT_LANGUAGES)[number];
/** A starter's words in other languages, keyed by its English text. */
export type StarterTranslations<L extends string> = Readonly<
  Record<
    string,
    Readonly<
      Record<Exclude<L, "ca-ES-valencia">, string> &
        Partial<Record<Extract<L, "ca-ES-valencia">, string>>
    >
  >
>;
export interface StarterLanguages {
  /** The venue's starting content languages, English included. */
  readonly languages: readonly string[];
  readonly staffLanguage: StarterStaffLanguage;
}

export function resolveInstalledStarterLanguages(
  input: VenueGeography & {
    readonly receiptLocale?: string | null;
    readonly staffLanguage?: StarterStaffLanguage;
  },
): StarterLanguages {
  const { country, area, receiptLocale } = input;
  const locale = resolveInstalledCountryLocale(["en-GB", "es-ES"], {
    override: receiptLocale,
    country,
    area,
    fallback: "en-GB",
  });
  return {
    languages: resolveInstalledStartingContentLanguages({ country, area }).languages,
    staffLanguage: input.staffLanguage ?? (locale === "es-ES" ? "es" : "en"),
  };
}

/** `english` under `en`, and its text in each of `languages` its entry has; nothing else. */
export function starterNames(
  file: StarterTranslations<string>,
  english: string,
  languages: readonly string[],
): Record<string, string> {
  const entry = file[english];
  const names: Record<string, string> = { en: english };
  for (const language of languages) {
    const text = starterTranslation(entry, language);
    if (text !== undefined) names[language] = text;
  }
  return names;
}

/** Its text in the staff language; `english` for `en` or a starter with no entry. */
export function starterName(
  file: StarterTranslations<string>,
  english: string,
  staffLanguage: StarterStaffLanguage,
): string {
  if (staffLanguage === "en") return english;
  return starterTranslation(file[english], staffLanguage) ?? english;
}

function starterTranslation(
  entry: Readonly<Record<string, string>> | undefined,
  language: string,
): string | undefined {
  return entry?.[language] ?? (language === "ca-ES-valencia" ? entry?.ca : undefined);
}
