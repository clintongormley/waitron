import { currentLocale, pickLocale } from "./i18n.js";
import { INVALID_FIELD, INVALID_FIELDS } from "./strings.js";

export function invalidFieldsMessage(count: number, locale: string = currentLocale()): string {
  if (count === 0) return "";
  return pickLocale(count === 1 ? INVALID_FIELD : INVALID_FIELDS, locale).replace(
    "{count}",
    String(count),
  );
}
