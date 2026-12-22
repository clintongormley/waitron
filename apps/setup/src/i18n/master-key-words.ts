import { masterKeyFieldWords as fieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { currentLocale } from "./t.js";

export function wordsLanguage(): "es" | "en" | "ca-ES" | "ca-ES-valencia" {
  const locale = packCoverLocaleFor(currentLocale());
  return locale === "gl-ES" ? "en" : locale;
}

export function masterKeyFieldWords() {
  return fieldWords(currentLocale());
}

export { refusedKeyName } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
