import { masterKeyFieldWords as fieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { currentLocale } from "./t.js";

/** The language of setup's screen, as the shared recovery words name it. */
export function wordsLanguage(): "es" | "en" {
  return currentLocale().startsWith("es") ? "es" : "en";
}

export function masterKeyFieldWords() {
  return fieldWords(currentLocale());
}

export { refusedKeyName } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
