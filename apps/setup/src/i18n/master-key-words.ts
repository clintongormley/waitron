import { masterKeyFieldWords as fieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { currentLocale } from "./t.js";

export function masterKeyFieldWords() {
  return fieldWords(currentLocale());
}

export { refusedKeyName } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
