import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { currentLocale } from "./t.js";

/** The language of setup's screen, as the shared recovery words name it. */
export function wordsLanguage(): "es" | "en" {
  return currentLocale().startsWith("es") ? "es" : "en";
}

export function masterKeyFieldWords(): (typeof MASTER_KEY_FIELD_WORDS)["en"] {
  const locale = currentLocale();
  return MASTER_KEY_FIELD_WORDS[
    locale === "ca-ES" || locale === "ca-ES-valencia" ? locale : wordsLanguage()
  ];
}

export { refusedKeyName } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
