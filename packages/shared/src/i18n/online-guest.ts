import { wordingLanguage } from "../content-languages.js";

export const onlineLabel = {
  en: "Online",
  es: "En línea",
  ca: "En línia",
  gl: "En liña",
  eu: "Linean",
} as const;

export function allergyGuestName(who: string, locale: string): string {
  return who.replace(
    /^Online (?=[1-9]\d*$)/,
    () => onlineLabel[wordingLanguage(["en", "es", "ca", "gl", "eu"] as const, locale, "en")] + " ",
  );
}
