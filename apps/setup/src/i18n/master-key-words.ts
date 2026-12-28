import { masterKeyFieldWords as fieldWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { currentLocale } from "./t.js";

export function wordsLanguage() {
  return packCoverLocaleFor(currentLocale());
}

export function masterKeyFieldWords() {
  return fieldWords(currentLocale());
}

export { refusedKeyName } from "@waitron/recovery-pack/src/i18n/master-key-field.js";

/** The master key field's words, a key's name never split over two lines. */
export function keyFieldWords(): ReturnType<typeof masterKeyFieldWords> {
  const words = masterKeyFieldWords();
  return {
    ...words,
    wrongKey: (keyName) =>
      words.wrongKey(
        keyName === null ? null : keyName.replaceAll("-", "-\u2060").replaceAll(" ", "\u00a0"),
      ),
  };
}
