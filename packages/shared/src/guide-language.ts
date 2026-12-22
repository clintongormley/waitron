import { matchLanguage } from "./language-match.js";

export const GUIDE_LANGUAGES = ["en", "es", "ca", "ca-ES-valencia", "gl"] as const;

export function guideLanguage(locale: string): string {
  return matchLanguage([locale], GUIDE_LANGUAGES) ?? "en";
}
