import { staffCatalogueText } from "../staff-catalogue.js";

const INVALID_FIELD = {
  "eu-ES": "Eremu bat ez da baliozkoa.",
  en: "1 field is not valid.",
  es: "1 campo no es válido.",
  "ca-ES": "1 camp no és vàlid.",
  "ca-ES-valencia": "1 camp no és vàlid.",
  "gl-ES": "1 campo non é válido.",
};

const INVALID_FIELDS = {
  "eu-ES": "{count} eremu ez dira baliozkoak.",
  en: "{count} fields are not valid.",
  es: "{count} campos no son válidos.",
  "ca-ES": "{count} camps no són vàlids.",
  "ca-ES-valencia": "{count} camps no són vàlids.",
  "gl-ES": "{count} campos non son válidos.",
};

export function formatInvalidFieldsMessage(count: number, locale: string): string {
  if (count === 0) return "";
  const words: Readonly<Record<string, string>> = count === 1 ? INVALID_FIELD : INVALID_FIELDS;
  const read = (tag: string) => (Object.hasOwn(words, tag) ? words[tag] : undefined);
  const template =
    staffCatalogueText(locale, read) ??
    read(locale.split("-")[0]!) ??
    read(locale + "-ES") ??
    words.en!;
  return template.replace("{count}", String(count));
}
